// Isolated deployment-only CLI to build match_record_summary.json from sanctioned local val-prep/views (read-only).
// Refuses any output inside the git repository. Writes public summaries + private manifest + private reconciliation separately.
//   node pipeline/summary/build_match_record_summary.mjs --views <viewsDir> --matches <matchesDir> --out <outDir> --private-out <privateDir>
import { validAnnouncement } from "../../web/src/prep/announced.ts";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";
import { readCsv } from "../c9_vct_matchup_summary.mjs";
import { extractSeriesEndFromEnvelopes } from "../match_cutoff.mjs";
import { isInside } from "../paths.mjs";
import { createManifestEntry } from "./publish_manifest.mjs";
import { computeRecordSummary } from "./record_summary.mjs";
import { createRoundCollector, gameSideRounds, ROUND_NEEDLES } from "./side_rounds.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const END_NEEDLES = ['"type":"team-won-series"', '"type":"team-!won-series"'];

const isTruthy = (v) => v === true || v === "True" || v === "true" || v === "1";

/** S4: Require explicit team-won-series end event; NEVER infer series ended from last game (series-ended-game) alone. */
export function extractVerifiedSeriesEndUtc(envelopes) {
  const { end_ms, source } = extractSeriesEndFromEnvelopes(envelopes, []);
  if (source !== "team-won-series" || end_ms == null) return null;
  return new Date(end_ms).toISOString();
}

