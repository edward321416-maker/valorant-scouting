// Builds match_scenes.json for the match-prep page: where each evidence round of each habit sits in a recording,
// as seconds from round 1 of the series' first map (see reminders/scenes.mjs). Reads the same as-of view as
// build_reminder_candidates.mjs and the reminder_candidates.json it wrote.
//
//   node pipeline/build_match_scenes.mjs --data D:/Temp/c9-asof-views/2843069 --candidates <match folder>/reminder_candidates.json \
//        --meta-dir <folder with maps.json, agents.json> --out <match folder>
//
// Writes only <out>/match_scenes.json, and refuses any --out inside this repository: the seconds come from GRID event
// times. Needs Node 24. No network calls. Uses the same per-series cache as the reminder candidates (pipeline/cache/reminders/).
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { asOfProblem } from "./reminders/aggregate.mjs";
import { cachedSeries, firstOfEachGame, readCsv } from "./reminders/io.mjs";
import { loadMeta } from "./reminders/meta.mjs";
import { buildScenes } from "./reminders/scenes.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "reminders"); // git-ignored

const folder = (raw) => {
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`folder not found: ${p}`);
  return p;
};
const inside = (child, parent) => {
  const r = relative(parent, child);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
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
  if (inside(out, REPO_ROOT)) throw new Error(`Refusing to write inside the repository: ${out}`);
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

  const want = new Set(file.candidates.flatMap((h) => h.evidence.map((e) => e.series_id)));
  const byId = new Map(readCsv(join(dir, "val", "series.csv")).map((s) => [s.series_id, s]));
  const { games } = firstOfEachGame(readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True" && want.has(g.series_id)));
  const series = {};
  for (const sid of want) {
    const sr = byId.get(sid);
    if (!sr) continue;
    const s = await cachedSeries(CACHE, dir, sr);
    series[sid] = {
      games: games.filter((g) => g.series_id === sid).map((g) => ({ game_id: g.game_id, game_number: Number(g.game_number), map: g.map })),
      rounds: s.rounds.map((r) => ({ g: r.g, n: r.n, fe: r.fe })),
      casts: s.casts,
    };
  }
  const { scenes, stats } = buildScenes({ candidates: file.candidates, series, callouts: meta.callouts, targetSeriesId: asOf.target_series_id });
  await mkdir(out, { recursive: true });
  const json = JSON.stringify(scenes);
  await writeFile(join(out, "match_scenes.json"), json);
  console.log(
    `match_scenes.json: ${stats.scenes} of ${stats.rounds} evidence rounds placed (${stats.noSeries} without a first round, ${stats.noRound} without the round, ${stats.noCast} without the cast), ` +
      `${Object.keys(scenes.habits).length} habits, ${Object.keys(scenes.series).length} series, ${Math.round(json.length / 1024)} KB -> ${out}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
