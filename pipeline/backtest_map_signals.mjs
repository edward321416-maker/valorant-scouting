// Walk-forward backtest of pre-match map and veto signals across VCT Americas 2025.
//
// Reuses cutoff and veto helpers from pipeline/match_cutoff.mjs and
// pipeline/c9_vct_matchup_summary.mjs. Local GRID data only, Node 24+ built-ins only.
//
//   node pipeline/backtest_map_signals.mjs

import { createReadStream, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";
import {
  classifySeriesVeto,
  createSeriesFeedExtractor,
  dataDir,
  leagueOf,
  readCsv,
  seasonOf,
} from "./c9_vct_matchup_summary.mjs";
import {
  computeCutoff,
  extractSeriesEndFromEnvelopes,
  parseUtcTimestampMs,
} from "./match_cutoff.mjs";

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const Z_95 = 1.959963984540054;
const STAGES = ["Kickoff", "Stage 1", "Stage 2"];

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

const END_NEEDLES = [
  '"type":"team-won-series"',
  '"type":"team-!won-series"',
  '"type":"series-ended-game"',
  '"type":"series-!ended-game"',
];

function isTruthyFlag(val) {
  return val === true || val === "True" || val === "true" || val === "1";
}

function cmpAsc(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function stageOfEvent(event) {
  const s = String(event ?? "");
  if (/Kickoff/i.test(s)) return "Kickoff";
  if (/Stage\s*1/i.test(s)) return "Stage 1";
  if (/Stage\s*2/i.test(s)) return "Stage 2";
  return "Other";
}

export function wilsonInterval95(hits, n) {
  if (!Number.isFinite(n) || n <= 0) return { low: null, high: null };
  const p = hits / n;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    low: hits === 0 ? 0 : Math.max(0, center - margin),
    high: hits === n ? 1 : Math.min(1, center + margin),
  };
}

function summarizeCounter(hits, n, extra = {}) {
  const ci = wilsonInterval95(hits, n);
  return {
    hits,
    n,
    rate: n > 0 ? hits / n : null,
    ci95_low: ci.low,
    ci95_high: ci.high,
    ...extra,
  };
}

function makeCounter() {
  return { hits: 0, n: 0 };
}

function addResult(counter, isHit) {
  counter.n++;
  if (isHit) counter.hits++;
}

export async function readSeriesVetoAndOptionalEnd(feedPath, { needEnd, validGameIds }) {
  if (!feedPath || !existsSync(feedPath)) {
    return {
      veto: { format: "unknown", has_explicit_veto: false, actions: [] },
      end_ms: null,
      end_source: null,
    };
  }

  const vetoExtractor = createSeriesFeedExtractor();
  const endEnvelopes = [];
  const stream = createReadStream(feedPath);
  const decomp = createZstdDecompress();
  stream.pipe(decomp);
  const rl = createInterface({ input: decomp, crlfDelay: Infinity });

  let gameStarted = false;
  try {
    for await (const line of rl) {
      if (!line) continue;
      const isVetoLine = !gameStarted && VETO_NEEDLES.some((n) => line.includes(n));
      const isEndLine = needEnd && END_NEEDLES.some((n) => line.includes(n));
      if (!isVetoLine && !isEndLine) continue;

      const env = JSON.parse(line);
      if (isVetoLine) {
        vetoExtractor.processEnvelope(env);
        for (const e of env.events ?? []) {
          if (e.type === "series-started-game") gameStarted = true;
        }
      }
      if (isEndLine) {
        endEnvelopes.push(env);
      }

      // Stop reading as soon as game 1 begins (veto complete / no further veto events) when end-time isn't needed.
      if (!needEnd && gameStarted) {
        rl.close();
        stream.destroy();
        decomp.destroy();
        break;
      }
    }
  } catch (err) {
    if (!(!needEnd && gameStarted)) throw err;
  }

  const vetoOut = vetoExtractor.finalize();
  const endOut = needEnd ? extractSeriesEndFromEnvelopes(endEnvelopes, validGameIds) : { end_ms: null, source: null };
  return {
    veto: vetoOut.veto,
    end_ms: endOut.end_ms,
    end_source: endOut.source,
  };
}

// Rank maps for a team by (count desc, first appearance chronologically asc).
function rankTeamActions(priorSevenVetoes, teamId, actionType) {
  const stats = new Map(); // map -> { count, firstOrder }
  let order = 0;
  for (const ps of priorSevenVetoes) {
    for (const a of ps.vetoActions) {
      order++;
      if (a.action === actionType && a.team_id === teamId) {
        const cur = stats.get(a.map);
        if (!cur) stats.set(a.map, { map: a.map, count: 1, firstOrder: order });
        else cur.count++;
      }
    }
  }
  return [...stats.values()].sort((a, b) => b.count - a.count || a.firstOrder - b.firstOrder);
}

function getTeamMapPriorStats(priorGames, teamId, mapName) {
  let played = 0;
  let wins = 0;
  let roundsWon = 0;
  let roundsPlayed = 0;
  for (const g of priorGames) {
    if (mapName != null && g.map !== mapName) continue;
    if (g.team1_id === teamId) {
      played++;
      if (g.winner_team_id === teamId) wins++;
      roundsWon += g.team1_score;
      roundsPlayed += g.team1_score + g.team2_score;
    } else if (g.team2_id === teamId) {
      played++;
      if (g.winner_team_id === teamId) wins++;
      roundsWon += g.team2_score;
      roundsPlayed += g.team1_score + g.team2_score;
    }
  }
  return { played, wins, roundsWon, roundsPlayed };
}

function getH2hPriorStats(priorGames, team1Id, team2Id) {
  let played = 0;
  let wins1 = 0;
  let wins2 = 0;
  for (const g of priorGames) {
    if (
      (g.team1_id === team1Id && g.team2_id === team2Id) ||
      (g.team1_id === team2Id && g.team2_id === team1Id)
    ) {
      played++;
      if (g.winner_team_id === team1Id) wins1++;
      else if (g.winner_team_id === team2Id) wins2++;
    }
  }
  return { played, wins1, wins2 };
}

// Compare exact ratios aNum/aDen vs bNum/bDen without floating-point rounding drift.
function compareRatios(aNum, aDen, bNum, bDen) {
  const left = BigInt(aNum) * BigInt(bDen);
  const right = BigInt(bNum) * BigInt(aDen);
  return left > right ? 1 : left < right ? -1 : 0;
}

// Did prior series P fully end before target series S started? Records carry series_id, last_game_ms (start of
// the last game), end_ms (exact end from the feed, or null) and cutoff_ms. Within 24 h only an exact end counts.
export function isPriorEndedBefore(prior, target) {
  if (prior.series_id === target.series_id) return false;
  if (prior.last_game_ms >= target.cutoff_ms) return false;
  if (target.cutoff_ms - prior.last_game_ms > TWENTY_FOUR_HOURS_MS) return true;
  return prior.end_ms != null && prior.end_ms < target.cutoff_ms;
}

export function computeBacktestSignals({
  games = [],
  series = [],
  vetoBySeries = {},
  seriesEndMs = {},
  options = {},
}) {
  const league = String(options.league ?? "VCT Americas");
  const season = String(options.season ?? "2025");

  const seriesById = new Map(series.map((s) => [String(s.series_id), s]));
  const gamesBySeries = new Map();
  const validGames = [];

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
    const s1 = Number(raw.team1_score);
    const s2 = Number(raw.team2_score);
    const startMs = parseUtcTimestampMs(raw.started_at);
    if (!t1 || !t2 || t1 === t2 || !map || (w !== t1 && w !== t2)) continue;
    if (!Number.isFinite(s1) || !Number.isFinite(s2) || startMs == null) continue;

    const g = {
      game_id: String(raw.game_id),
      series_id: sid,
      map,
      started_at: raw.started_at,
      started_ms: startMs,
      team1_id: t1,
      team2_id: t2,
      team1_score: s1,
      team2_score: s2,
      winner_team_id: w,
    };
    validGames.push(g);
    if (!gamesBySeries.has(sid)) gamesBySeries.set(sid, []);
    gamesBySeries.get(sid).push(g);
  }

  // Build per-series records sorted chronologically by cutoff.
  const seriesRecords = [];
  for (const [sid, sGames] of gamesBySeries.entries()) {
    const sRow = seriesById.get(sid);
    sGames.sort((a, b) => a.started_ms - b.started_ms || cmpAsc(a.game_id, b.game_id));
    const cutoff = computeCutoff(sRow, sGames);
    const firstGameMs = Math.min(...sGames.map((g) => g.started_ms));
    const lastGameMs = Math.max(...sGames.map((g) => g.started_ms));
    const teamIds = [...new Set(sGames.flatMap((g) => [g.team1_id, g.team2_id]))].sort(cmpAsc);
    const playedMaps = new Set(sGames.map((g) => g.map));
    const rawVeto = vetoBySeries instanceof Map ? vetoBySeries.get(sid) : vetoBySeries?.[sid];
    const classified = classifySeriesVeto({
      rawVeto,
      seriesTeamIds: new Set(teamIds),
      playedMaps,
    });
    const endMs = seriesEndMs instanceof Map ? seriesEndMs.get(sid) : seriesEndMs?.[sid];

    seriesRecords.push({
      series_id: sid,
      event: sRow.event,
      stage: stageOfEvent(sRow.event),
      cutoff_ms: cutoff.cutoff_ms,
      cutoff_utc: cutoff.cutoff_utc,
      first_game_ms: firstGameMs,
      last_game_ms: lastGameMs,
      end_ms: Number.isFinite(endMs) ? endMs : null,
      games: sGames,
      team_ids: teamIds,
      veto_status: classified.status,
      vetoActions: classified.actions,
      has_seven_veto: classified.actions.length === 7,
    });
  }
  seriesRecords.sort((a, b) => a.cutoff_ms - b.cutoff_ms || cmpAsc(a.series_id, b.series_id));

  // Counters
  const m1a = { 1: makeCounter(), 2: makeCounter(), 3: makeCounter(), 4: makeCounter(), 5: makeCounter() };
  const m1b = { 1: makeCounter(), 2: makeCounter(), 3: makeCounter(), 4: makeCounter(), 5: makeCounter() };
  const m2 = makeCounter();
  const m3 = { 1: makeCounter(), 3: makeCounter() };
  const m4a = makeCounter();
  const m4b = makeCounter();
  const m4c = makeCounter();
  const m4cAvailTop2 = makeCounter();
  const m5a = makeCounter();
  const m5aSevenOnly = makeCounter();
  const m5bHigher = makeCounter();
  const m5bLower = makeCounter();
  const m6 = { hits: 0, n: 0, randomSum: 0 };
  const m6Min1Veto = { hits: 0, n: 0, randomSum: 0 };
  const m4aCompleteOnly = makeCounter();
  const m4bCompleteOnly = makeCounter();
  const m4cCompleteOnly = makeCounter();

  const byStage = {};
  for (const st of STAGES) {
    byStage[st] = {
      measure1b_k2: makeCounter(),
      measure4a: makeCounter(),
      measure5b_higher: makeCounter(),
      measure5b_lower: makeCounter(),
    };
  }

  let unknownEndPairsExcluded = 0;

  for (const target of seriesRecords) {
    const priorSeries = [];
    for (const p of seriesRecords) {
      if (p.series_id === target.series_id) continue;
      if (p.last_game_ms < target.cutoff_ms && target.cutoff_ms - p.last_game_ms <= TWENTY_FOUR_HOURS_MS && p.end_ms == null) {
        unknownEndPairsExcluded++;
      }
      if (isPriorEndedBefore(p, target)) priorSeries.push(p);
    }
    const priorGames = priorSeries.flatMap((p) => p.games);
    const stageBucket = byStage[target.stage] ?? null;

    // Measures 1a, 1b, 2, 3 across every valid played map in target series.
    for (const g of target.games) {
      const s1Map = getTeamMapPriorStats(priorGames, g.team1_id, g.map);
      const s2Map = getTeamMapPriorStats(priorGames, g.team2_id, g.map);

      for (const k of [1, 2, 3, 4, 5]) {
        if (s1Map.played >= k && s2Map.played >= k) {
          // 1a: map win rate
          const cmpMap = compareRatios(s1Map.wins, s1Map.played, s2Map.wins, s2Map.played);
          if (cmpMap !== 0) {
            const pred = cmpMap > 0 ? g.team1_id : g.team2_id;
            addResult(m1a[k], pred === g.winner_team_id);
          }
          // 1b: round win rate on that map
          if (s1Map.roundsPlayed > 0 && s2Map.roundsPlayed > 0) {
            const cmpRnd = compareRatios(s1Map.roundsWon, s1Map.roundsPlayed, s2Map.roundsWon, s2Map.roundsPlayed);
            if (cmpRnd !== 0) {
              const pred = cmpRnd > 0 ? g.team1_id : g.team2_id;
              const hit = pred === g.winner_team_id;
              addResult(m1b[k], hit);
              if (k === 2 && stageBucket) addResult(stageBucket.measure1b_k2, hit);
            }
          }
        }
      }

      // Measure 2: overall round win rate across all maps, >= 6 earlier maps each
      const s1All = getTeamMapPriorStats(priorGames, g.team1_id, null);
      const s2All = getTeamMapPriorStats(priorGames, g.team2_id, null);
      if (s1All.played >= 6 && s2All.played >= 6 && s1All.roundsPlayed > 0 && s2All.roundsPlayed > 0) {
        const cmpAll = compareRatios(s1All.roundsWon, s1All.roundsPlayed, s2All.roundsWon, s2All.roundsPlayed);
        if (cmpAll !== 0) {
          const pred = cmpAll > 0 ? g.team1_id : g.team2_id;
          addResult(m2, pred === g.winner_team_id);
        }
      }

      // Measure 3: H2H across all earlier maps between the two teams, not tied, >= 1 and >= 3
      const h2h = getH2hPriorStats(priorGames, g.team1_id, g.team2_id);
      if (h2h.wins1 !== h2h.wins2) {
        const leader = h2h.wins1 > h2h.wins2 ? g.team1_id : g.team2_id;
        const hit = leader === g.winner_team_id;
        if (h2h.played >= 1) addResult(m3[1], hit);
        if (h2h.played >= 3) addResult(m3[3], hit);
      }
    }

    // Measure 5a & 5b: Picks (on actually played valid games in target series).
    if (target.vetoActions.length > 0) {
      const gameByMap = new Map(target.games.map((g) => [g.map, g]));
      for (const a of target.vetoActions) {
        if (a.action !== "pick" || !a.team_id) continue;
        const g = gameByMap.get(a.map);
        if (!g) continue; // unplayed pick (e.g. Bo5 game 4/5 not reached)
        const picker = a.team_id;
        const opponent = g.team1_id === picker ? g.team2_id : g.team2_id === picker ? g.team1_id : null;
        if (!opponent) continue;

        const pickerWon = g.winner_team_id === picker;
        addResult(m5a, pickerWon);
        if (target.has_seven_veto) addResult(m5aSevenOnly, pickerWon);

        const pStats = getTeamMapPriorStats(priorGames, picker, g.map);
        const oStats = getTeamMapPriorStats(priorGames, opponent, g.map);
        if (pStats.played >= 2 && oStats.played >= 2 && pStats.roundsPlayed > 0 && oStats.roundsPlayed > 0) {
          const cmp = compareRatios(pStats.roundsWon, pStats.roundsPlayed, oStats.roundsWon, oStats.roundsPlayed);
          if (cmp > 0) {
            addResult(m5bHigher, pickerWon);
            if (stageBucket) addResult(stageBucket.measure5b_higher, pickerWon);
          } else if (cmp < 0) {
            addResult(m5bLower, pickerWon);
            if (stageBucket) addResult(stageBucket.measure5b_lower, pickerWon);
          }
        }
      }
    }

    // Measures 4 & 6: Series with seven recorded veto actions only.
    if (target.has_seven_veto) {
      const priorSameStageSeven = priorSeries.filter(
        (p) => p.stage === target.stage && p.has_seven_veto,
      );
      const priorSameStageComplete = priorSeries.filter(
        (p) => p.stage === target.stage && p.veto_status === "complete",
      );

      for (const teamId of target.team_ids) {
        const teamPriorSeven = priorSameStageSeven.filter((p) => p.team_ids.includes(teamId));
        if (teamPriorSeven.length >= 2) {
          const rankedBans = rankTeamActions(teamPriorSeven, teamId, "ban");
          if (rankedBans.length > 0) {
            const favourite = rankedBans[0].map;
            const topTwo = new Set(rankedBans.slice(0, 2).map((x) => x.map));
            const teamBanSteps = target.vetoActions
              .map((a, idx) => ({ ...a, idx }))
              .filter((a) => a.action === "ban" && a.team_id === teamId);

            // 4b: Was the favourite banned by either team?
            const bannedByEither = target.vetoActions.some((a) => a.action === "ban" && a.map === favourite);
            addResult(m4b, bannedByEither);

            // 4a & 4c require the team to have a first ban in this series (excludes 0-ban lower-bracket Bo5 team).
            if (teamBanSteps.length >= 1) {
              const firstBanIdx = teamBanSteps[0].idx;
              const actedBeforeFirstBan = new Set(target.vetoActions.slice(0, firstBanIdx).map((a) => a.map));

              // 4a: If favourite still available at team's first ban, did team ban it with 1st or 2nd ban?
              if (!actedBeforeFirstBan.has(favourite)) {
                const hit4a = teamBanSteps.slice(0, 2).some((b) => b.map === favourite);
                addResult(m4a, hit4a);
                if (stageBucket) addResult(stageBucket.measure4a, hit4a);
              }

              // 4c: Was team's first ban one of its two most-banned maps?
              addResult(m4c, topTwo.has(teamBanSteps[0].map));

              // Sensitivity 4c: top two most-banned maps that were still available at first ban
              const availTopTwo = new Set(
                rankedBans.filter((x) => !actedBeforeFirstBan.has(x.map)).slice(0, 2).map((x) => x.map),
              );
              if (availTopTwo.size > 0) {
                addResult(m4cAvailTop2, availTopTwo.has(teamBanSteps[0].map));
              }
            }
          }
        }

        // Complete-only sensitivity for 4a/4b/4c (excludes 1 unexpected 7-action series)
        if (target.veto_status === "complete") {
          const teamPriorComplete = priorSameStageComplete.filter((p) => p.team_ids.includes(teamId));
          if (teamPriorComplete.length >= 2) {
            const rankedBansC = rankTeamActions(teamPriorComplete, teamId, "ban");
            if (rankedBansC.length > 0) {
              const favC = rankedBansC[0].map;
              const topTwoC = new Set(rankedBansC.slice(0, 2).map((x) => x.map));
              const teamBanSteps = target.vetoActions
                .map((a, idx) => ({ ...a, idx }))
                .filter((a) => a.action === "ban" && a.team_id === teamId);
              addResult(m4bCompleteOnly, target.vetoActions.some((a) => a.action === "ban" && a.map === favC));
              if (teamBanSteps.length >= 1) {
                const actedBefore = new Set(target.vetoActions.slice(0, teamBanSteps[0].idx).map((a) => a.map));
                if (!actedBefore.has(favC)) {
                  addResult(m4aCompleteOnly, teamBanSteps.slice(0, 2).some((b) => b.map === favC));
                }
                addResult(m4cCompleteOnly, topTwoC.has(teamBanSteps[0].map));
              }
            }
          }
        }

        // Measure 6: Pick habit vs random choice among available maps at the moment the team picks.
        const teamPickSteps = target.vetoActions
          .map((a, idx) => ({ ...a, idx }))
          .filter((a) => a.action === "pick" && a.team_id === teamId);

        const evaluatePickHabit = (priorList, acc) => {
          const rankedPicks = rankTeamActions(priorList, teamId, "pick");
          if (rankedPicks.length === 0) return;
          for (const step of teamPickSteps) {
            const availableSet = new Set(target.vetoActions.slice(step.idx).map((a) => a.map));
            const availRanked = rankedPicks.filter((x) => availableSet.has(x.map)).slice(0, 2);
            if (availRanked.length === 0) continue;
            const topAvailSet = new Set(availRanked.map((x) => x.map));
            acc.n++;
            if (topAvailSet.has(step.map)) acc.hits++;
            acc.randomSum += availRanked.length / availableSet.size;
          }
        };

        if (teamPriorSeven.length >= 2) evaluatePickHabit(teamPriorSeven, m6);
        if (teamPriorSeven.length >= 1) evaluatePickHabit(teamPriorSeven, m6Min1Veto);
      }
    }
  }

  const stageResults = {};
  for (const st of STAGES) {
    stageResults[st] = {
      measure1b_k2: summarizeCounter(byStage[st].measure1b_k2.hits, byStage[st].measure1b_k2.n),
      measure4a: summarizeCounter(byStage[st].measure4a.hits, byStage[st].measure4a.n),
      measure5b: {
        picker_higher: summarizeCounter(byStage[st].measure5b_higher.hits, byStage[st].measure5b_higher.n),
        picker_lower: summarizeCounter(byStage[st].measure5b_lower.hits, byStage[st].measure5b_lower.n),
      },
    };
  }

  return {
    scope: {
      league,
      season,
      n_series: seriesRecords.length,
      n_valid_games: validGames.length,
      n_series_with_any_veto: seriesRecords.filter((s) => s.vetoActions.length > 0).length,
      n_series_with_seven_veto: seriesRecords.filter((s) => s.has_seven_veto).length,
      n_series_with_complete_veto: seriesRecords.filter((s) => s.veto_status === "complete").length,
      unknown_end_pairs_excluded: unknownEndPairsExcluded,
    },
    measure1a: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, summarizeCounter(m1a[k].hits, m1a[k].n)])),
    measure1b: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, summarizeCounter(m1b[k].hits, m1b[k].n)])),
    measure2: summarizeCounter(m2.hits, m2.n),
    measure3: {
      1: summarizeCounter(m3[1].hits, m3[1].n),
      3: summarizeCounter(m3[3].hits, m3[3].n),
    },
    measure4a: summarizeCounter(m4a.hits, m4a.n),
    measure4b: summarizeCounter(m4b.hits, m4b.n),
    measure4c: summarizeCounter(m4c.hits, m4c.n),
    measure5a: summarizeCounter(m5a.hits, m5a.n),
    measure5b: {
      picker_higher: summarizeCounter(m5bHigher.hits, m5bHigher.n),
      picker_lower: summarizeCounter(m5bLower.hits, m5bLower.n),
    },
    measure6: summarizeCounter(m6.hits, m6.n, {
      random_baseline: m6.n > 0 ? m6.randomSum / m6.n : null,
    }),
    byStage: stageResults,
    sensitivity: {
      measure4a_complete_only: summarizeCounter(m4aCompleteOnly.hits, m4aCompleteOnly.n),
      measure4b_complete_only: summarizeCounter(m4bCompleteOnly.hits, m4bCompleteOnly.n),
      measure4c_complete_only: summarizeCounter(m4cCompleteOnly.hits, m4cCompleteOnly.n),
      measure4c_available_top2: summarizeCounter(m4cAvailTop2.hits, m4cAvailTop2.n),
      measure5a_seven_veto_only: summarizeCounter(m5aSevenOnly.hits, m5aSevenOnly.n),
      measure6_min_1_prior_veto: summarizeCounter(m6Min1Veto.hits, m6Min1Veto.n, {
        random_baseline: m6Min1Veto.n > 0 ? m6Min1Veto.randomSum / m6Min1Veto.n : null,
      }),
    },
  };
}

