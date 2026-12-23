// Builds match_starts.json for the match-prep page: for each evidence round of each habit, where the player's four
// teammates stood when the barriers dropped and (attack habits) where the spike went (see reminders/starts.mjs).
// Reads the same as-of view as build_reminder_candidates.mjs and the reminder_candidates.json it wrote.
//
//   node pipeline/build_match_starts.mjs --data D:/Temp/c9-asof-views/2843069 --candidates <match folder>/reminder_candidates.json \
//        --meta-dir <folder with maps.json, agents.json> --out <match folder>
//
// Writes only <out>/match_starts.json, and refuses any --out inside this repository: the positions come from GRID
// events. Reads only the feeds of the series named in the evidence, with its own small reader (not readSeries, so the
// shared per-series cache is untouched), and keeps no cache. Needs Node 24. No network calls.
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "./paths.mjs";
import { asOfProblem } from "./reminders/aggregate.mjs";
import { lines, readCsv } from "./reminders/io.mjs";
import { loadMeta } from "./reminders/meta.mjs";
import { RoundStartReader, buildStarts } from "./reminders/starts.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NEEDLES = ["game-started-round", "round-started-freezetime", "round-ended-freezetime", "round-!ended-freezetime", "player-completed-plantBomb", "player-!completed-plantBomb"].map((t) => `"type":"${t}"`);

const folder = (raw) => {
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`folder not found: ${p}`);
  return p;
};

async function main() {
  const args = process.argv.slice(2);
  let data = process.env.STL_DATA_DIR;
  let cands = null;
  let out = null;
  let metaDir = process.env.VALORANT_API_DIR || null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data") data = args[++i];
    else if (args[i] === "--candidates") cands = args[++i];
    else if (args[i] === "--out") out = resolve(args[++i]);
    else if (args[i] === "--meta-dir") metaDir = args[++i];
    else throw new Error(`unknown argument ${args[i]}`);
  }
  if (!data || !cands || !out || !metaDir) throw new Error("--data, --candidates, --meta-dir and --out are required");
  if (isInside(out, REPO_ROOT)) throw new Error(`Refusing to write inside the repository: ${out}`);
  const dir = folder(data);
  const asOfPath = join(dir, "asof.json");
  if (!existsSync(asOfPath)) throw new Error(`${dir} has no asof.json`);
  const asOf = JSON.parse(readFileSync(asOfPath, "utf8"));
  const problem = asOfProblem(asOf);
  if (problem) throw new Error(`${asOfPath} cannot be used: ${problem}`);
  const file = JSON.parse(readFileSync(cands, "utf8"));
  if (file.kind !== "reminder_candidates") throw new Error(`${cands} is not a reminder_candidates file`);
  if (file.as_of?.fingerprint !== asOf.fingerprint) throw new Error(`${cands} was not built from this as-of view (fingerprints differ)`);
  const meta = await loadMeta(folder(metaDir));

  // Only the rounds the evidence names, per series.
  const wanted = new Map();
  for (const h of file.candidates) {
    for (const e of h.evidence) {
      if (!wanted.has(e.series_id)) wanted.set(e.series_id, new Set());
      for (const n of e.rounds) wanted.get(e.series_id).add(`${e.game_id}:${n}`);
    }
  }
  const byId = new Map(readCsv(join(dir, "val", "series.csv")).map((s) => [s.series_id, s]));
  const rounds = {};
  const missing = [];
  for (const [sid, keys] of wanted) {
    const sr = byId.get(sid);
    if (!sr || !existsSync(join(dir, sr.file))) {
      missing.push(sid);
      continue;
    }
    const reader = new RoundStartReader(keys);
    for await (const line of lines(join(dir, sr.file))) {
      if (!NEEDLES.some((n) => line.includes(n))) continue;
      reader.push(JSON.parse(line));
    }
    rounds[sid] = reader.result();
  }
  const { starts, stats } = buildStarts({ candidates: file.candidates, rounds, callouts: meta.callouts, toUV: meta.toUV, targetSeriesId: asOf.target_series_id });
  await mkdir(out, { recursive: true });
  const json = JSON.stringify(starts);
  await writeFile(join(out, "match_starts.json"), json);
  console.log(
    `match_starts.json: ${stats.entries} of ${stats.rounds} evidence rounds placed (${stats.noRound} without the round's start, ${stats.noTeam} without the player's team, ` +
      `${stats.noPositions} without all four positions); plants: ${stats.plants} at a site, ${stats.plantNoPosition} without a position, ${stats.noPlant} rounds without a plant; ` +
      `${missing.length} series not in the view${missing.length ? ` (${missing.join(", ")})` : ""}; ${Object.keys(starts.habits).length} habits, ${Math.round(json.length / 1024)} KB -> ${out}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
