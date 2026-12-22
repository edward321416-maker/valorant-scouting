// Types for the as-of match-prep snapshot and helpers that turn its numbers into plain words.
// Every number on the page comes from the files; none is written here (thresholds come from each file's config).
import type { Side } from "../types";
import { title } from "../data";

export interface TeamSide {
  maps: number;
  wins: number;
  losses: number;
  rounds_won: number;
  rounds_played: number;
  round_rate: number | null;
  last_played: string | null;
}
export interface VetoSide {
  vetoes_seen: number;
  banned: number;
  picked: number;
  ban_habit: string;
}
export interface Reason {
  code: string;
  [k: string]: unknown;
}
export type MapClass = "pick" | "ban" | "practice" | "hold";
export interface PrepMap {
  map: string;
  class: MapClass;
  tags: string[];
  fragile: boolean;
  gap: number | null;
  us: TeamSide;
  them: TeamSide;
  veto_this_stage: { stage: string; us: VetoSide; them: VetoSide };
  reasons: Reason[];
}
export interface OrderItem {
  map: string;
  rank?: number;
}
export interface MatchPrep {
  as_of: { target_series_id?: string; cutoff_utc: string; included_series: number; scope: { leagues: string[]; season: number } };
  teams: { us: { team_id: string; name: string; total_maps_before_cutoff: number }; them: { team_id: string; name: string; total_maps_before_cutoff: number } };
  config: Record<string, number>;
  pool: { status: string; stage: string; maps: string[] };
  maps: PrepMap[];
  orders: {
    pick_order: OrderItem[];
    fallback_pick: OrderItem | null;
    ban_order: OrderItem[];
    practice_order: OrderItem[];
    likely_banned: OrderItem[];
    our_usual_bans: OrderItem[];
  };
}

export interface Evidence {
  date: string;
  opponent: string;
  game_number: number;
  rounds: number[];
  eligible_rounds: number;
}
export type Kind = "own" | "mixed" | "unknown" | "common";
export interface Habit {
  player: { id: string; name: string };
  agent: string;
  map: string;
  side: Side;
  ability: { key: string; slot: string; name: string };
  area: string;
  window: { index: number; label: string; from_s?: number; to_s?: number };
  rounds_seen: number;
  eligible_rounds: number;
  rate: number;
  games: number;
  last_seen: string;
  kind: Kind;
  others: { games: number; used: number } | null;
  evidence: Evidence[];
  spot: { u: number; v: number } | null;
}
export interface Candidates {
  team_id: string;
  filter: { minGames: number; minRate: number; minEligible: number };
  context: { stage: string; pool_maps: string[] };
  candidates: Habit[];
  near_misses: Habit[];
}
export interface MatchOutcome {
  series_score: Record<string, number>;
  veto: { actions: { action: string; team_id: string | null; map: string }[] };
  maps: { game_number: number; map: string; team1_id: string; team1_score: number; team2_id: string; team2_score: number }[];
}
export interface OutcomeRow {
  list: "candidates" | "near_misses";
  player: { id: string; name: string };
  agent: string;
  map: string;
  side: Side;
  ability: { key: string; name: string };
  area: string;
  window: { index: number };
  old_rate: number;
  result: string;
  new_rounds?: number;
  new_eligible?: number;
  in_25pct?: boolean;
}

export interface PrepData {
  prep: MatchPrep;
  cands: Candidates;
  outcome: MatchOutcome;
  remOutcome: { rows: OutcomeRow[] };
}

async function getJson<T>(name: string): Promise<T> {
  const res = await fetch(`/prep-data/${name}`);
  if (!res.ok) throw new Error(`${res.status}: ${name}. Start the page with PREP_DATA_DIR set to the as-of folder.`);
  return res.json() as Promise<T>;
}

export async function loadPrep(): Promise<PrepData> {
  const [prep, cands, outcome, remOutcome] = await Promise.all([
    getJson<MatchPrep>("match_prep.json"),
    getJson<Candidates>("reminder_candidates.json"),
    getJson<MatchOutcome>("match_outcome.json"),
    getJson<{ rows: OutcomeRow[] }>("reminder_outcome.json"),
  ]);
  return { prep, cands, outcome, remOutcome };
}

// ---------- words ----------

export const C9_PLAYERS = ["OXY", "v1c", "Xeppaa", "neT", "mitch"] as const;

export const CLASS_LABEL: Record<MapClass, string> = { pick: "Pick", ban: "Ban", practice: "Practice", hold: "Not enough data" };

export const pctOf = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);
export const mapName = (m: string) => title(m);

/** "ALARMBOT" -> "Alarmbot", "TURRET" -> "Turret"; names with a slash (ZERO/POINT) stay as they are. */
export function abilityName(n: string): string {
  if (n.includes("/") || n !== n.toUpperCase()) return n;
  return n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}
/** "MIBR (1)" -> "MIBR": the number only tells same-named teams apart in the data. */
export const teamName = (n: string) => n.replace(/\s*\(\d+\)$/, "");

