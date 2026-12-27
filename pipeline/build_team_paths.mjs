// Builds paths/<team id>.json for every team (except own teams Cloud9 / Cloud9 GC) over all matches in the data.
//
//   node pipeline/build_team_paths.mjs --data <full data folder> --meta-dir <folder with maps.json, agents.json> \
//     --out <matches folder> [--team <id>[,<id>]] [--index <index.json>] [--cache <folder>] [--jobs 6]
//
// Reads the history once, plans every team, reads each needed feed once in worker threads, and writes all team files
// only after everything is computed. Refuses --out inside the repository or the data folder. Needs Node 24. No network.
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "./paths.mjs";
import { runFeedJobs } from "./path/feeds.mjs";
import { OWN_TEAMS, finishTeamPath, planTeamPath } from "./path/team_path.mjs";
import { knownGames } from "./reminders/candidates.mjs";
import { CACHE_VERSION, cachedSeries, firstOfEachGame, readCsv } from "./reminders/io.mjs";
import { loadSeries } from "./reminders/load.mjs";
import { loadMeta } from "./reminders/meta.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_INDEX = join(REPO_ROOT, "web", "public", "data", "index.json");
const DEFAULT_CACHE = join(REPO_ROOT, "pipeline", "cache", "reminders");

function resolvePath(raw) {
  return isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
}

function requireDir(raw, label) {
  const p = resolvePath(raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`${label} folder not found: ${p}`);
  return p;
}

function hasValidCache(cacheDir, sid) {
  const p = join(cacheDir, `${sid}.json`);
  if (!existsSync(p)) return false;
  try {
    const c = JSON.parse(readFileSync(p, "utf8"));
    return c?.v === CACHE_VERSION;
  } catch {
    return false;
  }
}

const sec = (ms) => `${(ms / 1000).toFixed(1)}s`;

