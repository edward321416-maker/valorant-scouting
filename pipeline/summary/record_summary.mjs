// Deployment-only map win-rate summary calculation.
// Pure module: transforms verified series/game/roster inputs into strict public `{ schema_version: 1, kind: "match_record_summary", us: { maps }, them: { maps } }`
// plus a separate PRIVATE reconciliation object (never written to public output).

import { agentGames, canonical, frequentFive } from "../../web/src/path/coachComposition.ts";
import { roundsFit } from "../../web/src/path/roundRules.ts";
import { addSideRounds, gameRoundsProblem, sameSideRounds } from "./side_rounds.mjs";

const PLACEHOLDER_PLAYER = /^(unknown|tbd|n\/a|none|null|placeholder|-+)$/i;

/** Strict ISO-8601 UTC/offset instant parser. Rejects invalid calendar dates (e.g. 2031-02-30). */
export function parseStrictMomentMs(raw, { requireTime = false } = {}) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(s);
  if (!m) return null;
  if (requireTime && m[4] === undefined) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4] ?? 0);
  const mi = Number(m[5] ?? 0);
  const sec = Number(m[6] ?? 0);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    sec > 59
  ) {
    return null;
  }
  const frac = m[7] ? `.${m[7].slice(1, 4).padEnd(3, "0")}` : "";
  let zone = m[8] ? m[8].toUpperCase() : "Z";
  if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}${frac}${zone}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** Whole percent of w out of p, halves up, in integers (matches web/src/path/record.ts). */
export function percentOf(w, p) {
  return Math.floor((200 * w + p) / (2 * p));
}

function validPlayerIds(five) {
  if (!Array.isArray(five) || five.length !== 5) return null;
  const ids = [];
  for (const raw of five) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (!id || PLACEHOLDER_PLAYER.test(id)) return null;
    ids.push(id);
  }
  if (new Set(ids).size !== 5) return null;
  return ids.sort();
}

function validScore(score, won) {
  if (!Array.isArray(score) || score.length !== 2) return false;
  const [a, b] = score;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) return false;
  if (won !== undefined && typeof won === "boolean" && won !== (a > b)) return false;
  return true;
}

/**
 * Group valid candidates into order-independent equivalence clusters by shared `game_id` (when present)
 * OR shared `(series_id, game_number)`. Returns an array of clusters (each cluster is a non-empty array of candidates).
 */
function clusterValidCandidates(candidates) {
  const n = candidates.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byGid = new Map();
  const bySn = new Map();
  for (let i = 0; i < n; i++) {
    const c = candidates[i];
    if (c.game_id) {
      if (byGid.has(c.game_id)) unite(i, byGid.get(c.game_id));
      else byGid.set(c.game_id, i);
    }
    const sn = `${c.series_id}|${c.game_number}`;
    if (bySn.has(sn)) unite(i, bySn.get(sn));
    else bySn.set(sn, i);
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(candidates[i]);
  }
  return [...groups.values()];
}

/**
 * True duplicate iff at most one distinct non-null `game_id` exists in the cluster AND every row has identical
 * `(series_id, game_number, map, start_ms, won, five_key)`. Otherwise it is a conflicting valid identity.
 */
function isTrueDuplicateCluster(cluster) {
  if (cluster.length <= 1) return true;
  const gids = new Set(cluster.map((c) => c.game_id).filter(Boolean));
  if (gids.size > 1) return false;
  const first = cluster[0];
  return cluster.every(
    (c) =>
      c.series_id === first.series_id &&
      c.game_number === first.game_number &&
      c.map === first.map &&
      c.start_ms === first.start_ms &&
      c.won === first.won &&
      c.five_key === first.five_key,
  );
}

/**
 * Compute strict per-side map summary (optional opponent composition) and private reconciliation.
 */
