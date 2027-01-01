// The plays that mattered most in every game, from the GRID feeds.
//
//   node pipeline/build_key_plays.mjs --out <folder outside the repo> [--only <series id,...>] [--fresh]
//
// Writes (GRID-derived, so never inside this repository or the data folder; --out is checked):
//   key_plays.csv    for people: at most 7 rows per game, one number and one grade per play
//   key_plays.json   for the app: the same plays with ids, times, score and the value of every event
//   key_plays_checks.json   how good the round win probability is on series the model never saw
// Rules: key_plays.mjs. Needs the cache of build_player_scores.mjs (round winners). Events per series are cached in
// pipeline/cache/key-plays/ (ignored by git). The model is always fitted on all valid games, also with --only.
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { attackWinProb, decided, describe, fitRoundModel, grade, pickPlays, playType, replay, roundPlays, roundWeight } from "./key_plays.mjs";
import { auc, logLoss, split } from "./optimize_score.mjs";
import { isInside } from "./paths.mjs";
import { lines, readCsv } from "./reminders/io.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "key-plays");
const SCORES = join(REPO_ROOT, "pipeline", "cache", "player-scores");
const CACHE_VERSION = 2; // 2: adds begin, half and stop of a defuse
const KINDS = {
  "player-killed-player": "kill", "player-teamkilled-player": "teamkill", "player-selfkilled-player": "selfkill",
  "player-revived-player": "revive", "player-selfrevived-player": "revive", "player-!killed-player": "unkill",
  "player-completed-beginDefuseBomb": "begin", "player-completed-reachDefuseBombCheckpoint": "half", "player-completed-stopDefuseBomb": "stop",
  "player-completed-plantBomb": "plant", "player-completed-defuseBomb": "defuse", "player-completed-explodeBomb": "explode", "team-won-round": "won",
};
const WANTED = [...Object.keys(KINDS), "game-started-round", "round-ended-freezetime", "grid-started-feed"].map((t) => `"type":"${t}"`);

async function readSeries(path) {
  const rounds = new Map(); // a restarted round replaces the first attempt
  let session = 0;
  let cur = null;
  for await (const line of lines(path)) {
    if (!WANTED.some((n) => line.includes(n))) continue;
    const env = JSON.parse(line);
    const t = Date.parse(env.occurredAt);
    for (const e of env.events) {
      const k = KINDS[e.type];
      if (e.type === "grid-started-feed") {
        session++;
        cur = null;
      } else if (e.type === "game-started-round") {
        cur = { session, g: e.actor.id, n: e.target.state?.sequenceNumber ?? +e.target.id.replace("round-", ""), fe: null, players: [], log: [] };
        rounds.set(`${session}|${cur.g}|${cur.n}`, cur);
      } else if (!cur) continue;
      else if (e.type === "round-ended-freezetime") {
        const g = e.seriesState?.games?.find((x) => x.started && !x.finished);
        cur.fe = t;
        cur.players = (g?.teams ?? []).flatMap((tm) => (tm.players ?? []).filter((p) => p.participationStatus !== "inactive").map((p) => [p.id, tm.id, tm.side, p.loadoutValue ?? 0]));
      } else if (k === "unkill") {
        const i = cur.log.findLastIndex((x) => x.k === "kill" && x.a === e.actor.id && x.v === e.target.id);
        if (i >= 0) cur.log.splice(i, 1);
      } else if (k) {
        const x = { k, t, a: e.actor.id };
        if (["kill", "teamkill", "selfkill", "revive"].includes(k)) x.v = e.target.id;
        if (k === "kill") x.w = Object.keys(e.actor.stateDelta?.round?.weaponKills ?? {})[0];
        cur.log.push(x);
      }
    }
  }
  return { v: CACHE_VERSION, rounds: [...rounds.values()] };
}

if (!isMainThread)
  parentPort.on("message", async ({ id, path }) => {
    try {
      await writeFile(join(CACHE, `${id}.json`), JSON.stringify(await readSeries(path)));
      parentPort.postMessage(null);
    } catch (err) {
      parentPort.postMessage(`${id}: ${err?.message ?? err}`);
    }
  });

