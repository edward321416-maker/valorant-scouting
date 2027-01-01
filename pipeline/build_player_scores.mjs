// Per-game player scores and every metric behind them, from the GRID feeds.
//
//   node pipeline/build_player_scores.mjs --out <folder outside the repo> [--fresh] [--only <series id,...>]
//
// Writes (GRID-derived, so never inside this repository or the data folder; --out is checked):
//   game_player_scores.csv   one row per player per valid game
//   round_player_stats.csv   one row per player per round
//   player_summary.csv       one row per player over all their games
//   ability_stats.csv        one row per player, game and ability: casts, casts that did damage, damage, kills
//   checks.json              how the rebuilt numbers compare with GRID's own box score
// Rules: player_scores.mjs. Per-series results are cached in pipeline/cache/player-scores/ (ignored by git).
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { isInside } from "./paths.mjs";
import { lines, readCsv } from "./reminders/io.mjs";
import { readAbilitySeries } from "./ability_hits.mjs";
import { addTrackerScore, combatScore, isKast, roundFacts, vlrEstimate } from "./player_scores.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "player-scores");
const CACHE_VERSION = 2;
const ABILITY_CACHE = join(REPO_ROOT, "pipeline", "cache", "ability-hits");
const ABILITY_CACHE_VERSION = 1;

const KILLS = { "player-killed-player": "kill", "player-teamkilled-player": "teamkill", "player-selfkilled-player": "selfkill" };
const REVIVES = new Set(["player-revived-player", "player-selfrevived-player"]);
const WANTED = [
  ...Object.keys(KILLS),
  ...REVIVES,
  "player-damaged-player",
  "player-!killed-player",
  "player-!damaged-player",
  "game-started-round",
  "round-ended-freezetime",
  "grid-started-feed",
  "game-ended-round",
  "series-ended-game",
  "tournament-ended-series",
].map((t) => `"type":"${t}"`);

const objective = (p, type) => p.objectives?.find((o) => o.type === type)?.completionCount ?? 0;
const enemyDamage = (p) =>
  (p.damageDealtTargets ?? []).reduce((s, x) => s + (x.damageTypes ?? []).filter((d) => d.type === "enemyDamage").reduce((a, d) => a + d.damageAmount, 0), 0);

async function readSeries({ dir, seriesId, feed }) {
  let logs = new Map(); // "<game>:<round>" -> {log, loadout}
  let cur = null;
  let last = null; // raw line of the latest complete state after a game ended
  let session = 0;
  const out = [];

  const flush = () => {
    if (last) {
      const env = JSON.parse(last);
      const state = env.events.findLast((e) => e.includesFullState && e.seriesState?.games)?.seriesState;
      for (const g of state?.games ?? []) out.push(...gameRows(g, logs, session));
    }
    logs = new Map();
    cur = null;
    last = null;
  };

  for await (const line of lines(join(dir, feed))) {
    if (!WANTED.some((n) => line.includes(n))) continue;
    if (line.includes('"type":"grid-started-feed"')) {
      flush();
      session++;
      continue;
    }
    // Every one of these carries the complete state, so a feed that stops early still keeps its last finished round.
    if (/"type":"(game-ended-round|series-ended-game|tournament-ended-series)"/.test(line) && line.includes('"includesFullState":true') && line.includes('"seriesState":{')) last = line;
    const env = JSON.parse(line);
    const t = Date.parse(env.occurredAt);
    for (const e of env.events) {
      if (e.type === "game-started-round") {
        // A restarted round starts again from an empty log.
        cur = { log: [], loadout: {} };
        logs.set(`${e.actor.id}:${e.target.state?.sequenceNumber ?? e.target.id.replace("round-", "")}`, cur);
        continue;
      }
      if (!cur) continue;
      if (e.type === "round-ended-freezetime") {
        const g = e.seriesState?.games?.find((x) => x.started && !x.finished);
        for (const tm of g?.teams ?? []) for (const p of tm.players ?? []) cur.loadout[p.id] = p.loadoutValue;
      } else if (KILLS[e.type]) {
        const assists = [];
        for (const tm of e.seriesStateDelta?.games?.[0]?.segments?.[0]?.teams ?? [])
          for (const p of tm.players ?? []) if (p.killAssistsGiven > 0) assists.push(p.id);
        cur.log.push({ k: KILLS[e.type], t, a: e.actor.id, v: e.target.id, assists });
      } else if (REVIVES.has(e.type)) cur.log.push({ k: "revive", t, a: e.actor.id, v: e.target.id });
      else if (e.type === "player-damaged-player") {
        const d = e.actor.stateDelta?.round;
        cur.log.push({ k: "damage", t, a: e.actor.id, v: e.target.id, dmg: d?.damageDealt ?? 0, src: d?.damageDealtSources?.[0]?.source?.name, part: d?.damageDealtTargets?.[0]?.target?.name });
      } else if (e.type === "player-!killed-player" || e.type === "player-!damaged-player") {
        const k = e.type === "player-!killed-player" ? "kill" : "damage";
        const dmg = -(e.actor.stateDelta?.round?.damageDealt ?? 0);
        const i = cur.log.findLastIndex((x) => x.k === k && x.a === e.actor.id && x.v === e.target.id && (k === "kill" || x.dmg === dmg));
        if (i >= 0) cur.log.splice(i, 1);
      }
    }
  }
  flush();
  return { v: CACHE_VERSION, seriesId, rows: out };
}