const PT = "America/Los_Angeles";
/** "Aug 1, 2025" in Pacific Time. */
export function ptDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: PT });
}
/** "Fri, Aug 1, 5:15 PM" in Pacific Time (no "PT": the caller says it once per place). */
export function ptDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: PT });
}

export const isThin = (m: PrepMap) => m.tags.includes("thin_evidence");

export const WINDOW_SETUP = 4;
export const isSetup = (h: { window: { index: number } }) => h.window.index === WINDOW_SETUP;
export type Win = "setup" | "early";
export const winOf = (h: { window: { index: number } }): Win => (isSetup(h) ? "setup" : "early");

/** "First 20 seconds", with the length taken from the data. */
export function earlyLabel(d: PrepData): string {
  const w = d.cands.candidates.find((h) => !isSetup(h))?.window;
  return w?.to_s !== undefined ? `First ${w.to_s - (w.from_s ?? 0)} seconds` : "Early in the round";
}
export const winLabel = (w: Win, d: PrepData) => (w === "setup" ? "Before the round" : earlyLabel(d));

export function habitId(h: { player: { id: string }; map: string; side: Side; ability: { key: string }; area: string; window: { index: number } }) {
  return `${h.player.id}|${h.map}|${h.side}|${h.ability.key}|${h.area}|${h.window.index}`;
}

/** How particular the habit is to this player. */
export function kindWords(h: Habit): string {
  const agent = title(h.agent);
  const o = h.others;
  if (!o) return "No comparison with other teams.";
  if (h.kind === "own") return `Other ${agent}s did this in ${o.used} of ${o.games} games.`;
  if (h.kind === "mixed") return `Some other ${agent}s do this too (${o.used} of ${o.games} games).`;
  if (h.kind === "common") return `Most ${agent}s do this (${o.used} of ${o.games} games).`;
  return `Too few other ${agent} games to compare (${o.used} of ${o.games}).`;
}
export const KIND_LABEL: Record<Kind, string> = { own: "Their own", mixed: "Partly theirs", unknown: "Can't compare", common: "Common" };
export const KIND_ORDER: Kind[] = ["own", "mixed", "unknown", "common"];

export const howOften = (h: Habit) => `${h.rounds_seen} of ${h.eligible_rounds} rounds, ${h.games} games`;

export const sideWords = (s: Side, them: string) => (s === "attack" ? `${them} attacking` : `${them} defending`);

/** Habits for one map, side and time, own ones first, then by how often. */
export function habitsFor(d: PrepData, map: string, side: Side, win: Win): Habit[] {
  return d.cands.candidates
    .filter((h) => h.map === map && h.side === side && winOf(h) === win)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.rate - a.rate || b.games - a.games);
}

/** One sentence: why this map is in its group. Thresholds come from the file's config. */
export function classWhy(m: PrepMap, d: PrepData): string {
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const cfg = d.prep.config;
  if (m.class === "hold") {
    return `${us} has ${m.us.maps} ${m.us.maps === 1 ? "map" : "maps"} here and ${them} ${m.them.maps}: comparing needs at least ${cfg.min_maps_for_class} each.`;
  }
  const g = Math.round(Math.abs(m.gap ?? 0) * 100);
  const rates = `${us} won ${pctOf(m.us.round_rate)} of rounds here, ${them} ${pctOf(m.them.round_rate)}`;
  if (m.class === "pick") return `${rates}: ${us} is ahead by ${g} points.`;
  if (m.class === "ban") return `${rates}: ${us} is behind by ${g} points.`;
  return `${rates}: the two teams are close, so it is worth practicing.`;
}

/** Extra notes on how sure the group is. */
export function classCaveats(m: PrepMap, d: PrepData): string[] {
  const cfg = d.prep.config;
  const out: string[] = [];
  if (isThin(m)) out.push(`Thin evidence: ${d.prep.teams.us.name} ${m.us.maps} and ${d.prep.teams.them.name} ${m.them.maps} maps here.`);
  if (m.fragile) out.push(`One more ${cfg.fragile_sim_win_rounds}–${cfg.fragile_sim_loss_rounds} map would move it to another group.`);
  return out;
}

/** A map with no habits says why, with the real numbers. */
export function noHabitsWhy(m: PrepMap, d: PrepData): string {
  const them = d.prep.teams.them.name;
  const f = d.cands.filter;
  const near = d.cands.near_misses.filter((h) => h.map === m.map).length;
  const played = `${them} played ${m.them.maps} ${m.them.maps === 1 ? "map" : "maps"} on ${mapName(m.map)} before this match`;
  if (m.them.maps < f.minGames) return `${played}, and a habit needs at least ${f.minGames} games.`;
  return `${played}, but no setup came back in ${Math.round(f.minRate * 100)}% of the rounds over ${f.minGames} games${near ? ` (${near} came close)` : ""}.`;
}