async function readAll(jobs) {
  const failed = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs.length, availableParallelism() - 2)) }, () =>
      new Promise((done, fail) => {
        const w = new Worker(fileURLToPath(import.meta.url));
        const feed = () => (next < jobs.length ? w.postMessage(jobs[next++]) : w.terminate().then(done));
        w.on("error", fail);
        w.on("message", (m) => {
          if (m) failed.push(m);
          feed();
        });
        feed();
      }),
    ),
  );
  return failed;
}

const load = (folder, id, v) => {
  try {
    const c = JSON.parse(readFileSync(join(folder, `${id}.json`), "utf8"));
    return c.v === v ? c : null;
  } catch {
    return null;
  }
};

/** The finished rounds of every game, in order, from the two caches: Map(games.csv row -> rounds). Games with a gap in the score are skipped. */
export function loadRounds(games, ids) {
  // Round winners come from GRID's final state (player-scores cache), the events from the feed.
  const byGame = new Map();
  const skipped = [];
  for (const id of ids) {
    const winners = new Map(load(SCORES, id, 2).rows.filter((r) => r.won).map((r) => [`${r.session}|${r.g}|${r.n}`, r]));
    const logs = new Map(load(CACHE, id, CACHE_VERSION).rounds.map((r) => [`${r.session}|${r.g}|${r.n}`, r]));
    for (const g of games.filter((x) => x.series_id === id)) {
      const list = [];
      // A few games have gaps in GRID's round numbers, so the finished rounds are taken in order, not counted from 1.
      const finished = [...winners].filter(([k]) => k.startsWith(`${g.session}|${g.game_id}|`)).sort((a, b) => a[1].n - b[1].n);
      for (const [k, won] of finished) {
        const r = logs.get(k);
        if (r?.fe && r.players.length === 10) list.push({ ...r, winner: won.team, attackWon: won.side === "attacker" ? 1 : 0 });
      }
      if (list.length === +g.team1_score + +g.team2_score) byGame.set(g, list);
      else skipped.push(g.game_id); // the score before each round must be certain
    }
  }
  return { byGame, skipped };
}