/** One row per player per finished round. Box-score numbers come from GRID's final state, the rest from the event log. */
function gameRows(g, logs, session) {
  const rows = [];
  for (const seg of g.segments ?? []) {
    if (seg.type !== "round") continue;
    const winner = seg.teams.find((t) => t.won);
    if (!winner) continue;
    const players = seg.teams.flatMap((t) => (t.players ?? []).filter((p) => p.participationStatus !== "inactive").map((p) => ({ id: p.id, team: t.id })));
    const round = logs.get(`${g.id}:${seg.sequenceNumber}`);
    const facts = roundFacts(players, round?.log ?? [], winner.id);
    for (const t of seg.teams)
      for (const p of t.players ?? []) {
        const x = facts.get(p.id);
        if (!x) continue;
        const ev = { ek: x.kills, ed: x.deaths, ea: x.assists, edmg: x.dmg };
        const r = { ...x, kills: p.kills ?? 0, deaths: p.deaths ?? 0, assists: p.killAssistsGiven ?? 0, dmg: enemyDamage(p) };
        rows.push({
          session, g: g.id, n: seg.sequenceNumber, team: t.id, p: p.id, side: t.side, won: t.won ? 1 : 0, win_type: winner.winType ?? "",
          loadout: round?.loadout[p.id] ?? null, ...r, ...ev,
          plants: objective(p, "plantBomb"), defuses: objective(p, "defuseBomb"), orbs: objective(p, "captureUltimateOrb"),
          logged: round ? 1 : 0,
        });
      }
  }
  return rows;
}

if (!isMainThread) {
  parentPort.on("message", async (job) => {
    try {
      const file = `${job.seriesId}.json`;
      if (job.kind === "ability") await writeFile(join(ABILITY_CACHE, file), JSON.stringify({ v: ABILITY_CACHE_VERSION, rows: await readAbilitySeries(join(job.dir, job.feed)) }));
      else await writeFile(join(CACHE, file), JSON.stringify(await readSeries(job)));
      parentPort.postMessage({ ok: true });
    } catch (err) {
      parentPort.postMessage({ ok: false, seriesId: job.seriesId, error: String(err?.stack ?? err) });
    }
  });
}

async function runWorkers(jobs) {
  const failures = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs.length, availableParallelism() - 2)) }, () =>
      new Promise((done, fail) => {
        const w = new Worker(fileURLToPath(import.meta.url));
        const feed = () => (next < jobs.length ? w.postMessage(jobs[next++]) : w.terminate().then(done));
        w.on("error", fail);
        w.on("message", (m) => {
          if (!m.ok) failures.push(m);
          feed();
        });
        feed();
      }),
    ),
  );
  return failures;
}

const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;
const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);

