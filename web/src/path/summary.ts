// Per-map games and rate plus optional opponent composition and optional attack/defense rounds. Legacy cells remain valid.
// Only the catalog keys of a unique most-used set, or "tie", are accepted. No per-game records.
//
// No identifiers, cutoff, dates, team or player names. The envelope is
// `{ schema_version, kind, us: { maps }, them: { maps } }` and the maps are the cells. Which match it belongs to is decided by
// the ADDRESS the caller asked for (the chosen context's key), never by the body; the store keeps every answer under the key it
// was asked for. What that address is in a public deployment is the owner's decision (a new public identifier is not invented
// here): see docs in the plan, section 7.
//
// Strict: every object has exactly the fields listed; an extra field, at any depth, an array or object where a number is
// expected, a rate without its count, a count without its rate, a negative, fractional or impossible value, or a map the chosen
// context does not have makes the whole file unreadable (one failed load, as in spec 5.11). Map names are compared in lower
// case; two names that differ only in case make the file unreadable (no guess which one is meant).
import { canonical, validAgents, validComposition, type AgentGames, type Composition } from "./coachComposition.ts";
import { LoadError } from "../prep/loadState.ts";
import { MAX_GAMES, roundsFit } from "./roundRules.ts";

/** Provisional fixture name; `<key>/` + this is the only file the summary path asks for. */
export const SUMMARY_FILE = "match_record_summary.json";

/** Rounds a team played and won on one side. */
export interface SideRoundCount {
  played: number;
  won: number;
}

/** Attack and defense rounds of exactly the games behind `games` and `rate` (overtime rounds included, on the side played).
 *  Absent when the producer could not count every one of those games; never present on a map without games. */
export interface SideRounds {
  attack: SideRoundCount;
  defense: SideRoundCount;
}

export interface SideSummary {
  composition?: Composition;
  rounds?: SideRounds;
  /** Opponent only: in how many of the counted games each agent was used on this map. Absent when the producer could not
   *  count every one of those games; never present on a map without games or on our side. */
  agents?: AgentGames;
  /** Games counted in the rate (games of the last confirmed five on this map, as the producer decides; not decided here). */
  games: number;
  /** Whole percent of maps won, 0 to 100; null exactly when `games` is 0. Never made up for a map without games. */
  rate: number | null;
}

export interface RecordSummary {
  schema_version: 1;
  kind: "match_record_summary";
  us: { maps: Record<string, SideSummary> };
  them: { maps: Record<string, SideSummary> };
}

/** What the reader needs of the chosen context: its maps. No id, no cutoff. */
export interface SummaryFor {
  maps: { map: string }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const only = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));

const roundCount = (v: unknown): v is SideRoundCount =>
  isObj(v) && only(v, ["played", "won"]) && typeof v.played === "number" && typeof v.won === "number" &&
  Number.isInteger(v.played) && Number.isInteger(v.won) && v.won >= 0 && v.won <= v.played;

/** `rounds` of a cell with `games` games and `rate`: exact shape, whole counts, won <= played, never on a map without games,
 *  and the round rules shared with the writer and the release check (roundRules.ts). */
function validRounds(v: unknown, games: number, rate: unknown): v is SideRounds {
  if (games <= 0 || !isObj(v) || !only(v, ["attack", "defense"]) || !roundCount(v.attack) || !roundCount(v.defense)) return false;
  return typeof rate === "number" && roundsFit({ attack: v.attack, defense: v.defense }, games, rate);
}

function cell(v: unknown, allowComposition: boolean): v is SideSummary {
  if (!isObj(v)) return false;
  const extra = allowComposition && Object.hasOwn(v, "composition");
  const withRounds = Object.hasOwn(v, "rounds");
  const withAgents = Object.hasOwn(v, "agents");
  if (!only(v, ["games", "rate", ...(withRounds ? ["rounds"] : []), ...(extra ? ["composition"] : []), ...(withAgents ? ["agents"] : [])])) return false;
  const { games, rate } = v;
  if (typeof games !== "number" || !Number.isInteger(games) || games < 0 || games > MAX_GAMES) return false;
  if (extra && !validComposition(v.composition, games)) return false;
  // Only the release check requires the key order (agents last, names alphabetical); refusing a whole match for it would hurt the coach and protect nobody.
  if (withAgents && !(allowComposition && validAgents(v.agents, games, v.composition, rate))) return false;
  if (withRounds && !validRounds(v.rounds, games, rate)) return false;
  if (games === 0) return rate === null;
  return typeof rate === "number" && Number.isInteger(rate) && rate >= 0 && rate <= 100
    && Math.round(Math.round(rate * games / 100) * 100 / games) === rate;
}

/** The side's cells under lower-case map names, or null when it is not a side of this context. */
function side(v: unknown, maps: ReadonlySet<string>, allowComposition = false): RecordSummary["us"] | null {
  if (!isObj(v) || !only(v, ["maps"]) || !isObj(v.maps)) return null;
  const out: Record<string, SideSummary> = {};
  for (const [name, c] of Object.entries(v.maps)) {
    const map = name.toLowerCase();
    if (!maps.has(map) || Object.hasOwn(out, map) || !cell(c, allowComposition)) return null;
    out[map] = Array.isArray(c.composition) ? { ...c, composition: canonical(c.composition)! } : c;
  }
  return { maps: out };
}

/** The summary asked for under `key`, or a LoadError("unreadable") when it is not one or has a map the context does not have. */
export function readRecordSummary(raw: unknown, key: string, ctx: SummaryFor): RecordSummary {
  const bad = () => new LoadError(`${key}/${SUMMARY_FILE}`, null, "unreadable");
  if (!isObj(raw) || !only(raw, ["schema_version", "kind", "us", "them"])) throw bad();
  if (raw.kind !== "match_record_summary" || raw.schema_version !== 1) throw bad();
  const maps = new Set(ctx.maps.map((m) => m.map.toLowerCase()));
  const us = side(raw.us, maps);
  const them = side(raw.them, maps, true);
  if (!us || !them) throw bad();
  return { schema_version: 1, kind: "match_record_summary", us, them };
}

/** One map of one side as a screen may say it. `known` is false when the file has no entry: that is "not known", never "no games";
 *  only an entry with 0 games is a counted zero. */
export function summaryOn(side: RecordSummary["us"], map: string): SideSummary & { known: boolean } {
  const c = side.maps[map.toLowerCase()];
  if (!c) return { games: 0, rate: null, known: false };
  return { ...c, known: true };
}
