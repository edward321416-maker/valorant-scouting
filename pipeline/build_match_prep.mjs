// CLI to build match_prep.json from a match_cutoff.mjs as-of view (STL_DATA_DIR).
// Refuses to run without asof.json and refuses to write into web/public/data.
// Optionally reads the real match outcome from --full-data <dir> and writes a
// separate match_outcome.json — the rule code (match_prep.mjs) NEVER receives it.
//
//   node pipeline/build_match_prep.mjs --us 79 --out <dir> [--them 97] [--stage "Stage 2"] [--full-data <dir>]
//   --stage or --full-data is required; --them is required without --full-data.

import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";
import { createSeriesFeedExtractor, dataDir, readCsv } from "./c9_vct_matchup_summary.mjs";
import { stageOfEvent } from "./backtest_map_signals.mjs";
import { buildMatchPrep } from "./match_prep.mjs";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const FORBIDDEN_WEB_DATA = resolve(REPO_ROOT, "web", "public", "data");
const LF = String.fromCharCode(10);

const VETO_NEEDLES = [
  '"type":"tournament-started-series"',
  '"type":"series-started-game"',
  '"type":"team-banned-map"',
  '"type":"team-!banned-map"',
  '"type":"team-picked-map"',
  '"type":"team-!picked-map"',
  '"type":"series-picked-map"',
  '"type":"series-!picked-map"',
];

function isTruthyFlag(val) {
  return val === true || val === "True" || val === "true" || val === "1";
}

function normalizePathForCompare(p) {
  const r = resolve(p);
  return process.platform === "win32" ? r.toLowerCase() : r;
}

