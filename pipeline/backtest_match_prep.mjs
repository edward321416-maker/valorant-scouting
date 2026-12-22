// Walk-forward backtest of the app's own map rule (pipeline/match_prep.mjs) across one league and season.
//
// For every valid series, each of its two teams is "us" once. The rule sees only series that ended before the
// cutoff of that series (the same as-of rule as match_cutoff.mjs), and this file calls buildMatchPrep itself, so
// it measures the code the app uses. Local GRID data (STL_DATA_DIR), Node 24+ built-ins only.
// Output: counts and rates only, as JSON on stdout (or --out <file>, never inside web/public/data).
//
//   node pipeline/backtest_match_prep.mjs [--out D:/Temp/backtest_match_prep.json]

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TWENTY_FOUR_HOURS_MS,
  isPriorEndedBefore,
  readSeriesVetoAndOptionalEnd,
  stageOfEvent,
  wilsonInterval95,
} from "./backtest_map_signals.mjs";
import { allBansRecorded, classifySeriesVeto, dataDir, leagueOf, readCsv, seasonOf } from "./c9_vct_matchup_summary.mjs";
import { computeCutoff, parseUtcTimestampMs } from "./match_cutoff.mjs";
import { DEFAULT_MATCH_PREP_CONFIG, buildMatchPrep } from "./match_prep.mjs";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const FORBIDDEN_WEB_DATA = resolve(REPO_ROOT, "web", "public", "data");
const CONCURRENCY = 6;

export const CLASSES = ["pick", "practice", "hold", "ban"];
/** The groups the page shows (web/src/prep/groups.ts), with "no recommendation" for an unknown pool. */
export const GROUPS = ["pick", "practice", "ban", "our_usual_bans", "hold", "no_recommendation"];
export const BAN_HABITS = ["often", "seldom", "never"];

const isTruthyFlag = (v) => v === true || v === "True" || v === "true" || v === "1";
const cmpAsc = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Valid series of one league and season, with what the walk-forward needs. Pure. */
export function buildSeriesRecords({ games = [], series = [], vetoBySeries = {}, seriesEndMs = {}, league = "VCT Americas", season = "2025" }) {
  const seriesById = new Map(series.map((s) => [String(s.series_id), s]));
  const bySeries = new Map();
  for (const raw of games) {
    if (raw.title != null && raw.title !== "val") continue;
    if (!isTruthyFlag(raw.session_valid) || !isTruthyFlag(raw.finished)) continue;
    const sid = String(raw.series_id ?? "");
    const s = seriesById.get(sid);
    if (!s) continue;
    if (leagueOf(s.event) !== league || seasonOf(s.event, raw.started_at, s.scheduled_start) !== season) continue;
    const t1 = String(raw.team1_id ?? "");
    const t2 = String(raw.team2_id ?? "");
    const w = String(raw.winner_team_id ?? "");
    const map = String(raw.map ?? "").trim().toLowerCase();
    const startMs = parseUtcTimestampMs(raw.started_at);
    if (!t1 || !t2 || t1 === t2 || !map || (w !== t1 && w !== t2) || startMs == null) continue;
    if (!Number.isFinite(Number(raw.team1_score)) || !Number.isFinite(Number(raw.team2_score))) continue;
    if (!bySeries.has(sid)) bySeries.set(sid, { raw: [], games: [], ids: new Set() });
    const b = bySeries.get(sid);
    const gid = String(raw.game_id);
    if (b.ids.has(gid)) continue; // a repeated game row counts once
    b.ids.add(gid);
    b.raw.push(raw);
    b.games.push({ game_id: gid, map, started_at: raw.started_at, started_ms: startMs, team1_id: t1, team2_id: t2, winner_team_id: w });
  }
  const records = [];
  for (const [sid, b] of bySeries) {
    const row = seriesById.get(sid);
    b.games.sort((a, c) => a.started_ms - c.started_ms || cmpAsc(a.game_id, c.game_id));
    const teamIds = [...new Set(b.games.flatMap((g) => [g.team1_id, g.team2_id]))].sort(cmpAsc);
    if (teamIds.length !== 2) continue;
    const cutoff = computeCutoff(row, b.raw);
    const rawVeto = vetoBySeries instanceof Map ? vetoBySeries.get(sid) : vetoBySeries?.[sid];
    const classified = classifySeriesVeto({ rawVeto, seriesTeamIds: new Set(teamIds), playedMaps: new Set(b.games.map((g) => g.map)) });
    const endMs = seriesEndMs instanceof Map ? seriesEndMs.get(sid) : seriesEndMs?.[sid];
    records.push({
      series_id: sid,
      row,
      stage: stageOfEvent(row.event),
      cutoff_ms: cutoff.cutoff_ms,
      cutoff_utc: cutoff.cutoff_utc,
      last_game_ms: Math.max(...b.games.map((g) => g.started_ms)),
      end_ms: Number.isFinite(endMs) ? endMs : null,
      raw_games: b.raw,
      games: b.games,
      team_ids: teamIds,
      classified,
    });
  }
  records.sort((a, c) => a.cutoff_ms - c.cutoff_ms || cmpAsc(a.series_id, c.series_id));
  return records;
}

