// Consumer for the supplemental "reminder aggregates" files (web/public/data/reminders/<team_id>.json,
// written by pipeline/build_reminder_aggregates.mjs). Additive to the v2 team snapshots: when a file is
// absent or a row fails validation, the evidence stays unknown. Nothing here guesses or repairs values.
//
// Wire format (schema_version 1), one file per team:
//   { schema_version: 1, kind: "reminder_aggregates", team_id, co_min_rounds, as_of, team_context,
//     maps: [{ map, players: [{ player_id, agent, side, eligible_rounds,
//        abilities: [{ key, name, slot, casts, rounds_with_cast,
//                      areas: [[area, casts, rounds]],              // where the CASTER stood, top areas
//                      co:    [[area, window_index, rounds, games]], // same area AND same window; distinct rounds / games
//                      outside_window: [casts, rounds],             // casts at or after 100 s: in `casts`, in no window
//                      co_dropped: n, areas_dropped: n }]           // entries left out of `co` / `areas` by the size or top-3 cut (0 = complete)
//     }] }] }
// `key` is the stable raw ability id; `name` is the display name the v2 snapshots use (the join key together with `slot`).
// `as_of` is null ONLY for an explicit full-season build, otherwise the cutoff block copied from the data folder's
// asof.json (see AsOf). A file without the key is "missing" = unknown and compatible with nothing.
// A malformed as_of rejects the whole file.
// `team_context` (only with an as-of cutoff, else null) lists who a reminder may cover: the players of the team's most
// recent match before the cutoff, on the maps played or vetoed in the same stage before it. Malformed rejects the file.
// `name`, `games`, `outside_window`, `co_dropped` and `areas_dropped` are optional on the wire; when absent they are unknown (null), never 0.
// `eligible_rounds` counts distinct rounds the player was on that agent and side, with or without casts.
// `co` lists only combinations with at least `co_min_rounds` rounds: an absent combination is unknown, not zero.

import type { Side } from "../types";
import { isIsoUtc } from "./approval.ts";

export const AGGREGATE_KIND = "reminder_aggregates";
export const AGGREGATE_VERSION = 1;

/** Seconds after barriers drop. Must equal WINDOWS in pipeline/reminders/aggregate.mjs. */
export const WINDOWS: readonly (readonly [number, number])[] = [
  [0, 20],
  [20, 40],
  [40, 60],
  [60, 100],
];
/** The wording the v2 pipeline puts at the end of a utility tendency text, per window index. */
export const WINDOW_SUFFIX: readonly string[] = ["in the first 20 s", "at 20–40 s", "at 40–60 s", "after 60 s"];

