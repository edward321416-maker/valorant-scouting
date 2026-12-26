// Builds match_path.json for the match-prep page: per map the five agents the opponent played last, the habits
// worth showing and their order, and where the other four stood (see path/match_path.mjs).
//
//   node pipeline/build_match_path.mjs --full-data <full data folder> --match <match folder> --out <folder>
//
// Writes only <out>/match_path.json, and refuses any --out inside this repository: everything here is built from GRID
// data. Reads meta/games.csv and meta/rosters.csv from --full-data (international events are not in a single-league
// as-of view; five.mjs drops every game that did not start before the cutoff). Needs Node 24. No network calls.
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "./paths.mjs";
import { buildMatchPath } from "./path/match_path.mjs";
import { asOfProblem } from "./reminders/aggregate.mjs";
import { readCsv } from "./reminders/io.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const folder = (raw) => {
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`folder not found: ${p}`);
  return p;
};

async function main() {
  const args = process.argv.slice(2);
  let fullData = null;
  let matchDir = null;
  let out = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--full-data") fullData = args[++i];
    else if (args[i] === "--match") matchDir = args[++i];
    else if (args[i] === "--out") out = resolve(args[++i]);
    else throw new Error(`unknown argument ${args[i]}`);
  }
  if (!fullData || !matchDir || !out) throw new Error("--full-data, --match and --out are required");
  if (isInside(out, REPO_ROOT)) throw new Error(`Refusing to write inside the repository: ${out}`);

  const dataDir = folder(fullData);
  const mDir = folder(matchDir);

  const prep = JSON.parse(readFileSync(join(mDir, "match_prep.json"), "utf8"));
  const problem = asOfProblem(prep.as_of);
  if (problem) throw new Error(`match_prep.json as_of cannot be used: ${problem}`);

  const candidates = JSON.parse(readFileSync(join(mDir, "reminder_candidates.json"), "utf8"));
  if (candidates.kind !== "reminder_candidates") throw new Error("reminder_candidates.json has unexpected kind");

  const starts = JSON.parse(readFileSync(join(mDir, "match_starts.json"), "utf8"));
  if (starts.kind !== "match_starts") throw new Error("match_starts.json has unexpected kind");

  const games = readCsv(join(dataDir, "meta", "games.csv"));
  const rosters = readCsv(join(dataDir, "meta", "rosters.csv"));

  const { path, stats } = buildMatchPath({ prep, candidates, starts, games, rosters });
  await mkdir(out, { recursive: true });
  const json = JSON.stringify(path);
  await writeFile(join(out, "match_path.json"), json);
  console.log(
    `match_path.json: ${stats.maps} maps, ${stats.habits} habits (${stats.noPlaced} without a placed round), ` +
      `${stats.leftOut} games left out, ${Math.round(json.length / 1024)} KB -> ${out}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