export function computeSideSummary({ series, cutoffUtc, targetSeriesId, poolMaps, includeComposition = false }) {
  const cutoffMs = parseStrictMomentMs(cutoffUtc, { requireTime: true });
  if (cutoffMs === null) throw new Error(`Invalid cutoff_utc: ${cutoffUtc}`);
  const target = String(targetSeriesId ?? "").trim();
  if (!target) throw new Error("targetSeriesId is required");
  const pool = new Set(poolMaps.map((m) => String(m).trim().toLowerCase()).filter(Boolean));

  const recon = {
    source_games: 0,
    excluded_target_series: 0,
    excluded_end_unknown_or_estimated: 0,
    excluded_end_at_or_after_cutoff: 0,
    excluded_invalid_or_unfinished: 0,
    excluded_duplicate_game: 0,
    excluded_conflicting_valid: 0,
    excluded_malformed_score: 0,
    excluded_unreadable_roster: 0,
    excluded_other_roster: 0,
    excluded_outside_pool: 0,
    counted_games: 0,
    counted_wins: 0,
    // Side rounds (private): counted maps whose public cell has rounds, and counted maps left without them because at least one
    // of their counted games has no complete side information. Neither changes what is counted in games and rate.
    rounds_maps: 0,
    rounds_missing_maps: 0,
    rounds_missing_games: 0,
    // Why each of those counted games has no side information (problem names from side_rounds.mjs, plus
    // duplicate_disagreement); `map_check_failed` counts maps whose summed rounds failed the shared round rules.
    rounds_missing_reasons: {},
    // Opponent agents (private): counted maps whose public cell has `agents`, and counted maps left without them because at
    // least one of their counted games has no clear five (not exactly five different agents). Neither changes games and rate.
    agents_maps: 0,
    agents_missing_maps: 0,
    agents_missing_games: 0,
    has_verified_lineup: false,
    reconciled: false,
  };

  const validCandidates = [];
  const unknownByMap = new Map(); // maps with dropped-for-uncertainty games (omitted if counted === 0)
  const ambiguousMaps = new Set(); // maps touched by conflicting valid identities (omitted even if other games exist)
  let maxConflictTime = -Infinity; // max(start_ms) among conflicting valid clusters

  const markUnknown = (map) => {
    if (map && pool.has(map)) unknownByMap.set(map, (unknownByMap.get(map) ?? 0) + 1);
  };

  // Pass 1: Validate every row independently BEFORE duplicate/slot resolution so invalid rows never reserve a slot (N1).
  for (const s of series ?? []) {
    const sid = String(s?.series_id ?? "").trim();
    const games = Array.isArray(s?.games) ? s.games : [];
    recon.source_games += games.length;

    if (!sid || sid === target) {
      recon.excluded_target_series += games.length;
      continue;
    }
    const endVerified = s.end_verified !== false;
    const endMs = endVerified ? parseStrictMomentMs(s.ended_at, { requireTime: true }) : null;
    if (endMs === null) {
      recon.excluded_end_unknown_or_estimated += games.length;
      for (const g of games) markUnknown(String(g?.map ?? "").trim().toLowerCase());
      continue;
    }
    if (!(endMs < cutoffMs)) {
      recon.excluded_end_at_or_after_cutoff += games.length;
      continue;
    }

    for (const g of games) {
      const map = String(g?.map ?? "").trim().toLowerCase();
      const gnum = Number(g?.game_number);
      const rawGid = g?.game_id != null && String(g.game_id).trim() ? String(g.game_id).trim() : null;

      if (g?.valid === false) {
        recon.excluded_invalid_or_unfinished++;
        markUnknown(map);
        continue;
      }

      if (!validScore(g?.score, g?.won)) {
        recon.excluded_malformed_score++;
        markUnknown(map);
        continue;
      }

      const startMs = parseStrictMomentMs(g?.started_at, { requireTime: false });
      const ids = validPlayerIds(g?.five);
      if (startMs === null || !(startMs < cutoffMs) || !ids || !map || !Number.isInteger(gnum) || gnum <= 0) {
        recon.excluded_unreadable_roster++;
        markUnknown(map);
        continue;
      }

      validCandidates.push({
        series_id: sid,
        series_end_ms: endMs,
        game_id: rawGid,
        game_number: gnum,
        map,
        start_ms: startMs,
        won: g.score[0] > g.score[1],
        five_key: ids.join("|"),
        composition: includeComposition ? canonical(g.agents) : null,
        ...(() => {
          // The builder's own reason wins; otherwise the rounds handed in are checked against the score here.
          const problem = g.rounds == null && typeof g.rounds_problem === "string" ? g.rounds_problem : gameRoundsProblem(g.rounds, g.score);
          return { rounds: problem ? null : g.rounds, rounds_problem: problem };
        })(),
      });
    }
  }

  // Pass 2: Order-independent duplicate & conflict resolution among valid candidates only.
  const eligibleGames = [];
  for (const cluster of clusterValidCandidates(validCandidates)) {
    if (isTrueDuplicateCluster(cluster)) {
      // Pick deterministic representative (identical map/start_ms/won/five_key; tie-break series_end_ms desc).
      cluster.sort((a, b) => b.series_end_ms - a.series_end_ms);
      const first = cluster[0];
      // Disagreement about agents in duplicate rows cannot change rate eligibility.
      if (cluster.some((row) => row.composition?.join(",") !== first.composition?.join(","))) first.composition = null;
      // Same for side rounds: duplicate rows that disagree leave the game without side information.
      if (cluster.some((row) => !sameSideRounds(row.rounds, first.rounds))) {
        first.rounds = null;
        first.rounds_problem = "duplicate_disagreement";
      }
      eligibleGames.push(first);
      recon.excluded_duplicate_game += cluster.length - 1;
    } else {
      // Fail closed on conflicting valid identities: do not choose an arbitrary winner.
      recon.excluded_conflicting_valid += cluster.length;
      for (const c of cluster) {
        if (pool.has(c.map)) ambiguousMaps.add(c.map);
        if (c.start_ms > maxConflictTime) maxConflictTime = c.start_ms;
      }
    }
  }

  // Chronological newest-first across ALL unambiguous eligible games (tie-break by series_end_ms desc, game_number desc).
  eligibleGames.sort(
    (a, b) =>
      b.start_ms - a.start_ms ||
      b.series_end_ms - a.series_end_ms ||
      b.game_number - a.game_number ||
      (a.series_id < b.series_id ? 1 : a.series_id > b.series_id ? -1 : 0),
  );

  // If a conflicting valid cluster is at least as recent as the newest unambiguous game, the latest lineup itself is ambiguous -> fail closed.
  const newestUnambiguousMs = eligibleGames.length > 0 ? eligibleGames[0].start_ms : -Infinity;
  const lineupAmbiguous = maxConflictTime >= newestUnambiguousMs && maxConflictTime > -Infinity;
  const lineupKey = !lineupAmbiguous && eligibleGames.length > 0 ? eligibleGames[0].five_key : null;
  recon.has_verified_lineup = lineupKey !== null;

  const byMap = new Map(); // map -> { games, won, samples, results, rounds, ids }
  for (const g of eligibleGames) {
    if (lineupKey === null || g.five_key !== lineupKey) {
      recon.excluded_other_roster++;
      continue;
    }
    if (!pool.has(g.map)) {
      recon.excluded_outside_pool++;
      continue;
    }
    if (ambiguousMaps.has(g.map)) {
      // Map result is ambiguous due to a conflicting valid identity on this map -> fail closed (exclude from counted).
      recon.excluded_conflicting_valid++;
      continue;
    }
    const cur = byMap.get(g.map) ?? { games: 0, won: 0, samples: [], results: [], rounds: [], ids: [] };
    cur.ids.push({ series_id: g.series_id, game_number: g.game_number, game_id: g.game_id });
    if (includeComposition) { cur.samples.push(g.composition); cur.results.push(g.won); }
    cur.rounds.push(g.rounds);
    if (g.rounds === null) {
      recon.rounds_missing_games++;
      recon.rounds_missing_reasons[g.rounds_problem] = (recon.rounds_missing_reasons[g.rounds_problem] ?? 0) + 1;
    }
    cur.games++;
    if (g.won) cur.won++;
    byMap.set(g.map, cur);
    recon.counted_games++;
    if (g.won) recon.counted_wins++;
  }

  // Build strict public map cells:
  // - If no verified lineup (or lineup ambiguous): omit all maps (unknown).
  // - If map is in ambiguousMaps (conflicting valid identity touched this map): omit map (fail closed).
  // - If counted > 0: { games, rate: percentOf(won, games) } (0 wins -> rate: 0), plus `rounds` when every counted game has
  //   side rounds (see side_rounds.mjs).
  // - If counted === 0 and unknownByMap > 0: omit map (unknown/ambiguous, NOT verified zero).
  // - If counted === 0 and unknownByMap === 0: { games: 0, rate: null } (verified zero).
  const maps = {};
  if (lineupKey !== null) {
    for (const map of pool) {
      if (ambiguousMaps.has(map)) continue;
      const stat = byMap.get(map);
      if (stat && stat.games > 0) {
        maps[map] = { games: stat.games, rate: percentOf(stat.won, stat.games) };
        // Rounds of exactly the games behind `games` and `rate`; left out when any of them has no side information.
        // The same rules the release check and the site apply (roundRules.ts), before anything is written.
        const rounds = addSideRounds(stat.rounds);
        const fits = rounds !== null && roundsFit(rounds, maps[map].games, maps[map].rate);
        if (rounds && !fits) recon.rounds_missing_reasons.map_check_failed = (recon.rounds_missing_reasons.map_check_failed ?? 0) + 1;
        if (fits) {
          maps[map].rounds = rounds;
          recon.rounds_maps++;
        } else {
          recon.rounds_missing_maps++;
        }
        const composition = frequentFive(stat.samples);
        if (composition) maps[map].composition = composition;
        if (includeComposition) {
          // Agents (games played and won) of exactly the games behind `games` and `rate`; never a partial count.
          recon.agents_missing_games += stat.samples.filter((s) => !s).length;
          const agents = agentGames(stat.samples, stat.results);
          if (agents) {
            maps[map].agents = agents;
            recon.agents_maps++;
          } else {
            recon.agents_missing_maps++;
          }
        }
      } else if ((unknownByMap.get(map) ?? 0) === 0) {
        maps[map] = { games: 0, rate: null };
      }
    }
  }

  const accounted =
    recon.excluded_target_series +
    recon.excluded_end_unknown_or_estimated +
    recon.excluded_end_at_or_after_cutoff +
    recon.excluded_invalid_or_unfinished +
    recon.excluded_duplicate_game +
    recon.excluded_conflicting_valid +
    recon.excluded_malformed_score +
    recon.excluded_unreadable_roster +
    recon.excluded_other_roster +
    recon.excluded_outside_pool +
    recon.counted_games;
  recon.reconciled = accounted === recon.source_games;

  // In memory only, for checks: which games are behind each published map cell. Never written by the CLI.
  const countedByMap = Object.fromEntries([...byMap].filter(([m]) => Object.hasOwn(maps, m)).map(([m, s]) => [m, s.ids]));
  return { maps, reconciliation: recon, countedByMap };
}

/**
 * Compute full strict public `match_record_summary.json` for both sides + private reconciliation.
 */
export function computeRecordSummary({ usSeries, themSeries, cutoffUtc, targetSeriesId, poolMaps }) {
  const us = computeSideSummary({ series: usSeries, cutoffUtc, targetSeriesId, poolMaps });
  const them = computeSideSummary({ series: themSeries, cutoffUtc, targetSeriesId, poolMaps, includeComposition: true });
  return {
    summary: {
      schema_version: 1,
      kind: "match_record_summary",
      us: { maps: us.maps },
      them: { maps: them.maps },
    },
    reconciliation: {
      us: us.reconciliation,
      them: them.reconciliation,
      reconciled: us.reconciliation.reconciled && them.reconciliation.reconciled,
    },
  };
}