/** Log loss, AUC and calibration of the round model on rounds it was not fitted on. */
function checkModel(w, rounds) {
  const p = [];
  const y = [];
  const add = (r) => (s, t) => decided(s) == null && (p.push(attackWinProb(w, s, t)), y.push(r.attackWon));
  for (const r of rounds) replay(r, { onTick: add(r), onEvent: (_e, _b, after, t) => add(r)(after, t) });
  const bands = [...Map.groupBy(p.keys(), (i) => Math.min(9, Math.floor(p[i] * 10)))].sort((a, b) => a[0] - b[0]).map(([b, ids]) => {
    const mean = (v) => Math.round((1000 * ids.reduce((s, i) => s + v[i], 0)) / ids.length) / 10;
    return { from_pct: b * 10, n: ids.length, predicted_pct: mean(p), actual_pct: mean(y) };
  });
  return { rounds: rounds.length, states: p.length, log_loss: logLoss(p, y), auc: auc(p, y), calibration_error_pp: bands.reduce((s, b) => s + b.n * Math.abs(b.predicted_pct - b.actual_pct), 0) / p.length, bands };
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const r1 = (x) => Math.round(x * 10) / 10;

async function main() {
  const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const dir = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`GRID data folder not found: ${dir}`);
  if (!arg("--out")) throw new Error("--out <folder outside the repository> is required");
  const out = resolve(arg("--out"));
  if (isInside(out, REPO_ROOT) || isInside(out, dir)) throw new Error(`Refusing to write GRID-derived rows inside the repository or the data folder: ${out}`);
  const only = arg("--only")?.split(",");

  const series = new Map(readCsv(join(dir, "val", "series.csv")).map((s) => [s.series_id, s]));
  const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True");
  const names = new Map(readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val").map((r) => [`${r.session}|${r.game_id}|${r.player_id}`, r]));
  const ids = [...new Set(games.map((g) => g.series_id))];
  if (process.argv.includes("--fresh")) await rm(CACHE, { recursive: true, force: true });
  await Promise.all([mkdir(CACHE, { recursive: true }), mkdir(out, { recursive: true })]);
  const missing = ids.filter((id) => !load(SCORES, id, 2));
  if (missing.length) throw new Error(`Run build_player_scores.mjs first: ${missing.length} series are not in ${SCORES}`);
  const jobs = ids.filter((id) => !load(CACHE, id, CACHE_VERSION)).map((id) => ({ id, path: join(dir, series.get(id).file) }));
  jobs.sort((a, b) => statSync(b.path).size - statSync(a.path).size);
  console.log(`${games.length} valid games in ${ids.length} series, ${jobs.length} reads to do`);
  const failed = jobs.length ? await readAll(jobs) : [];
  if (failed.length) throw new Error(`Could not read ${failed.length} series:\n${failed.join("\n")}`);

  const { byGame, skipped } = loadRounds(games, ids);
  const part = split(ids, 1);
  const pool = (p) => [...byGame].filter(([g]) => part.get(g.series_id) === p).flatMap(([, l]) => l);
  const w = fitRoundModel(pool("train"));
  const check = { games: games.length, games_listed: 0, games_skipped: skipped, model_on_unseen_series: checkModel(w, pool("test")) };

  const rows = [];
  const json = [];
  for (const [g, rounds] of byGame) {
    if (only && !only.includes(g.series_id)) continue;
    const score = { [g.team1_id]: 0, [g.team2_id]: 0 };
    const plays = [];
    for (const [i, r] of rounds.entries()) {
      const before = { ...score };
      const weight = roundWeight(score[g.team1_id], score[g.team2_id]);
      for (const p of roundPlays(w, r, weight)) plays.push({ ...p, round: i + 1, grid_round: r.n, before });
      score[r.winner]++;
    }
    const teamName = { [g.team1_id]: g.team1_name, [g.team2_id]: g.team2_name };
    const loser = g.winner_team_id === g.team1_id ? g.team2_id : g.team1_id;
    const who = (id) => names.get(`${g.session}|${g.game_id}|${id}`);
    const pick = pickPlays(plays, g.winner_team_id);
    const title = `${teamName[g.winner_team_id]} ${score[g.winner_team_id]}-${score[loser]} ${teamName[loser]}`;
    const entry = { series_id: g.series_id, game_id: g.game_id, game_number: +g.game_number, date: g.started_at.slice(0, 10), map: g.map, title, winner_team_id: g.winner_team_id, plays: [] };
    for (const [group, label] of [["won_it", "승리를 만든 플레이"], ["rest", "그 밖의 빛난 플레이"]])
      pick[group].forEach((p, i) => {
        const enemy = p.team === g.team1_id ? g.team2_id : g.team1_id;
        const at = `${p.before[p.team]}-${p.before[enemy]}`;
        const t = p.events[0].t;
        rows.push({ 날짜: entry.date, 경기: title, 맵: g.map, 구분: label, 순위: i + 1, 라운드: p.round, "당시 스코어": ` ${at}`, "라운드 시작 후": ` ${clock(t)}`, 선수: who(p.player)?.player_name ?? p.player, 팀: teamName[p.team], 유형: playType(p), 플레이: describe(p), "경기 기여(%)": r1(p.share), "라운드 가치": grade(p.value) });
        entry.plays.push({
          group, rank: i + 1, round: p.round, grid_round: p.grid_round, score_before: at, t: r1(t), player_id: p.player, player: who(p.player)?.player_name ?? "", agent: who(p.player)?.character_name ?? "", team_id: p.team, team: teamName[p.team],
          type: playType(p), text: describe(p), round_won: p.won, match_share_pct: r1(p.share), round_value: Math.round(p.value * 1000) / 1000, round_grade: grade(p.value),
          events: p.events.map((e) => ({ k: e.k, t: r1(e.t), victim: e.victim && (who(e.victim)?.player_name ?? e.victim), weapon: e.weapon, own: e.own, enemy: e.enemy, gain_pp: r1(100 * e.gain) })),
        });
      });
    json.push(entry);
  }
  if (!rows.length) throw new Error("No game was listed");
  check.games_listed = json.length;
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const cols = Object.keys(rows[0]);
  await Promise.all([
    writeFile(join(out, "key_plays.csv"), `\uFEFF${[cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n")}\n`),
    writeFile(join(out, "key_plays.json"), JSON.stringify(json)),
    writeFile(join(out, "key_plays_checks.json"), JSON.stringify(check, null, 1)),
  ]);
  const { bands, ...m } = check.model_on_unseen_series;
  console.log(JSON.stringify({ games_listed: json.length, skipped: skipped.length, rows: rows.length, ...m }));
}
if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