/**
 * The group the page puts a map in (web/src/prep/groups.ts groupOfMap; web/tests/groups.test.ts checks they agree):
 * the first of pick, practice and ban orders that names it; else "our_usual_bans" when its class is not hold and
 * we often ban it; else "hold" (Not enough data).
 */
export function groupOf(prep, map) {
  if (prep.pool.status !== "known") return "no_recommendation";
  const o = prep.orders;
  if (o.pick_order.some((x) => x.map === map)) return "pick";
  if (o.practice_order.some((x) => x.map === map)) return "practice";
  if (o.ban_order.some((x) => x.map === map)) return "ban";
  const m = prep.maps.find((x) => x.map === map);
  if (m && m.class !== "hold" && m.tags.includes("us_often_bans")) return "our_usual_bans";
  return "hold";
}

const counter = () => ({ hits: 0, n: 0 });
const summarize = ({ hits, n }) => {
  const ci = wilsonInterval95(hits, n);
  return { hits, n, rate: n > 0 ? hits / n : null, ci95_low: ci.low, ci95_high: ci.high };
};
const table = (keys) => Object.fromEntries(keys.map((k) => [k, counter()]));
const summarizeTable = (t) => Object.fromEntries(Object.entries(t).map(([k, c]) => [k, summarize(c)]));

function emptyBucket() {
  return {
    own_pick_by_class: table([...CLASSES, "not_evaluated"]),
    own_pick_by_group: table(GROUPS),
    ban_habit: table(BAN_HABITS),
    open: {
      team_matches: 0,
      no_recommendation: 0,
      class_totals: Object.fromEntries(CLASSES.map((c) => [c, 0])),
      group_totals: Object.fromEntries(GROUPS.filter((g) => g !== "no_recommendation").map((g) => [g, 0])),
      with_pool: 0,
    },
    picks_not_played: 0,
    pool_maps_outside_target_veto: 0,
  };
}

/**
 * The backtest itself. Pure: everything it reads is passed in. `prepFor` is injectable for tests only; by default
 * it is buildMatchPrep with the app's own config.
 */
