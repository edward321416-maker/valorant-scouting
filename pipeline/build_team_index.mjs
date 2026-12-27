// Writes web/public/data/index.json (schema 4) from the committed team files and three GRID tables, without reading the
// feeds. The team files (web/public/data/teams/*.json) are only read, never written.
//
//   node pipeline/build_team_index.mjs        # uses STL_DATA_DIR or ../stl-hackathon-2026-grid-starter
//
// Needs meta/games.csv, meta/rosters.csv and val/series.csv of the GRID data for the last lineups and maps in play.
// The fields are described in docs/data-contract.md; the rules are in team_index.mjs, shared with build_web_snapshots.mjs.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readCsv } from "./reminders/io.mjs";
import { buildIndex, currentMaps, eventsOf, indexEntry, indexText, lastEvents, lastLineup, playedRows, validGames } from "./team_index.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(REPO_ROOT, "web", "public", "data");

// Same resolution order as pipeline/config.py.
function dataDir() {
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) {
    throw new Error(`GRID data folder not found: ${p}\nSet STL_DATA_DIR or clone the data repo next to this one.`);
  }
  return p;
}

const dir = dataDir();
const games = validGames(readCsv(join(dir, "meta", "games.csv")));
const gameById = new Map(games.map((g) => [g.game_id, g]));
const rows = playedRows(readCsv(join(dir, "meta", "rosters.csv")), gameById);
const eventBySeries = new Map(readCsv(join(dir, "val", "series.csv")).map((s) => [s.series_id, s.event]));
const eventOf = (sid) => eventBySeries.get(sid);
const events = eventsOf(games, eventOf);
const last = lastEvents(events);

// Keep the order of the teams the file has now where n_games ties, so a rebuild changes only what changed.
const old = existsSync(join(OUT, "index.json")) ? JSON.parse(readFileSync(join(OUT, "index.json"), "utf8")) : { teams: [] };
const rank = new Map(old.teams.map((t, i) => [t.team_id, i]));
const files = readdirSync(join(OUT, "teams"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9) || a.localeCompare(b));

const entries = files.map((id) => {
  const report = JSON.parse(readFileSync(join(OUT, "teams", `${id}.json`), "utf8"));
  return indexEntry(report, lastLineup(report.team_id, games, rows), currentMaps(report.team_id, report.category, games, eventOf, events, last));
});
const index = buildIndex(entries, new Date().toISOString().replace(/\.\d+Z$/, "Z"), last);
writeFileSync(join(OUT, "index.json"), indexText(index));
const noLineup = entries.filter((e) => !e.lineup).length;
const short = entries.filter((e) => e.lineup && e.lineup.player_ids.length !== 5).length;
console.log(`Wrote index.json: ${entries.length} teams, ${noLineup} without a lineup, ${short} with a last lineup of other than five players`);