/** A valid count: finite, non-negative, safe integer. Zero is a valid count; missing data is `null`, never 0. */
export function isCount(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

/** Ability keys are compared trimmed, whitespace-collapsed and lower-case: "rare" and " Rare " are one key. */
export function normalizeKey(v: string): string {
  return v.trim().replace(/\s+/g, " ").toLowerCase();
}

const UNKNOWN_MARKERS = new Set(["", "?", "unknown", "n/a", "na", "none", "null", "undefined", "-", "—"]);

/** Callout name, or null for every marker that means "not known". */
export function normalizeArea(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return UNKNOWN_MARKERS.has(s.toLowerCase()) ? null : s;
}

export interface AreaCount {
  area: string;
  casts: number;
  rounds: number;
}
export interface CoCount {
  area: string;
  window: number; // index into WINDOWS
  rounds: number; // distinct rounds with a cast in this area AND this window
  games: number | null; // distinct games those rounds come from; null = not stated. 1 = a single match.
}
export interface AggregateAbility {
  key: string;
  name: string | null; // display name; null = not stated, so the ability cannot be joined to a v2 row
  slot: string;
  casts: number;
  roundsWithCast: number;
  areas: AreaCount[];
  co: CoCount[];
  /** Casts at or after the last window's end (100 s). null = not stated. */
  outsideWindow: { casts: number; rounds: number } | null;
  /** Qualifying joint counts left out of `co` (size cap). 0 = the list is complete; null = not stated. */
  coDropped: number | null;
  /** Areas left out of the top-3 `areas` list. 0 = complete; null = not stated. */
  areasDropped: number | null;
}
export interface AggregatePlayer {
  playerId: string;
  agent: string;
  side: Side;
  eligibleRounds: number;
  abilities: AggregateAbility[];
}
export interface AggregateMap {
  map: string;
  players: AggregatePlayer[];
}
export interface AsOf {
  targetSeriesId: string;
  cutoffUtc: string;
  cutoffSource: "scheduled_start" | "first_game_started_at";
  scope: { leagues: string[]; season: number };
  includedSeries: number;
  includedGames: number;
  fingerprint: string; // sha256 hex of the filtered data set
}

/** Which data an evidence row was built from. */
export type AsOfState = { state: "unknown" } | { state: "full-season" } | { state: "cutoff"; info: AsOf };

/** Sources may be combined only when both are known and describe the same data (same target, cutoff and fingerprint). */
export function asOfCompatible(a: AsOfState, b: AsOfState): boolean {
  if (a.state === "unknown" || b.state === "unknown") return false;
  if (a.state === "full-season" || b.state === "full-season") return a.state === b.state;
  return (
    a.info.targetSeriesId === b.info.targetSeriesId &&
    a.info.cutoffUtc === b.info.cutoffUtc &&
    a.info.fingerprint === b.info.fingerprint
  );
}

export interface TeamContext {
  lastSeriesId: string;
  lastLineup: string[]; // player IDs of the team's most recent match before the cutoff
  poolMaps: string[]; // lower-case map names played or vetoed in the same stage before the cutoff
  stage: string | null;
}

export interface ReminderAggregates {
  teamId: string;
  coMinRounds: number;
  /** null = explicit full season; "missing" = the file has no as_of key (unknown); otherwise the cutoff. */
  asOf: AsOf | null | "missing";
  /** null = unknown (nothing can be flagged, and nothing can be said about the lineup or the pool). */
  context: TeamContext | null;
  maps: AggregateMap[];
  /** Rows dropped by validation. Evidence for a dropped row is unknown, never repaired or taken from v2. */
  rejected: Rejection[];
}

export interface Rejection {
  map: string | null;
  playerId: string | null; // null = the whole map block was dropped
  agent: string | null;
  side: string | null;
  reason: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isSide = (v: unknown): v is Side => v === "attack" || v === "defense";

function parseAbility(raw: unknown, eligible: number, coMin: number): AggregateAbility | string {
  if (!isObj(raw)) return "ability is not an object";
  const { key, slot, casts, rounds_with_cast: rounds, areas, co } = raw;
  if (!isStr(key) || !isStr(slot)) return "ability key or slot missing";
  if (raw.name !== undefined && !isStr(raw.name)) return `${key}: blank or non-text name`;
  const name = raw.name === undefined ? null : (raw.name as string).trim();
  let areasDropped: number | null = null;
  if (raw.areas_dropped !== undefined) {
    if (!isCount(raw.areas_dropped)) return `${key}: areas_dropped is not a valid count`;
    areasDropped = raw.areas_dropped;
  }
  let coDropped: number | null = null;
  if (raw.co_dropped !== undefined) {
    if (!isCount(raw.co_dropped)) return `${key}: co_dropped is not a valid count`;
    coDropped = raw.co_dropped;
  }
  if (!isCount(casts) || !isCount(rounds)) return `${key}: casts or rounds_with_cast is not a valid count`;
  if (rounds > casts) return `${key}: rounds_with_cast exceeds casts`;
  if (rounds > eligible) return `${key}: rounds_with_cast exceeds eligible_rounds`;
  if (!Array.isArray(areas) || !Array.isArray(co)) return `${key}: areas or co is not a list`;
  const outAreas: AreaCount[] = [];
  const seenAreas = new Set<string>();
  let areaCastSum = 0;
  for (const a of areas) {
    if (!Array.isArray(a) || a.length !== 3) return `${key}: bad area tuple`;
    const area = normalizeArea(a[0]);
    if (area === null || !isCount(a[1]) || !isCount(a[2])) return `${key}: bad area values`;
    if (a[2] > a[1] || a[2] > rounds || a[1] > casts) return `${key}: area counts exceed casts or rounds`;
    if (seenAreas.has(area)) return `${key}: duplicate area ${area}`;
    seenAreas.add(area);
    areaCastSum += a[1];
    outAreas.push({ area, casts: a[1], rounds: a[2] });
  }
  if (areaCastSum > casts) return `${key}: area casts add up to more than casts`;
  const outCo: CoCount[] = [];
  const seenCo = new Set<string>();
  for (const c of co) {
    if (!Array.isArray(c) || (c.length !== 3 && c.length !== 4)) return `${key}: bad co tuple`;
    const area = normalizeArea(c[0]);
    const w = c[1];
    if (area === null || !isCount(w) || w >= WINDOWS.length || !isCount(c[2])) return `${key}: bad co values`;
    if (c[2] < coMin || c[2] > rounds) return `${key}: co rounds outside [co_min_rounds, rounds_with_cast]`;
    const id = `${area}|${w}`;
    if (seenCo.has(id)) return `${key}: duplicate co entry`;
    seenCo.add(id);
    let games: number | null = null;
    if (c.length === 4) {
      if (!isCount(c[3]) || c[3] < 1 || c[3] > c[2]) return `${key}: games outside [1, rounds]`;
      games = c[3];
    }
    outCo.push({ area, window: w, rounds: c[2], games });
  }
  let outsideWindow: AggregateAbility["outsideWindow"] = null;
  if (raw.outside_window !== undefined) {
    const o = raw.outside_window;
    if (!Array.isArray(o) || o.length !== 2 || !isCount(o[0]) || !isCount(o[1])) return `${key}: bad outside_window`;
    if (o[0] > casts || o[1] > rounds || o[1] > o[0]) return `${key}: outside_window exceeds casts or rounds`;
    outsideWindow = { casts: o[0], rounds: o[1] };
  }
  return { key: normalizeKey(key), name, slot, casts, roundsWithCast: rounds, areas: outAreas, co: outCo, outsideWindow, coDropped, areasDropped };
}

/**
 * Validate a parsed JSON value. Returns null when the file as a whole cannot be trusted (wrong kind or
 * version, bad team id); otherwise a file in which every invalid or ambiguous row was dropped.
 */
const ASOF_KEYS = ["schema", "target_series_id", "cutoff_utc", "cutoff_source", "scope", "included_series", "included_games", "fingerprint"];

function parseContext(v: unknown): TeamContext | null | undefined {
  // undefined = malformed; null = none
  if (v === null || v === undefined) return null;
  if (!isObj(v) || Object.keys(v).some((k) => !["last_series_id", "last_lineup", "pool_maps", "stage"].includes(k))) return undefined;
  const list = (x: unknown): string[] | undefined =>
    Array.isArray(x) && x.length > 0 && x.every(isStr) && new Set(x).size === x.length ? [...(x as string[])] : undefined;
  const lineup = list(v.last_lineup);
  const pool = list(v.pool_maps);
  if (!isStr(v.last_series_id) || !lineup || !pool) return undefined;
  if (v.stage !== undefined && v.stage !== null && !isStr(v.stage)) return undefined;
  return { lastSeriesId: v.last_series_id, lastLineup: lineup, poolMaps: pool, stage: typeof v.stage === "string" ? v.stage : null };
}

function parseAsOf(v: unknown): AsOf | null | "missing" | undefined {
  // undefined = malformed; null = explicit full season; "missing" = key absent
  if (v === null) return null;
  if (v === undefined) return "missing";
  if (!isObj(v) || v.schema !== 1) return undefined;
  if (Object.keys(v).some((k) => !ASOF_KEYS.includes(k))) return undefined;
  const scope = v.scope;
  if (isObj(scope) && Object.keys(scope).some((k) => k !== "leagues" && k !== "season")) return undefined;
  if (!isStr(v.target_series_id) || !isIsoUtc(v.cutoff_utc)) return undefined;
  if (v.cutoff_source !== "scheduled_start" && v.cutoff_source !== "first_game_started_at") return undefined;
  if (!isObj(scope) || !Array.isArray(scope.leagues) || scope.leagues.length === 0 || !scope.leagues.every(isStr)) return undefined;
  if (typeof scope.season !== "number" || !Number.isInteger(scope.season) || scope.season < 2000 || scope.season > 2100) return undefined;
  if (!isCount(v.included_series) || !isCount(v.included_games)) return undefined;
  if (v.included_series === 0 ? v.included_games !== 0 : v.included_games < v.included_series) return undefined; // every series has 1+ games
  if (typeof v.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(v.fingerprint)) return undefined;
  return {
    targetSeriesId: v.target_series_id,
    cutoffUtc: v.cutoff_utc,
    cutoffSource: v.cutoff_source,
    scope: { leagues: [...(scope.leagues as string[])], season: scope.season },
    includedSeries: v.included_series,
    includedGames: v.included_games,
    fingerprint: v.fingerprint,
  };
}

export function parseReminderAggregates(raw: unknown): ReminderAggregates | null {
  if (!isObj(raw) || raw.kind !== AGGREGATE_KIND || raw.schema_version !== AGGREGATE_VERSION) return null;
  if (!isStr(raw.team_id) || !isCount(raw.co_min_rounds) || !Array.isArray(raw.maps)) return null;
  const asOf = parseAsOf(raw.as_of);
  if (asOf === undefined) return null; // a malformed as_of means we cannot tell which data this is
  const context = parseContext(raw.team_context);
  if (context === undefined) return null; // a malformed context means we cannot tell who may be offered
  const rejected: Rejection[] = [];
  const coMin = raw.co_min_rounds;
  const maps: AggregateMap[] = [];
  const seenMaps = new Set<string>();
  const dupMaps = new Set<string>(); // a repeated map name is ambiguous: every copy is dropped
  for (const rm of raw.maps) {
    if (!isObj(rm) || !isStr(rm.map) || !Array.isArray(rm.players)) {
      rejected.push({ map: isObj(rm) && typeof rm.map === "string" ? rm.map : null, playerId: null, agent: null, side: null, reason: "bad map block" });
      continue;
    }
    if (seenMaps.has(rm.map)) {
      if (!dupMaps.has(rm.map)) rejected.push({ map: rm.map, playerId: null, agent: null, side: null, reason: "duplicate map" });
      dupMaps.add(rm.map);
      continue;
    }
    seenMaps.add(rm.map);
    const tally = new Map<string, number>();
    for (const p of rm.players) {
      if (isObj(p)) tally.set(`${p.player_id}|${p.agent}|${p.side}`, (tally.get(`${p.player_id}|${p.agent}|${p.side}`) ?? 0) + 1);
    }
    const players: AggregatePlayer[] = [];
    for (const p of rm.players) {
      if (!isObj(p) || !isStr(p.player_id) || !isStr(p.agent) || !isSide(p.side) || !isCount(p.eligible_rounds) || !Array.isArray(p.abilities)) {
        rejected.push({
          map: rm.map,
          playerId: isObj(p) && typeof p.player_id === "string" ? p.player_id : null,
          agent: isObj(p) && typeof p.agent === "string" ? p.agent : null,
          side: isObj(p) && typeof p.side === "string" ? p.side : null,
          reason: "bad player row",
        });
        continue;
      }
      if ((tally.get(`${p.player_id}|${p.agent}|${p.side}`) ?? 0) > 1) {
        rejected.push({ map: rm.map, playerId: p.player_id, agent: p.agent, side: p.side, reason: "duplicate player/agent/side" });
        continue;
      }
      const abilities: AggregateAbility[] = [];
      const keyCount = new Map<string, number>();
      for (const a of p.abilities) {
        if (isObj(a) && typeof a.key === "string") keyCount.set(normalizeKey(a.key), (keyCount.get(normalizeKey(a.key)) ?? 0) + 1);
      }
      for (const a of p.abilities) {
        const r = parseAbility(a, p.eligible_rounds, coMin);
        const who = { map: rm.map, playerId: p.player_id, agent: p.agent, side: p.side };
        if (typeof r === "string") rejected.push({ ...who, reason: r });
        else if ((keyCount.get(r.key) ?? 0) > 1) rejected.push({ ...who, reason: `duplicate ability ${r.key}` });
        else abilities.push(r);
      }
      players.push({ playerId: p.player_id, agent: p.agent, side: p.side, eligibleRounds: p.eligible_rounds, abilities });
    }
    maps.push({ map: rm.map, players });
  }
  return { teamId: raw.team_id, coMinRounds: coMin, asOf, context, maps: maps.filter((m) => !dupMaps.has(m.map)), rejected };
}

/** Load a team's aggregates; any failure (missing file, bad JSON, bad shape) means "no aggregates". */
export async function loadReminderAggregates(baseUrl: string, teamId: string): Promise<ReminderAggregates | null> {
  try {
    const res = await fetch(`${baseUrl}/reminders/${encodeURIComponent(teamId)}.json`);
    if (!res.ok) return null;
    const parsed = parseReminderAggregates(await res.json());
    return parsed && parsed.teamId === teamId ? parsed : null;
  } catch {
    return null;
  }
}