export function computeMatchPrepBacktest({ games = [], series = [], vetoBySeries = {}, seriesEndMs = {}, options = {} }) {
  const league = String(options.league ?? "VCT Americas");
  const season = String(options.season ?? "2025");
  const config = DEFAULT_MATCH_PREP_CONFIG;
  const records = buildSeriesRecords({ games, series, vetoBySeries, seriesEndMs, league, season });
  const all = emptyBucket();
  const byStage = {};
  const bucketsFor = (stage) => [all, (byStage[stage] ??= emptyBucket())];
  let teamMatches = 0;
  let unknownEndPairsExcluded = 0;

  for (const target of records) {
    const prior = records.filter((p) => {
      if (p.series_id !== target.series_id && p.last_game_ms < target.cutoff_ms && p.end_ms == null &&
        target.cutoff_ms - p.last_game_ms <= TWENTY_FOUR_HOURS_MS) unknownEndPairsExcluded++;
      return isPriorEndedBefore(p, target);
    });
    const priorGames = prior.flatMap((p) => p.raw_games);
    const priorSeries = prior.map((p) => p.row);
    const priorVetoes = Object.fromEntries(prior.map((p) => [p.series_id, vetoBySeries instanceof Map ? vetoBySeries.get(p.series_id) : vetoBySeries?.[p.series_id]]));
    const actions = target.classified.actions;
    const seven = actions.length === 7;
    const bansKnown = allBansRecorded(target.classified);
    const gameByMap = new Map(target.games.map((g) => [g.map, g]));
    const buckets = bucketsFor(target.stage);

    for (const us of target.team_ids) {
      const them = target.team_ids.find((t) => t !== us);
      const prep = buildMatchPrep({
        asOf: { schema: 1, target_series_id: target.series_id, cutoff_utc: target.cutoff_utc },
        usTeamId: us,
        themTeamId: them,
        targetStage: target.stage,
        games: priorGames,
        series: priorSeries,
        vetoBySeries: priorVetoes,
        config,
      });
      teamMatches++;
      const classOf = new Map(prep.maps.map((m) => [m.map, m]));

      // 4. How much the rule leaves open.
      for (const b of buckets) {
        b.open.team_matches++;
        if (prep.pool.status !== "known") {
          b.open.no_recommendation++;
          continue;
        }
        b.open.with_pool++;
        for (const m of prep.maps) b.open.class_totals[m.class]++;
        for (const m of prep.pool.maps) b.open.group_totals[groupOf(prep, m)]++;
      }

      // 1 and 2. Own picks that were then played, in series with seven recorded veto actions.
      if (seven) {
        for (const a of actions) {
          if (a.action !== "pick" || a.team_id !== us) continue;
          const g = gameByMap.get(a.map);
          if (!g) {
            for (const b of buckets) b.picks_not_played++;
            continue;
          }
          const won = g.winner_team_id === us;
          const cls = classOf.get(a.map)?.class ?? "not_evaluated";
          const grp = groupOf(prep, a.map);
          for (const b of buckets) {
            b.own_pick_by_class[cls].n++;
            if (won) b.own_pick_by_class[cls].hits++;
            b.own_pick_by_group[grp].n++;
            if (won) b.own_pick_by_group[grp].hits++;
          }
        }
      }

      // 3. Ban habit of the opponent ("them"), only when this match's bans are all recorded and the pool is known.
      if (bansKnown && prep.pool.status === "known") {
        const inVeto = new Set(actions.map((a) => a.map));
        for (const map of prep.pool.maps) {
          const v = classOf.get(map)?.veto_this_stage.them;
          if (!v || v.vetoes_seen < config.them_often_bans_min_vetoes) continue;
          const habit = v.ban_habit === "often" ? "often" : v.banned > 0 ? "seldom" : "never";
          const banned = actions.some((a) => a.action === "ban" && a.team_id === them && a.map === map);
          for (const b of buckets) {
            b.ban_habit[habit].n++;
            if (banned) b.ban_habit[habit].hits++;
            if (target.classified.status === "complete" && !inVeto.has(map)) b.pool_maps_outside_target_veto++;
          }
        }
      }
    }
  }

  const finish = (b) => ({
    own_pick_by_class: summarizeTable(b.own_pick_by_class),
    own_pick_by_group: summarizeTable(b.own_pick_by_group),
    ban_habit: summarizeTable(b.ban_habit),
    open: {
      team_matches: b.open.team_matches,
      no_recommendation: b.open.no_recommendation,
      with_pool: b.open.with_pool,
      mean_maps_per_class: Object.fromEntries(CLASSES.map((c) => [c, b.open.with_pool ? b.open.class_totals[c] / b.open.with_pool : null])),
      mean_maps_per_group: Object.fromEntries(Object.entries(b.open.group_totals).map(([g, t]) => [g, b.open.with_pool ? t / b.open.with_pool : null])),
    },
    picks_not_played: b.picks_not_played,
    pool_maps_outside_target_veto: b.pool_maps_outside_target_veto,
  });

  return {
    scope: {
      league,
      season,
      n_series: records.length,
      n_team_matches: teamMatches,
      n_series_with_seven_veto_actions: records.filter((r) => r.classified.actions.length === 7).length,
      n_series_with_all_bans_recorded: records.filter((r) => allBansRecorded(r.classified)).length,
      unknown_end_pairs_excluded: unknownEndPairsExcluded,
      config,
    },
    season: finish(all),
    by_stage: Object.fromEntries(Object.entries(byStage).sort(([a], [b]) => cmpAsc(a, b)).map(([k, b]) => [k, finish(b)])),
  };
}

function isInside(child, parent) {
  const norm = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  const rel = relative(norm(parent), norm(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function runCli() {
  const t0 = Date.now();
  const args = process.argv.slice(2);
  const outIdx = args.indexOf("--out");
  const out = outIdx >= 0 ? args[outIdx + 1] : null;
  if (outIdx >= 0 && !out) throw new Error("--out needs a file path");
  if (out && isInside(out, FORBIDDEN_WEB_DATA)) throw new Error(`Refusing to write inside web/public/data: ${resolve(out)}`);

  const dir = dataDir();
  const series = readCsv(join(dir, "val", "series.csv"));
  const games = readCsv(join(dir, "meta", "games.csv"));
  const pre = buildSeriesRecords({ games, series });

  // Exact end times are needed only for series that end within 24 h before another series' cutoff.
  const needEnd = new Set();
  for (const t of pre) for (const p of pre) {
    if (p.series_id !== t.series_id && p.last_game_ms < t.cutoff_ms && t.cutoff_ms - p.last_game_ms <= TWENTY_FOUR_HOURS_MS) needEnd.add(p.series_id);
  }
  const vetoBySeries = {};
  const seriesEndMs = {};
  let next = 0;
  async function worker() {
    while (next < pre.length) {
      const r = pre[next++];
      const feedPath = r.row?.file ? join(dir, r.row.file) : "";
      const res = await readSeriesVetoAndOptionalEnd(feedPath, { needEnd: needEnd.has(r.series_id), validGameIds: r.games.map((g) => g.game_id) });
      vetoBySeries[r.series_id] = res.veto;
      if (res.end_ms != null) seriesEndMs[r.series_id] = res.end_ms;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pre.length) }, () => worker()));

  const result = computeMatchPrepBacktest({ games, series, vetoBySeries, seriesEndMs });
  result.elapsed_ms = Date.now() - t0;
  const text = `${JSON.stringify(result, null, 2)}\n`;
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), text, "utf8");
  }
  process.stdout.write(text);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