async function runCli() {
  const t0 = Date.now();
  const dir = dataDir();
  const series = readCsv(join(dir, "val", "series.csv"));
  const games = readCsv(join(dir, "meta", "games.csv"));
  const seriesById = new Map(series.map((s) => [String(s.series_id), s]));

  const vctGamesBySeries = new Map();
  for (const g of games) {
    if (g.title !== "val" || !isTruthyFlag(g.session_valid) || !isTruthyFlag(g.finished)) continue;
    const s = seriesById.get(String(g.series_id));
    if (!s) continue;
    if (leagueOf(s.event) !== "VCT Americas" || seasonOf(s.event, g.started_at, s.scheduled_start) !== "2025") continue;
    if (!vctGamesBySeries.has(s.series_id)) vctGamesBySeries.set(s.series_id, []);
    vctGamesBySeries.get(s.series_id).push(g);
  }

  // Determine which series need exact feed end_ms (those within 24h before any later series's cutoff).
  const meta = [...vctGamesBySeries.entries()].map(([sid, sGames]) => {
    const sRow = seriesById.get(sid);
    const cutoff = computeCutoff(sRow, sGames);
    const lastStart = Math.max(...sGames.map((g) => parseUtcTimestampMs(g.started_at)));
    return { sid, sRow, sGames, cutoffMs: cutoff.cutoff_ms, lastStart };
  });

  const needEndSet = new Set();
  for (const target of meta) {
    for (const prior of meta) {
      if (prior.sid === target.sid) continue;
      if (prior.lastStart < target.cutoffMs && target.cutoffMs - prior.lastStart <= TWENTY_FOUR_HOURS_MS) {
        needEndSet.add(prior.sid);
      }
    }
  }

  const vetoBySeries = {};
  const seriesEndMs = {};
  const CONCURRENCY = 6;
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < meta.length) {
      const item = meta[nextIdx++];
      const feedPath = item.sRow?.file ? join(dir, item.sRow.file) : "";
      const out = await readSeriesVetoAndOptionalEnd(feedPath, {
        needEnd: needEndSet.has(item.sid),
        validGameIds: item.sGames.map((g) => g.game_id),
      });
      vetoBySeries[item.sid] = out.veto;
      if (out.end_ms != null) seriesEndMs[item.sid] = out.end_ms;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, meta.length) }, () => worker()));

  const results = computeBacktestSignals({ games, series, vetoBySeries, seriesEndMs });
  results.elapsed_ms = Date.now() - t0;
  console.log(JSON.stringify(results, null, 2));
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
