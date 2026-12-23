// The list of matches for match prep (matches.json): one entry per match folder, read from that folder's own files.
// Only the fields the app uses. Newest match first.
//
//   node pipeline/build_match_list.mjs --dir <folder of match folders> [--views <folder of as-of views>]
//
// --dir holds one folder per match (<series>/match_prep.json, reminder_candidates.json, ...), as build_opponents.mjs
// writes them. --views holds the as-of view of each match (<series>/asof.json, meta/, val/): with it every entry also
// says when and in which stage the opponent last played before the match (pre-match data only). Writes
// <dir>/matches.json; refuses a --dir inside this repository.
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stageOfEvent } from "./backtest_map_signals.mjs";
import { readCsv } from "./c9_vct_matchup_summary.mjs";
import { isInside } from "./paths.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The files the page needs; a folder without any of them is not a match folder (yet). */
export const REQUIRED = ["match_prep.json", "reminder_candidates.json", "match_outcome.json", "reminder_outcome.json"];

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/**
 * When and in which stage a team last played in an as-of view (every game in it ended before the match). Null when
 * the view has no game of the team.
 * @param {{series_id:string, started_at:string, team1_id:string, team2_id:string}[]} games meta/games.csv rows
 * @param {{series_id:string, event:string}[]} series val/series.csv rows
 */
export function lastPlayed(teamId, games, series) {
  let last = null;
  for (const g of games) {
    if (g.team1_id !== teamId && g.team2_id !== teamId) continue;
    if (!g.started_at) continue;
    if (!last || g.started_at > last.started_at) last = g;
  }
  if (!last) return null;
  const event = series.find((s) => s.series_id === last.series_id)?.event ?? "";
  return { series: last.series_id, date: last.started_at, stage: stageOfEvent(event) };
}

/** One entry of matches.json from the files of one match folder (and its as-of view, when there is one). */
export function matchEntry(series, files, view = null) {
  const { prep, cands } = files;
  const { us, them } = prep.teams;
  const team = (t) => ({ id: String(t.team_id), name: t.name, maps: t.total_maps_before_cutoff });
  return {
    series: String(series),
    us: team(us),
    them: { ...team(them), last: view ? lastPlayed(String(them.team_id), view.games, view.series) : null },
    cutoff_utc: prep.as_of.cutoff_utc,
    league: prep.as_of.scope.leagues.join(", "),
    season: prep.as_of.scope.season,
    stage: prep.pool.stage,
    maps: prep.maps.map((m) => m.map.toLowerCase()),
    habits: cands.candidates.length,
  };
}

/** Newest first; the same cutoff falls back to the series id, so the order never depends on the folder listing. */
export const byNewest = (a, b) => (a.cutoff_utc !== b.cutoff_utc ? (a.cutoff_utc < b.cutoff_utc ? 1 : -1) : a.series < b.series ? 1 : -1);

export function buildMatchList(dir, views = null, log = () => {}) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (!/^\d+$/.test(name)) continue;
    const at = join(dir, name);
    const missing = REQUIRED.filter((f) => !existsSync(join(at, f)));
    if (missing.length) {
      log(`${name}: left out, missing ${missing.join(", ")}`);
      continue;
    }
    const prep = readJson(join(at, "match_prep.json"));
    const cands = readJson(join(at, "reminder_candidates.json"));
    const v = views ? join(views, name) : null;
    const view =
      v && existsSync(join(v, "meta", "games.csv")) && existsSync(join(v, "val", "series.csv"))
        ? { games: readCsv(join(v, "meta", "games.csv")), series: readCsv(join(v, "val", "series.csv")) }
        : null;
    if (views && !view) log(`${name}: no as-of view in ${views}, so the entry does not say when the opponent last played`);
    out.push(matchEntry(name, { prep, cands }, view));
  }
  return out.sort(byNewest);
}

/** Writes <dir>/matches.json in one step (a temporary file renamed over it), so a reader never sees half a file. */
export function writeMatchList(dir, list) {
  const target = join(dir, "matches.json");
  const tmp = `${target}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(list, null, 1)}\n`);
  renameSync(tmp, target);
  return target;
}

function main(argv) {
  let dir = null;
  let views = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir") dir = argv[++i];
    else if (argv[i] === "--views") views = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!dir) throw new Error("--dir <folder of match folders> is required");
  dir = resolve(dir);
  if (isInside(dir, REPO_ROOT)) throw new Error(`Refusing to write inside the repository: ${dir}`);
  const list = buildMatchList(dir, views ? resolve(views) : null, (s) => console.log(s));
  const target = writeMatchList(dir, list);
  console.log(`${target}: ${list.length} matches`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