function isSameOrSubpath(child, parent) {
  const rel = relative(normalizePathForCompare(parent), normalizePathForCompare(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function readSeriesVetoFast(feedPath) {
  if (!feedPath || !existsSync(feedPath)) {
    return { format: "unknown", has_explicit_veto: false, actions: [] };
  }
  const extractor = createSeriesFeedExtractor();
  const stream = createReadStream(feedPath);
  const decomp = createZstdDecompress();
  stream.pipe(decomp);
  const rl = createInterface({ input: decomp, crlfDelay: Infinity });

  let gameStarted = false;
  try {
    for await (const line of rl) {
      if (!line) continue;
      if (!VETO_NEEDLES.some((n) => line.includes(n))) continue;
      const env = JSON.parse(line);
      extractor.processEnvelope(env);
      for (const e of env.events ?? []) {
        if (e.type === "series-started-game") gameStarted = true;
      }
      if (gameStarted) {
        rl.close();
        stream.destroy();
        decomp.destroy();
        break;
      }
    }
  } catch (err) {
    if (!gameStarted) throw err;
  }
  return extractor.finalize().veto;
}

// Separate, isolated outcome extractor — its return value is NEVER passed into buildMatchPrep.
export async function buildMatchOutcome({ fullDataDir, targetSeriesId }) {
  const absFull = resolve(fullDataDir);
  const series = readCsv(join(absFull, "val", "series.csv"));
  const games = readCsv(join(absFull, "meta", "games.csv"));
  const sRow = series.find((s) => String(s.series_id) === String(targetSeriesId));
  if (!sRow) {
    throw new Error(`Target series "${targetSeriesId}" not found in full data dir: ${absFull}`);
  }

  const validGames = games
    .filter(
      (g) =>
        String(g.series_id) === String(targetSeriesId) &&
        (g.title == null || g.title === "val") &&
        isTruthyFlag(g.session_valid) &&
        isTruthyFlag(g.finished),
    )
    .sort((a, b) => Number(a.game_number ?? 0) - Number(b.game_number ?? 0));

  const feedPath = sRow.file ? join(absFull, sRow.file) : "";
  const veto = await readSeriesVetoFast(feedPath);

  const seriesScore = {};
  for (const g of validGames) {
    seriesScore[g.team1_id] = seriesScore[g.team1_id] ?? 0;
    seriesScore[g.team2_id] = seriesScore[g.team2_id] ?? 0;
    if (g.winner_team_id) seriesScore[g.winner_team_id] = (seriesScore[g.winner_team_id] ?? 0) + 1;
  }

  return {
    schema: 1,
    target_series_id: String(targetSeriesId),
    event: sRow.event,
    stage: stageOfEvent(sRow.event),
    scheduled_start: sRow.scheduled_start,
    series_score: seriesScore,
    veto,
    maps: validGames.map((g) => ({
      game_id: String(g.game_id),
      game_number: Number(g.game_number ?? 0),
      map: String(g.map).trim().toLowerCase(),
      started_at: g.started_at,
      team1_id: String(g.team1_id),
      team1_score: Number(g.team1_score),
      team2_id: String(g.team2_id),
      team2_score: Number(g.team2_score),
      winner_team_id: String(g.winner_team_id),
    })),
  };
}

// Reads ONLY pre-match fixture metadata (opponent ID and stage) from full data when not passed via CLI flags.
function resolvePreMatchFixtureMeta(fullDataDir, targetSeriesId, usTeamId) {
  const absFull = resolve(fullDataDir);
  const series = readCsv(join(absFull, "val", "series.csv"));
  const sRow = series.find((s) => String(s.series_id) === String(targetSeriesId));
  if (!sRow) throw new Error(`Target series "${targetSeriesId}" not found in ${absFull}`);
  const stage = stageOfEvent(sRow.event);

  const games = readCsv(join(absFull, "meta", "games.csv"));
  const gRow = games.find(
    (g) => String(g.series_id) === String(targetSeriesId) && (g.title == null || g.title === "val"),
  );
  let opponentId = null;
  if (gRow) {
    if (String(gRow.team1_id) === String(usTeamId)) opponentId = String(gRow.team2_id);
    else if (String(gRow.team2_id) === String(usTeamId)) opponentId = String(gRow.team1_id);
  }
  return { opponentId, stage };
}

function parseCliArgs(argv) {
  let usTeamId = null;
  let themTeamId = null;
  let targetStage = null;
  let outDir = null;
  let fullDataDir = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--us" && argv[i + 1]) usTeamId = argv[++i];
    else if (a === "--them" && argv[i + 1]) themTeamId = argv[++i];
    else if (a === "--stage" && i + 1 < argv.length) targetStage = argv[++i];
    else if (a === "--out" && argv[i + 1]) outDir = argv[++i];
    else if ((a === "--full-data" || a === "--outcome-dir") && argv[i + 1]) fullDataDir = argv[++i];
    else throw new Error(`Unknown or incomplete argument: ${a}`);
  }
  return { usTeamId, themTeamId, targetStage, outDir, fullDataDir };
}

async function runCli() {
  const { usTeamId, themTeamId: cliThem, targetStage: cliStage, outDir, fullDataDir } = parseCliArgs(
    process.argv.slice(2),
  );
  if (!usTeamId) throw new Error("--us <team_id> is required.");
  if (!outDir) throw new Error("--out <dir> is required.");

  const absOut = resolve(outDir);
  if (isSameOrSubpath(absOut, FORBIDDEN_WEB_DATA)) {
    throw new Error(`Refusing to write inside web/public/data: ${absOut}`);
  }

  const viewDir = dataDir();
  const asOfPath = join(viewDir, "asof.json");
  if (!existsSync(asOfPath)) {
    throw new Error(`Refusing to run: asof.json is required at root of STL_DATA_DIR (${asOfPath}).`);
  }
  const asOf = JSON.parse(readFileSync(asOfPath, "utf8"));
  if (asOf?.schema !== 1 || !asOf?.target_series_id || !asOf?.cutoff_utc) {
    throw new Error(`Invalid asof.json at ${asOfPath}.`);
  }

  let themTeamId = cliThem;
  let targetStage = cliStage;
  const stageMessage = 'The stage of the target match is not known; --stage "<Kickoff|Stage 1|Stage 2>" or --full-data <dir> is needed.';
  const validStage = (stage) => ["Kickoff", "Stage 1", "Stage 2"].includes(stage);
  if (targetStage != null && !validStage(targetStage)) throw new Error(stageMessage);
  if (fullDataDir) {
    const meta = resolvePreMatchFixtureMeta(fullDataDir, asOf.target_series_id, usTeamId);
    if (targetStage != null && targetStage !== meta.stage) {
      throw new Error(`The --stage value "${targetStage}" differs from the full-data stage "${meta.stage}".`);
    }
    if (!themTeamId) themTeamId = meta.opponentId;
    if (targetStage == null) targetStage = meta.stage;
  }
  if (!validStage(targetStage)) throw new Error(stageMessage);
  if (!themTeamId) {
    throw new Error("--them <team_id> is required when --full-data is not provided.");
  }

  const series = readCsv(join(viewDir, "val", "series.csv"));
  const games = readCsv(join(viewDir, "meta", "games.csv"));
  const rostersPath = join(viewDir, "meta", "rosters.csv");
  const rosters = existsSync(rostersPath) ? readCsv(rostersPath) : [];
  const teamsPath = join(viewDir, "meta", "teams.csv");
  const teams = existsSync(teamsPath) ? readCsv(teamsPath) : [];

  // Extract vetoes only for same-stage series inside the filtered as-of view (stopping at game 1 start).
  const sameStageSeries = series.filter((s) => stageOfEvent(s.event) === targetStage);
  const vetoBySeries = {};
  const CONCURRENCY = 6;
  let idx = 0;
  async function worker() {
    while (idx < sameStageSeries.length) {
      const s = sameStageSeries[idx++];
      const feedPath = s.file ? join(viewDir, s.file) : "";
      vetoBySeries[s.series_id] = await readSeriesVetoFast(feedPath);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, sameStageSeries.length) }, () => worker()));

  // Pure rule call — NEVER receives outcome data.
  const prep = buildMatchPrep({
    asOf,
    usTeamId,
    themTeamId,
    targetStage,
    games,
    series,
    rosters,
    teams,
    vetoBySeries,
  });

  mkdirSync(absOut, { recursive: true });
  const prepPath = join(absOut, "match_prep.json");
  writeFileSync(prepPath, `${JSON.stringify(prep, null, 2)}${LF}`, "utf8");

  let outcomePath = null;
  if (fullDataDir) {
    const outcome = await buildMatchOutcome({ fullDataDir, targetSeriesId: asOf.target_series_id });
    outcomePath = join(absOut, "match_outcome.json");
    writeFileSync(outcomePath, `${JSON.stringify(outcome, null, 2)}${LF}`, "utf8");
  }

  console.log(
    JSON.stringify(
      {
        target_series_id: asOf.target_series_id,
        us: prep.teams.us.team_id,
        them: prep.teams.them.team_id,
        stage: targetStage,
        pool_status: prep.pool.status,
        pool_size: prep.pool.maps.length,
        classes: Object.fromEntries(prep.maps.map((m) => [m.map, m.class])),
        orders_reason: prep.orders.reason?.code ?? null,
        pick_order: prep.orders.pick_order.map((x) => x.map),
        pick_order_reason: prep.orders.pick_order_reason?.code ?? null,
        fallback_pick: prep.orders.fallback_pick?.map ?? null,
        fallback_pick_reason: prep.orders.fallback_pick_reason?.code ?? null,
        ban_order: prep.orders.ban_order.map((x) => x.map),
        practice_order: prep.orders.practice_order.map((x) => x.map),
        likely_banned: prep.orders.likely_banned.map((x) => `${x.map}(us ${x.us_banned}/${x.us_vetoes_seen}, them ${x.them_banned}/${x.them_vetoes_seen})`),
        our_usual_bans: prep.orders.our_usual_bans.map((x) => `${x.map}(us ${x.us_banned}/${x.us_vetoes_seen})`),
        match_prep_path: prepPath,
        match_outcome_path: outcomePath,
      },
      null,
      2,
    ),
  );
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