/** Every metric of one player over some rounds. */
export function metrics(rs) {
  const n = rs.length;
  const s = (k) => sum(rs, k);
  const kills = s("kills");
  const deaths = s("deaths");
  const dmg = s("dmg");
  const taken = s("dmg_taken");
  const kast = rs.filter(isKast).length / n;
  const att = rs.filter((r) => r.side === "attacker");
  const def = rs.filter((r) => r.side === "defender");
  const acs = (x) => (x.length ? r1(x.reduce((a, r) => a + combatScore(r), 0) / x.length) : "");
  const loadout = rs.every((r) => r.loadout != null) ? s("loadout") : 0;
  const multi = (k) => rs.filter((r) => r.kills === k).length;
  const cl = (k, key) => rs.filter((r) => r.clutch_vs === k && (key !== "won" || r.clutch_won)).length;
  return {
    rounds: n, rounds_won: s("won"), round_win_pct: r3(s("won") / n),
    acs: r1(rs.reduce((a, r) => a + combatScore(r), 0) / n),
    combat_score: rs.reduce((a, r) => a + combatScore(r), 0), cs_damage: dmg, cs_kill_points: s("kill_points"), cs_multikill_points: s("multikill_points"), cs_assist_points: 25 * s("nd_assists"),
    vlr_est: Math.round(100 * vlrEstimate({ kpr: kills / n, dpr: deaths / n, apr: s("assists") / n, adr: dmg / n, kast })) / 100,
    kast: r3(kast), dd_per_round: r1((dmg - taken) / n),
    kills, deaths, assists: s("assists"), kd_diff: kills - deaths, kd: deaths ? r3(kills / deaths) : "",
    kpr: r3(kills / n), dpr: r3(deaths / n), apr: r3(s("assists") / n), survival_pct: r3(s("survived") / n),
    adr: r1(dmg / n), damage_taken_per_round: r1(taken / n),
    hs_pct: s("hits") ? r3(s("head") / s("hits")) : "", head_hits: s("head"), body_hits: s("hits") - s("head") - s("leg"), leg_hits: s("leg"),
    fk: s("fk"), fd: s("fd"), fk_diff: s("fk") - s("fd"),
    trade_kills: s("trade_kills"), traded_deaths: s("traded"), non_damage_assists: s("nd_assists"), self_deaths: s("self_deaths"),
    k2: multi(2), k3: multi(3), k4: multi(4), k5: rs.filter((r) => r.kills >= 5).length,
    ...Object.fromEntries([1, 2, 3, 4, 5].flatMap((k) => [[`clutch_1v${k}_won`, cl(k, "won")], [`clutch_1v${k}_played`, cl(k)]])),
    plants: s("plants"), defuses: s("defuses"), ult_orbs: s("orbs"),
    avg_loadout: loadout ? Math.round(loadout / n) : "", dmg_per_1k_loadout: loadout ? r1((dmg / loadout) * 1000) : "",
    attack_rounds: att.length, attack_acs: acs(att), defense_rounds: def.length, defense_acs: acs(def),
  };
}

/**
 * One row per player, game and ability. expected_dmg is the ability's average damage per cast over all games times the
 * player's casts: hit rates of different abilities cannot be compared, damage above that expectation can.
 */
function abilityTable(ids, read, games) {
  const valid = new Set(games.map((g) => `${g.series_id}|${g.game_id}`));
  const acc = new Map();
  for (const id of ids)
    for (const [g, , p, ability, casts, hitCasts, hits, dmg, kills] of read(id)?.rows ?? []) {
      if (!valid.has(`${id}|${g}`)) continue;
      const k = `${id}|${g}|${p}|${ability}`;
      if (!acc.has(k)) acc.set(k, { series_id: id, game_id: g, player_id: p, ability, casts: 0, hit_casts: 0, damage_events: 0, dmg: 0, ability_kills: 0 });
      const r = acc.get(k);
      r.casts += casts;
      r.hit_casts += hitCasts;
      r.damage_events += hits;
      r.dmg += dmg;
      r.ability_kills += kills;
    }
  const rows = [...acc.values()];
  for (const list of Map.groupBy(rows, (r) => r.ability).values()) {
    const casts = sum(list, "casts");
    const hitCasts = sum(list, "hit_casts");
    // Abilities that never or almost never do damage have no hit rate; abilities without cast events have no expectation.
    const damaging = casts > 0 && hitCasts / casts >= 0.005;
    const perCast = damaging ? sum(list, "dmg") / casts : 0;
    for (const r of list) Object.assign(r, { damaging: damaging ? 1 : 0, hit_rate: damaging && r.casts ? r3(r.hit_casts / r.casts) : "", expected_dmg: damaging ? r1(perCast * r.casts) : "" });
  }
  return rows;
}

