// Builds the reminder candidate files for the screen, from a filtered (as-of) data folder.
//
//   node pipeline/build_reminder_candidates.mjs --data D:/Temp/c9-asof-views/2843069 --out D:/Temp/c9-asof-run/2843069 \
//        --job 97=reminder_candidates.json --job 79=own_habits.json \
//        [--outcome-data <full data folder> --outcome-team 97]
//
// --data must hold an asof.json (pre-match information only). Writes one file per --job (<team>=<file name>).
// --outcome-data (the FULL data folder) and --outcome-team write reminder_outcome.json next to them: what happened in the
// target match, for checking the filter. It is a separate file and never read back by this script or by the screen.
// Writes counts, round numbers, dates and averaged positions only: no events and no raw rows. Needs Node 24. Makes no network calls: --meta-dir
// is a folder with maps.json and agents.json (saved valorant-api.com responses). Output goes only where --out says (default: <repo>/out/reminders/, git-ignored).
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { asOfProblem } from "./reminders/aggregate.mjs";
import { aggregateGame } from "./reminders/backtest_setups.mjs";
import { buildCandidates } from "./reminders/candidates.mjs";
import { CACHE_VERSION, firstOfEachGame, readCsv, readSeries } from "./reminders/io.mjs";
import { loadMeta } from "./reminders/meta.mjs";
import { buildOutcome } from "./reminders/outcome.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "reminders"); // per-series cache (git-ignored)

function folder(raw) {
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`data folder not found: ${p}`);
  return p;
}

async function cachedSeries(dir, sr) {
  const p = join(CACHE, `${sr.series_id}.json`);
  if (existsSync(p)) {
    try {
      const c = JSON.parse(await readFile(p, "utf8"));
      if (c.v === CACHE_VERSION) return c;
    } catch {
      /* re-read */
    }
  }
  const s = await readSeries({ dir, seriesId: sr.series_id, feed: sr.file, supplement: sr.ability_supplement || null });
  await mkdir(CACHE, { recursive: true });
  await writeFile(p, JSON.stringify(s));
  return s;
}

/** Series (with per-player detail) for the given series ids of one data folder. */
async function loadSeries(dir, wantIds, meta) {
  const series = readCsv(join(dir, "val", "series.csv"));
  const byId = new Map(series.map((s) => [s.series_id, s]));
  const { games, repeated } = firstOfEachGame(
    readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True" && byId.has(g.series_id) && (!wantIds || wantIds.has(g.series_id))),
  );
  const rosterRows = readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val");
  const rosterByGame = new Map();
  const names = {};
  for (const r of rosterRows) {
    if (!rosterByGame.has(r.game_id)) rosterByGame.set(r.game_id, []);
    rosterByGame.get(r.game_id).push({ team_id: r.team_id, player_id: r.player_id, character_name: r.character_name });
    names[r.player_id] = r.player_name; // the latest row wins: rosters.csv is in match order
  }
  const out = [];
  for (const sid of new Set(games.map((g) => g.series_id))) {
    const sr = byId.get(sid);
    const data = await cachedSeries(dir, sr);
    const gs = games.filter((g) => g.series_id === sid).sort((a, b) => Number(a.game_number) - Number(b.game_number));
    out.push({
      id: sid,
      event: sr.event,
      vetoes: data.vetoes.map(([, , map]) => map),
      games: gs.map((g) => {
        const roster = rosterByGame.get(g.game_id) ?? [];
        const rounds = data.rounds.filter((r) => r.g === g.game_id);
        const casts = data.casts.filter((c) => c[0] === g.game_id);
        const setupCasts = data.setup.filter((c) => c[0] === g.game_id);
        const players = aggregateGame(g, rounds, casts, roster, meta.callouts[g.map.toLowerCase()] ?? [], { detail: true, setupCasts });
        return { game_id: g.game_id, game_number: Number(g.game_number), map: g.map, started_at: g.started_at, teams: { [g.team1_id]: g.team1_name, [g.team2_id]: g.team2_name }, players };
      }),
    });
  }
  return { series: out, names, repeated };
}

async function main() {
  const args = process.argv.slice(2);
  const jobs = [];
  let data = process.env.STL_DATA_DIR;
  let out = join(REPO_ROOT, "out", "reminders");
  let outcomeData = null;
  let outcomeTeam = null;
  let metaDir = process.env.VALORANT_API_DIR || null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data") data = args[++i];
    else if (args[i] === "--out") out = resolve(args[++i]);
    else if (args[i] === "--job") {
      const [team, file] = args[++i].split("=");
      if (!team || !file) throw new Error("--job needs <teamId>=<file name>");
      jobs.push({ team, file });
    } else if (args[i] === "--outcome-data") outcomeData = args[++i];
    else if (args[i] === "--outcome-team") outcomeTeam = args[++i];
    else if (args[i] === "--meta-dir") metaDir = args[++i];
    else throw new Error(`unknown argument ${args[i]}`);
  }
  if (!data) throw new Error("--data (or STL_DATA_DIR) is required");
  if (!jobs.length) throw new Error("at least one --job <teamId>=<file name> is required");
  const dir = folder(data);
  const asOfPath = join(dir, "asof.json");
  if (!existsSync(asOfPath)) throw new Error(`${dir} has no asof.json: candidates are built from pre-match information only`);
  const asOf = JSON.parse(readFileSync(asOfPath, "utf8"));
  const problem = asOfProblem(asOf);
  if (problem) throw new Error(`${asOfPath} cannot be used: ${problem}`);
  console.log(`Data: ${dir}\nOutput: ${out}\nAs-of: cutoff ${asOf.cutoff_utc} (series ${asOf.target_series_id})`);

  if (!metaDir) throw new Error("--meta-dir (or VALORANT_API_DIR) is required: a folder with maps.json and agents.json from valorant-api.com. This script makes no network calls.");
  const meta = await loadMeta(folder(metaDir));
  const { series, names, repeated } = await loadSeries(dir, null, meta);
  console.log(`${series.length} series, ${series.reduce((a, s) => a + s.games.length, 0)} games read, ${repeated} repeated game_id ${repeated === 1 ? "row" : "rows"} skipped`);
  await mkdir(out, { recursive: true });
  const files = new Map();
  for (const { team, file } of jobs) {
    const result = buildCandidates({ teamId: team, series, asOf, names, abilityName: meta.abilityName, toUV: meta.toUV });
    const json = JSON.stringify(result);
    await writeFile(join(out, file), json);
    files.set(team, result);
    console.log(`  ${file}: team ${team}, ${result.candidates.length} candidates, ${result.near_misses.length} near misses, ${Math.round(json.length / 1024)} KB`);
  }

  if (outcomeData) {
    const full = folder(outcomeData);
    const result = files.get(outcomeTeam);
    if (!result) throw new Error("--outcome-team must be one of the --job teams");
    const target = await loadSeries(full, new Set([asOf.target_series_id]), meta);
    const games = target.series.flatMap((s) => s.games);
    if (!games.length) throw new Error(`target series ${asOf.target_series_id} not found in ${full}`);
    await writeFile(join(out, "reminder_outcome.json"), JSON.stringify(buildOutcome(result, games)));
    console.log(`  reminder_outcome.json: ${games.length} games of series ${asOf.target_series_id} (OUTCOME, keep apart)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
