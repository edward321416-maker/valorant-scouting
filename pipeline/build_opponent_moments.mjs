// The short list of an opponent's moments worth a look before we play them, and a check that such moments come back.
//
//   node --max-old-space-size=5000 pipeline/build_opponent_moments.mjs --them <team id> --before <ISO date> --out <folder outside the repo>
//        [--maps haven,lotus] [--meta-dir <folder with maps.json, agents.json>] [--per-map 2]
//
// Only matches that started before --before are used, for the opponent, the comparison with other teams and the round model.
// Writes opponent_moments_<team id>.csv (at most --per-map rows of each kind per map) and opponent_moments_checks.json.
// The check replays every team's past match by match over the whole dataset: did the listed habit show in the next match
// on that map more often than for an average player? Rules: opponent_moments.mjs. Needs the caches of position_tracks.mjs,
// build_player_scores.mjs and build_key_plays.mjs. Refuses a folder inside this repository or the data folder.
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRounds } from "./build_key_plays.mjs";
import { fitRoundModel } from "./key_plays.mjs";
import { RULE, example, habits, leagueRates, momentsOf } from "./opponent_moments.mjs";
import { bootstrap } from "./optimize_score.mjs";
import { isInside } from "./paths.mjs";
import { buildGraph } from "./position_value.mjs";
import { CACHE, CACHE_VERSION } from "./position_tracks.mjs";
import { readCsv } from "./reminders/io.mjs";
import { loadMeta } from "./reminders/meta.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
const dir = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
const them = arg("--them");
const before = Date.parse(arg("--before") ?? "");
if (!them || !arg("--out") || Number.isNaN(before)) throw new Error("--them <team id>, --before <ISO date> and --out <folder> are required");
const out = resolve(arg("--out"));
if (isInside(out, REPO_ROOT) || isInside(out, dir)) throw new Error(`Refusing to write GRID-derived rows inside the repository or the data folder: ${out}`);
const perMap = +(arg("--per-map") ?? 2);