/** One pass over a series feed: its verified end (as before) and its rounds per game (side_rounds.mjs). */
async function readSeriesFeed(feedPath) {
  const collector = createRoundCollector();
  if (!feedPath || !existsSync(feedPath)) return { endedAt: null, roundsByGame: collector.byGame() };
  const envelopes = [];
  const rl = createInterface({
    input: createReadStream(feedPath).pipe(createZstdDecompress()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line) continue;
    const isEnd = END_NEEDLES.some((n) => line.includes(n));
    const isRound = ROUND_NEEDLES.some((n) => line.includes(n));
    if (!isEnd && !isRound) continue;
    const env = JSON.parse(line);
    if (isEnd) envelopes.push(env);
    if (isRound) collector.add(env);
  }
  return { endedAt: extractVerifiedSeriesEndUtc(envelopes), roundsByGame: collector.byGame() };
}

/** Reads one view and its match_prep into the per-side series lists that computeRecordSummary takes. */
export async function readViewSides({ viewDir, matchPrepPath }) {
  const asof = JSON.parse(readFileSync(join(viewDir, "asof.json"), "utf8"));
  const prepText = readFileSync(matchPrepPath, "utf8");
  const prep = JSON.parse(prepText);
  if (!validAnnouncement(prep)) throw new Error("Invalid pool announcement");
  const targetSeriesId = String(asof.target_series_id);
  const cutoffUtc = String(asof.cutoff_utc);
  if (prep.as_of?.target_series_id && String(prep.as_of.target_series_id) !== targetSeriesId) {
    throw new Error(`target_series_id mismatch between view and match_prep`);
  }
  if (prep.as_of?.cutoff_utc !== cutoffUtc) {
    throw new Error(`cutoff_utc mismatch between view and match_prep`);
  }

  const usId = String(prep.teams.us.team_id);
  const themId = String(prep.teams.them.team_id);
  const poolMaps = (prep.maps ?? []).map((m) => String(m.map).toLowerCase());

  const seriesRows = readCsv(join(viewDir, "val", "series.csv"));
  const gameRows = readCsv(join(viewDir, "meta", "games.csv"));
  const rosterRows = existsSync(join(viewDir, "meta", "rosters.csv")) ? readCsv(join(viewDir, "meta", "rosters.csv")) : [];

  // Group active player IDs by (game_id, team_id)
  const rosterMap = new Map();
  for (const r of rosterRows) {
    if (r.title && r.title !== "val") continue;
    const status = String(r.participation_status ?? "active").trim().toLowerCase();
    if (status && status !== "active" && status !== "played") continue;
    const key = `${r.game_id}|${r.team_id}`;
    if (!rosterMap.has(key)) rosterMap.set(key, []);
    rosterMap.get(key).push({ id: String(r.player_id ?? "").trim(), agent: r.character_name });
  }

  // S2: Keep ALL val games (including session_valid=false / finished=false with valid: false) so reconciliation covers them
  // and invalid-only maps are marked unknown instead of verified zero.
  const gamesBySeries = new Map();
  for (const g of gameRows) {
    if (g.title && g.title !== "val") continue;
    const sid = String(g.series_id ?? "");
    if (!gamesBySeries.has(sid)) gamesBySeries.set(sid, []);
    gamesBySeries.get(sid).push(g);
  }

  const usSeries = [];
  const themSeries = [];

  for (const s of seriesRows) {
    const sid = String(s.series_id ?? "");
    const sGames = gamesBySeries.get(sid) ?? [];
    if (!sGames.length) continue;

    const touchesUs = sGames.some((g) => String(g.team1_id) === usId || String(g.team2_id) === usId);
    const touchesThem = sGames.some((g) => String(g.team1_id) === themId || String(g.team2_id) === themId);
    if (!touchesUs && !touchesThem) continue;

    const feedPath = s.file ? join(viewDir, s.file) : "";
    const { endedAt, roundsByGame } = await readSeriesFeed(feedPath);

    const toTeamGames = (tid) =>
      sGames
        .filter((g) => String(g.team1_id) === tid || String(g.team2_id) === tid)
        .map((g) => {
          const isT1 = String(g.team1_id) === tid;
          const ownScore = Number(isT1 ? g.team1_score : g.team2_score);
          const oppScore = Number(isT1 ? g.team2_score : g.team1_score);
          const won = String(g.winner_team_id) === tid;
          const valid = isTruthy(g.session_valid) && isTruthy(g.finished);
          const roster = rosterMap.get(`${g.game_id}|${tid}`) ?? null;
          return {
            game_id: String(g.game_id),
            game_number: Number(g.game_number),
            map: String(g.map ?? "").trim().toLowerCase(),
            started_at: String(g.started_at ?? ""),
            score: [ownScore, oppScore],
            won,
            valid,
            five: roster?.map((p) => p.id) ?? null,
            agents: roster?.map((p) => p.agent),
            ...(() => {
              const { rounds, problem } = gameSideRounds(roundsByGame.get(String(g.game_id)), tid, [ownScore, oppScore]);
              return { rounds, rounds_problem: problem };
            })(),
          };
        });

    if (touchesUs) usSeries.push({ series_id: sid, ended_at: endedAt, end_verified: endedAt !== null, games: toTeamGames(usId) });
    if (touchesThem) themSeries.push({ series_id: sid, ended_at: endedAt, end_verified: endedAt !== null, games: toTeamGames(themId) });
  }
  return { prepText, targetSeriesId, cutoffUtc, usId, themId, poolMaps, usSeries, themSeries };
}

export async function buildSummaryForView({ viewDir, matchPrepPath }) {
  const { prepText, targetSeriesId, cutoffUtc, usId, themId, poolMaps, usSeries, themSeries } = await readViewSides({ viewDir, matchPrepPath });
  const { summary, reconciliation } = computeRecordSummary({ usSeries, themSeries, cutoffUtc, targetSeriesId, poolMaps });
  // S6: fail closed if reconciliation does not hold
  if (!reconciliation.reconciled) {
    throw new Error(`Reconciliation failed for target series ${targetSeriesId}`);
  }
  const summaryText = JSON.stringify(summary);
  const manifestEntry = createManifestEntry({
    seriesId: targetSeriesId,
    summaryText,
    prepText,
    poolMaps,
    cutoffUtc,
    usTeamId: usId,
    themTeamId: themId,
  });
  return { summary, summaryText, manifestEntry, reconciliation };
}

async function runCli() {
  let viewsDir = null, matchesDir = null, outDir = null, privateDir = null;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--views") viewsDir = argv[++i];
    else if (argv[i] === "--matches") matchesDir = argv[++i];
    else if (argv[i] === "--out") outDir = argv[++i];
    else if (argv[i] === "--private-out") privateDir = argv[++i];
    else throw new Error(`Unknown arg: ${argv[i]}`);
  }
  if (!viewsDir || !matchesDir || !outDir || !privateDir) {
    throw new Error("Usage: --views <viewsDir> --matches <matchesDir> --out <outDir> --private-out <privateDir>");
  }
  const absOut = resolve(outDir);
  const absPriv = resolve(privateDir);
  if (isInside(absOut, REPO_ROOT) || isInside(absPriv, REPO_ROOT)) {
    throw new Error("Refusing to write derived summary or private outputs inside the repository.");
  }
  mkdirSync(absOut, { recursive: true });
  mkdirSync(absPriv, { recursive: true });

  const matchesList = JSON.parse(readFileSync(join(matchesDir, "matches.json"), "utf8"));
  const entries = Array.isArray(matchesList) ? matchesList : matchesList.matches;
  const manifest = { schema_version: 1, entries: {} };
  const reconciliations = {};
  const missingViews = [];

  for (const m of entries) {
    const sid = String(m.series ?? m.series_id);
    const viewDir = join(viewsDir, sid);
    const prepPath = join(matchesDir, sid, "match_prep.json");
    if (!existsSync(join(viewDir, "asof.json")) || !existsSync(prepPath)) {
      missingViews.push(sid);
      continue;
    }
    const { summaryText, manifestEntry, reconciliation } = await buildSummaryForView({ viewDir, matchPrepPath: prepPath });
    const dstDir = join(absOut, sid);
    mkdirSync(dstDir, { recursive: true });
    writeFileSync(join(dstDir, "match_record_summary.json"), summaryText, "utf8");
    manifest.entries[sid] = manifestEntry;
    reconciliations[sid] = reconciliation;
  }

  writeFileSync(join(absPriv, "private-manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  writeFileSync(join(absPriv, "private-reconciliation.json"), JSON.stringify({ reconciliations, missing_views: missingViews }, null, 2), "utf8");

  const builtCount = Object.keys(manifest.entries).length;
  const allReconciled = Object.values(reconciliations).every((r) => r.reconciled);
  console.log(JSON.stringify({ total_matches: entries.length, built_summaries: builtCount, missing_views: missingViews.length, all_reconciled: allReconciled }));
  if (!allReconciled) process.exit(1);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