async function main() {
  const tStart = Date.now();
  const args = process.argv.slice(2);
  let data = process.env.STL_DATA_DIR || null;
  let metaDir = process.env.VALORANT_API_DIR || null;
  let out = null;
  let indexPath = DEFAULT_INDEX;
  let cacheDir = DEFAULT_CACHE;
  let jobs = 6;
  const teamFilter = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data") data = args[++i];
    else if (args[i] === "--meta-dir") metaDir = args[++i];
    else if (args[i] === "--out") out = resolve(args[++i]);
    else if (args[i] === "--index") indexPath = resolvePath(args[++i]);
    else if (args[i] === "--cache") cacheDir = resolvePath(args[++i]);
    else if (args[i] === "--jobs") jobs = Number(args[++i]);
    else if (args[i] === "--team") {
      const raw = args[++i];
      if (!raw) throw new Error("--team requires at least one team id");
      for (const id of raw.split(",").map((s) => s.trim()).filter(Boolean)) teamFilter.push(id);
    } else {
      throw new Error(`Unknown argument: ${args[i]}`);
    }
  }

  if (!data || !metaDir || !out) {
    throw new Error("--data, --meta-dir and --out are required.");
  }
  if (!Number.isInteger(jobs) || jobs < 1) {
    throw new Error(`--jobs must be a positive integer, got ${jobs}.`);
  }

  const dir = requireDir(data, "Data");
  const metaFolder = requireDir(metaDir, "Meta");
  if (isInside(out, REPO_ROOT)) {
    throw new Error(`Refusing to write inside the repository: ${out}.`);
  }
  if (isInside(out, dir)) {
    throw new Error(`Refusing to write inside the data folder: ${out}.`);
  }
  if (!existsSync(indexPath)) {
    throw new Error(`Index file not found: ${indexPath}.`);
  }

  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const indexTeams = Array.isArray(index.teams) ? index.teams : [];
  if (!indexTeams.length || !indexTeams.every((t) => Array.isArray(t.current_maps))) {
    throw new Error(`Index file ${indexPath} has no current_maps (rebuild index.json to schema 4 first).`);
  }

  const byTeamId = new Map(indexTeams.map((t) => [String(t.team_id), t]));
  let targets;
  if (teamFilter.length) {
    const unique = [...new Set(teamFilter)];
    for (const id of unique) {
      if (OWN_TEAMS.has(id)) {
        throw new Error(`Refusing to build team path for own team ${id}.`);
      }
      if (!byTeamId.has(id)) {
        throw new Error(`Team ${id} is not in ${indexPath}.`);
      }
    }
    targets = unique.map((id) => byTeamId.get(id));
  } else {
    targets = indexTeams.filter((t) => !OWN_TEAMS.has(String(t.team_id)));
  }

  // 1. Fill missing per-series cache files in worker threads.
  const tCache0 = Date.now();
  const seriesRows = readCsv(join(dir, "val", "series.csv"));
  const seriesById = new Map(seriesRows.map((s) => [s.series_id, s]));
  const allGames = readCsv(join(dir, "meta", "games.csv"));
  const allRosters = readCsv(join(dir, "meta", "rosters.csv"));
  const { games: validGamesList } = firstOfEachGame(
    allGames.filter((g) => g.title === "val" && g.session_valid === "True" && seriesById.has(g.series_id)),
  );
  const activeSeriesIds = [...new Set(validGamesList.map((g) => g.series_id))];
  const cacheJobs = activeSeriesIds
    .filter((sid) => !hasValidCache(cacheDir, sid))
    .map((sid) => ({ kind: "cache", seriesId: sid, cacheDir, dir, sr: seriesById.get(sid) }));
  if (cacheJobs.length) {
    await mkdir(cacheDir, { recursive: true });
    await runFeedJobs(cacheJobs, jobs);
  }
  const cacheMs = Date.now() - tCache0;

  // 2. Load history once and plan every target team.
  const tPlan0 = Date.now();
  const meta = await loadMeta(metaFolder);
  const { series, names } = await loadSeries(dir, null, meta, cacheDir);
  const known = knownGames(series, null);

  const plans = targets.map((team) =>
    planTeamPath({
      team,
      known,
      games: allGames,
      rosters: allRosters,
      names,
      abilityName: meta.abilityName,
      toUV: meta.toUV,
    }),
  );

  // Collect wanted rounds and players per series across all chosen habits.
  const wantedRounds = new Map(); // sid -> Set("gameId:round")
  const wantedPlayers = new Map(); // sid -> Set(playerId)
  for (const plan of plans) {
    for (const h of plan.chosen) {
      const pid = String(h.player.id);
      for (const e of h.evidence) {
        if (!wantedRounds.has(e.series_id)) wantedRounds.set(e.series_id, new Set());
        if (!wantedPlayers.has(e.series_id)) wantedPlayers.set(e.series_id, new Set());
        wantedPlayers.get(e.series_id).add(pid);
        for (const n of e.rounds) wantedRounds.get(e.series_id).add(`${e.game_id}:${n}`);
      }
    }
  }
  const planMs = Date.now() - tPlan0;

  // 3. Read round starts for each needed series once, in worker threads.
  const tStarts0 = Date.now();
  const roundsBySeries = {};
  const startJobs = [];
  for (const [sid, keys] of wantedRounds) {
    const feedPath = join(dir, seriesById.get(sid).file);
    // The cache may still know a series whose feed is gone: without the feed its habits would lose their rounds in silence.
    if (!existsSync(feedPath)) throw new Error(`series ${sid}: feed not found: ${feedPath}`);
    startJobs.push({ kind: "starts", seriesId: sid, feedPath, wanted: [...keys] });
  }
  await runFeedJobs(startJobs, jobs, (m) => {
    roundsBySeries[m.seriesId] = m.rounds;
  });
  const startsMs = Date.now() - tStarts0;

  // 4. Read cachedSeries of needed series only for scenes, filtering casts to players with a chosen habit in that series.
  const tFinish0 = Date.now();
  const sceneSeries = {};
  const gamesBySeries = new Map();
  for (const g of validGamesList) {
    if (!wantedPlayers.has(g.series_id)) continue;
    if (!gamesBySeries.has(g.series_id)) gamesBySeries.set(g.series_id, []);
    gamesBySeries.get(g.series_id).push({ game_id: g.game_id, game_number: Number(g.game_number), map: g.map });
  }
  for (const [sid, playerSet] of wantedPlayers) {
    const s = await cachedSeries(cacheDir, dir, seriesById.get(sid));
    sceneSeries[sid] = {
      games: gamesBySeries.get(sid) ?? [],
      rounds: s.rounds.map((r) => ({ g: r.g, n: r.n, fe: r.fe })),
      casts: s.casts.filter((c) => playerSet.has(String(c[2]))),
    };
  }

  // Finish every team in memory before writing anything.
  const outputs = [];
  let teamsWithHabit = 0;
  let totalHabits = 0;
  let totalNoPlaced = 0;
  let totalScenes = 0;
  let totalLeftOut = 0;
  let totalBytes = 0;
  let maxBytes = 0;

  for (const plan of plans) {
    const { file, stats } = finishTeamPath(plan, {
      series: sceneSeries,
      rounds: roundsBySeries,
      callouts: meta.callouts,
      areaAt: meta.areaAt,
      toUV: meta.toUV,
    });
    const json = JSON.stringify(file);
    const bytes = Buffer.byteLength(json, "utf8");
    outputs.push({ teamId: plan.team_id, json });
    if (stats.habits > 0) teamsWithHabit++;
    totalHabits += stats.habits;
    totalNoPlaced += stats.noPlaced;
    totalScenes += stats.scenes;
    totalLeftOut += plan.left_out;
    totalBytes += bytes;
    if (bytes > maxBytes) maxBytes = bytes;
  }
  const finishMs = Date.now() - tFinish0;

  // 5. Write outputs and clean stale <digits>.json files on a full run.
  const tWrite0 = Date.now();
  const pathsDir = join(out, "paths");
  await mkdir(pathsDir, { recursive: true });
  const writtenIds = new Set();
  for (const { teamId, json } of outputs) {
    await writeFile(join(pathsDir, `${teamId}.json`), json);
    writtenIds.add(teamId);
  }
  if (!teamFilter.length) {
    for (const entry of await readdir(pathsDir)) {
      const m = /^(\d+)\.json$/.exec(entry);
      if (m && !writtenIds.has(m[1])) {
        await rm(join(pathsDir, entry), { force: true });
      }
    }
  }
  const writeMs = Date.now() - tWrite0;
  const totalMs = Date.now() - tStart;

  console.log(
    `paths: ${outputs.length} teams written (${teamsWithHabit} with a habit), ${totalHabits} habits (${totalNoPlaced} without a placed round), ` +
      `${totalScenes} scenes, ${totalLeftOut} games left out, ${Math.round(totalBytes / 1024)} KB total (${Math.round(maxBytes / 1024)} KB max), ` +
      `time ${sec(totalMs)} (cache ${sec(cacheMs)}, plan ${sec(planMs)}, starts ${sec(startsMs)}, finish ${sec(finishMs)}, write ${sec(writeMs)})`,
  );
}

main().catch((err) => {
  console.error(err?.message ?? String(err));
  process.exit(1);
});