const startOf = (g) => Date.parse(g.started_at.includes("T") ? g.started_at : g.started_at.replace(" ", "T"));
const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True");
const ids = [...new Set(games.map((g) => g.series_id))];
const names = new Map(readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val").map((r) => [`${r.game_id}|${r.player_id}`, r.player_name]));
const { callouts } = await loadMeta(arg("--meta-dir"));
const tracks = new Map();
for (const id of ids) {
  const c = JSON.parse(readFileSync(join(CACHE, `${id}.json`), "utf8"));
  if (c.v !== CACHE_VERSION) throw new Error(`Run position_tracks.mjs first: ${id}`);
  for (const r of c.rounds) tracks.set(`${id}|${r.session}|${r.g}|${r.n}`, r);
}
const rounds = [];
for (const [g, list] of loadRounds(games, ids).byGame)
  list.forEach((r, i) => {
    const t = tracks.get(`${g.series_id}|${g.session}|${r.g}|${r.n}`);
    if (t?.fe === r.fe) rounds.push({ ...r, id: rounds.length, game: g, at: startOf(g), number: i + 1, tracks: new Map(t.ids.map((id, k) => [id, t.tracks[k]])) });
  });

/** One entry per team, map, side and match. */
function halvesOf(list) {
  const situation = fitRoundModel(list);
  const halves = new Map();
  for (const [map, l] of Map.groupBy(list, (r) => r.game.map)) {
    const graph = buildGraph(l.flatMap((r) => [...r.tracks.values()]));
    for (const r of l) {
      const own = (team, side) => {
        const k = `${team}|${map}|${side}|${r.game.series_id}`;
        if (!halves.has(k)) halves.set(k, { team, map, side, series: r.game.series_id, at: r.at, played: new Map(), moments: [] });
        return halves.get(k);
      };
      for (const [id, team, side] of r.players) own(team, side).played.set(id, (own(team, side).played.get(id) ?? 0) + 1);
      for (const m of momentsOf(r, graph, callouts[map], situation)) own(m.team, m.side).moments.push({ ...m, round: r.id });
    }
  }
  return [...halves.values()].sort((a, b) => a.at - b.at);
}

// --- does it come back? every team, every match with at least two earlier ones on the map ---
const all = halvesOf(rounds);
const rate = leagueRates(all);
const checked = [];
for (const list of Map.groupBy(all, (h) => `${h.team}|${h.map}|${h.side}`).values())
  for (let i = 2; i < list.length; i++) {
    const now = new Set(list[i].moments.map((m) => `${m.kind}|${m.player}|${m.area}`));
    const roster = new Set(list[i].played.keys());
    const test = (rule, name, order) => {
      const found = habits(list.slice(0, i), rate, { roster, rule });
      for (const kind of ["kill", "alone"])
        for (const h of found.filter((x) => x.kind === kind).sort(order).slice(0, perMap)) checked.push({ name, kind, series: list[i].series, hit: now.has(`${kind}|${h.player}|${h.area}`) ? 1 : 0, league: h.league_match });
    };
    const byImpact = (a, b) => b.impact - a.impact;
    test(RULE, "listed", byImpact);
    test({ minSeries: 1, minRounds: 1, minRatio: 0 }, "biggest_single_moment", (a, b) => example(b).jump - example(a).jump);
  }
const sum = (l, k) => l.reduce((s, x) => s + x[k], 0);
const check = Object.fromEntries([...Map.groupBy(checked, (c) => `${c.name}|${c.kind}`)].map(([k, l]) => [k, {
  n: l.length, seen_next_match_pct: (100 * sum(l, "hit")) / l.length, average_player_pct: (100 * sum(l, "league")) / l.length, lift: sum(l, "hit") / sum(l, "league"),
  ci95: bootstrap(Map.groupBy(l, (x) => x.series), (q) => sum(q, "hit") / sum(q, "league")),
}]));

// --- the list, from what was known before the match ---
const known = halvesOf(rounds.filter((r) => r.at < before));
const knownRate = leagueRates(known);
const mine = known.filter((h) => h.team === them);
if (!mine.length) throw new Error(`No match of team ${them} before ${arg("--before")}`);
const latest = mine.at(-1).series;
const roster = new Set(mine.filter((h) => h.series === latest).flatMap((h) => [...h.played.keys()]));
const wanted = arg("--maps")?.split(",");
const KIND = { kill: "조심할 자리", alone: "노릴 자리" };
const SIDE = { attacker: "공격", defender: "수비" };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const rows = [];
for (const [map, list] of Map.groupBy(mine, (h) => h.map)) {
  if (wanted && !wanted.includes(map)) continue;
  const found = [...Map.groupBy(list, (h) => h.side).values()].flatMap((l) => habits(l, knownRate, { roster })).sort((a, b) => b.impact - a.impact);
  for (const kind of ["kill", "alone"])
    for (const h of found.filter((x) => x.kind === kind).slice(0, perMap)) {
      const e = example(h);
      const r = rounds[e.round];
      const enemy = r.game.team1_id === them ? r.game.team2_name : r.game.team1_name;
      rows.push({ 맵: map, 구분: KIND[kind], "상대 진영": SIDE[h.side], 선수: names.get(`${r.game.game_id}|${h.player}`) ?? h.player, 위치: h.area, "나온 경기": `${h.series}/${h.matches}`, "나온 라운드": `${h.rounds}/${h.played}`, "평균 선수 대비": `${h.ratio.toFixed(1)}배`, "볼 장면": `${r.game.started_at.slice(0, 10)} vs ${enemy} R${r.number} ${clock(e.t)}`, series_id: r.game.series_id });
    }
}
await mkdir(out, { recursive: true });
const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
// A leading space keeps Excel from reading 3/5 as a date.
const text = (k, v) => (String(k).startsWith("나온") ? ` ${v}` : v);
if (rows.length) await writeFile(join(out, `opponent_moments_${them}.csv`), `\uFEFF${[Object.keys(rows[0]).map(q).join(","), ...rows.map((r) => Object.entries(r).map(([k, v]) => q(text(k, v))).join(","))].join("\n")}\n`);
await writeFile(join(out, "opponent_moments_checks.json"), JSON.stringify({ rule: RULE, per_map: perMap, check }, null, 1));
console.table(check);
console.table(rows);
if (!rows.length) console.log("Nothing came back often enough to list.");

// What the match itself showed, when it is in the data: printed only, never used above.
const next = all.find((h) => h.team === them && h.at >= before)?.series;
if (next) for (const r of rows) {
  const h = all.find((x) => x.series === next && x.team === them && x.map === r.맵 && SIDE[x.side] === r["상대 진영"]);
  const hit = h?.moments.filter((m) => KIND[m.kind] === r.구분 && m.area === r.위치 && names.get(`${rounds[m.round].game.game_id}|${m.player}`) === r.선수).length;
  console.log(`next match ${next}: ${r.맵} ${r.선수} ${r.위치} (${r.구분}) ${h ? `${hit}x` : "map not played"}`);
}