function abilityMetrics(list, rounds, allDamage) {
  const d = list.filter((r) => r.damaging && r.casts);
  const dmg = sum(list, "dmg");
  const casts = sum(d, "casts");
  return {
    ability_casts: sum(list, "casts"), damaging_casts: casts, damaging_casts_hit: sum(d, "hit_casts"), ability_hit_rate: casts ? r3(sum(d, "hit_casts") / casts) : "",
    ability_dmg: dmg, ability_dmg_per_round: r1(dmg / rounds), ability_dmg_share: allDamage ? r3(dmg / allDamage) : "",
    ability_dmg_vs_expected: r1((sum(d, "dmg") - sum(d, "expected_dmg")) / rounds), ability_kills: sum(list, "ability_kills"),
  };
}

async function writeCsv(path, rows) {
  const cols = Object.keys(rows[0]);
  const cell = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replaceAll('"', '""')}"` : String(v ?? ""));
  // The byte-order mark makes Excel read the file as UTF-8.
  await writeFile(path, `\uFEFF${[cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n")}\n`);
}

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
  const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True" && (!only || only.includes(g.series_id)));
  const roster = new Map(readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val").map((r) => [`${r.session}|${r.game_id}|${r.player_id}`, r]));

  if (process.argv.includes("--fresh")) await Promise.all([CACHE, ABILITY_CACHE].map((c) => rm(c, { recursive: true, force: true })));
  await Promise.all([mkdir(CACHE, { recursive: true }), mkdir(ABILITY_CACHE, { recursive: true }), mkdir(out, { recursive: true })]);
  const cached = (id, folder = CACHE, version = CACHE_VERSION) => {
    try {
      const c = JSON.parse(readFileSync(join(folder, `${id}.json`), "utf8"));
      return c.v === version ? c : null;
    } catch {
      return null;
    }
  };
  const ids = [...new Set(games.map((g) => g.series_id))];
  const abilities = (id) => cached(id, ABILITY_CACHE, ABILITY_CACHE_VERSION);
  const job = (kind) => (id) => ({ kind, dir, seriesId: id, feed: series.get(id).file });
  const jobs = [...ids.filter((id) => !cached(id)).map(job("rounds")), ...ids.filter((id) => !abilities(id)).map(job("ability"))];
  // Largest feeds first, so no worker is left alone with a big one at the end.
  jobs.sort((a, b) => statSync(join(dir, b.feed)).size - statSync(join(dir, a.feed)).size);
  console.log(`${games.length} valid games in ${ids.length} series, ${jobs.length} reads to do`);
  const failures = jobs.length ? await runWorkers(jobs) : [];
  for (const f of failures) console.error(`failed ${f.seriesId}: ${f.error.split("\n")[0]}`);

  const byGame = new Map();
  for (const id of ids)
    for (const r of cached(id)?.rows ?? []) {
      const k = `${id}|${r.session}|${r.g}`;
      if (!byGame.has(k)) byGame.set(k, []);
      byGame.get(k).push(r);
    }

  const abilityRows = abilityTable(ids, abilities, games);
  const abilityOf = Map.groupBy(abilityRows, (r) => `${r.series_id}|${r.game_id}|${r.player_id}`);

  const rows = [];
  const roundRows = [];
  const byPlayer = new Map();
  const check = { games: games.length, games_scored: 0, games_without_rounds: [], games_not_10_players: [], score_mismatch: [], player_rounds: 0, unlogged: 0, kills_differ: 0, deaths_differ: 0, assists_differ: 0, damage_differ: 0, failures: failures.map((f) => f.seriesId) };
  for (const g of games) {
    const rs = byGame.get(`${g.series_id}|${g.session}|${g.game_id}`);
    if (!rs) {
      check.games_without_rounds.push(g.game_id);
      continue;
    }
    check.games_scored++;
    const won = (id) => new Set(rs.filter((r) => r.team === id && r.won).map((r) => r.n)).size;
    if (won(g.team1_id) !== +g.team1_score || won(g.team2_id) !== +g.team2_score) check.score_mismatch.push(g.game_id);
    const players = Map.groupBy(rs, (r) => r.p);
    if (players.size !== 10) check.games_not_10_players.push(g.game_id);
    for (const [p, prs] of players) {
      const who = roster.get(`${g.session}|${g.game_id}|${p}`);
      const mine = prs[0].team === g.team1_id;
      const row = {
        series_id: g.series_id, event: series.get(g.series_id).event, stage: series.get(g.series_id).stage, date: g.started_at.slice(0, 10), patch: g.patch,
        game_id: g.game_id, game_number: +g.game_number, map: g.map, team_id: prs[0].team, team: mine ? g.team1_name : g.team2_name, opponent: mine ? g.team2_name : g.team1_name,
        player_id: p, player: who?.player_name ?? "", agent: who?.character_name ?? "", won_game: g.winner_team_id ? (g.winner_team_id === prs[0].team ? 1 : 0) : "",
        ...metrics(prs),
        ...abilityMetrics(abilityOf.get(`${g.series_id}|${g.game_id}|${p}`) ?? [], prs.length, sum(prs, "dmg")),
      };
      rows.push(row);
      for (const a of abilityOf.get(`${g.series_id}|${g.game_id}|${p}`) ?? []) Object.assign(a, { player: row.player, agent: row.agent, team: row.team, map: g.map, date: row.date });
      if (!byPlayer.has(p)) byPlayer.set(p, []);
      byPlayer.get(p).push({ row, prs });
      for (const r of prs) {
        check.player_rounds++;
        if (!r.logged) check.unlogged++;
        if (r.ek !== r.kills) check.kills_differ++;
        if (r.ed !== r.deaths) check.deaths_differ++;
        if (r.ea !== r.assists) check.assists_differ++;
        if (r.edmg !== r.dmg) check.damage_differ++;
        const { ek, ed, ea, edmg, session, g: _g, n, team, p: _p, logged, ...facts } = r;
        roundRows.push({ series_id: g.series_id, game_id: g.game_id, map: g.map, round: n, team_id: team, player_id: p, player: row.player, agent: row.agent, ...facts, combat_score: combatScore(r), kast: isKast(r) });
      }
    }
  }
  if (!rows.length) throw new Error("No game was scored");

  addTrackerScore(rows, "trs_est");
  const level = (e) => (/^Game Changers/.test(e) ? "GC" : "VCT");
  for (const grp of Map.groupBy(rows, (r) => level(r.event)).values()) addTrackerScore(grp, "trs_est_level");

  const summary = [...byPlayer].map(([p, list]) => {
    const newest = list.reduce((a, b) => (b.row.date >= a.row.date ? b : a)).row;
    const n = list.length;
    const mean = (k) => list.reduce((s, x) => s + x.row[k], 0) / n;
    const m = metrics(list.flatMap((x) => x.prs));
    return { player_id: p, player: newest.player, team: newest.team, games: n, games_won: sum(list.map((x) => ({ w: x.row.won_game || 0 })), "w"), trs_est_mean: Math.round(mean("trs_est")), trs_est_level_mean: Math.round(mean("trs_est_level")), ...m };
  });
  summary.sort((a, b) => b.trs_est_mean - a.trs_est_mean);
  // Scores next to the names, metrics after them.
  const lead = ["trs_est", "trs_est_level", "vlr_est"];
  const ordered = rows.map((r) => {
    const head = Object.entries(r).slice(0, 15);
    return { ...Object.fromEntries(head), ...Object.fromEntries(lead.map((k) => [k, r[k]])), ...r };
  });
  await Promise.all([
    writeCsv(join(out, "game_player_scores.csv"), ordered),
    writeCsv(join(out, "round_player_stats.csv"), roundRows),
    writeCsv(join(out, "player_summary.csv"), summary),
    writeCsv(join(out, "ability_stats.csv"), abilityRows.filter((r) => r.player !== undefined)),
    writeFile(join(out, "checks.json"), JSON.stringify(check, null, 1)),
  ]);
  const { games_without_rounds: a, games_not_10_players: b, score_mismatch: c, ...rest } = check;
  console.log(JSON.stringify({ ...rest, games_without_rounds: a.length, games_not_10_players: b.length, score_mismatch: c.length }), `\n${rows.length} player-games -> ${out}`);
}

if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
