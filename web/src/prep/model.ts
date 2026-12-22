// Types for the as-of match-prep snapshot and small helpers that turn its numbers into plain words.
// Nothing here computes a new statistic: every number shown comes straight from the files.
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
  head_to_head: { maps: number; us_wins: number; them_wins: number };
  veto_this_stage: { stage: string; us: VetoSide; them: VetoSide };
  reasons: Reason[];
}
interface OrderItem {
  map: string;
  rank?: number;
  us_banned?: number;
  us_vetoes_seen?: number;
  them_banned?: number;
  them_vetoes_seen?: number;
}
export interface MatchPrep {
  as_of: { cutoff_utc: string; included_series: number; included_games: number; scope: { leagues: string[]; season: number } };
  teams: { us: { team_id: string; name: string; total_maps_before_cutoff: number }; them: { team_id: string; name: string; total_maps_before_cutoff: number } };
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
  window: { index: number; label: string };
  rounds_seen: number;
  eligible_rounds: number;
  games: number;
  last_seen: string;
  kind: Kind;
  others: { games: number; used: number } | null;
  evidence: Evidence[];
  spot: { u: number; v: number } | null;
  fails?: string[];
}
export interface Candidates {
  team_id: string;
  context: { stage: string; pool_maps: string[] };
  candidates: Habit[];
  near_misses: Habit[];
}
export interface MatchOutcome {
  series_score: Record<string, number>;
  veto: { actions: { action: string; team_id: string | null; map: string }[] };
  maps: { game_number: number; map: string; team1_id: string; team1_score: number; team2_id: string; team2_score: number; winner_team_id: string }[];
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
  old_games: number;
  result: string;
  new_rounds?: number;
  new_eligible?: number;
  in_25pct?: boolean;
}
export interface ReminderOutcome {
  rows: OutcomeRow[];
}

export interface PrepData {
  prep: MatchPrep;
  cands: Candidates;
  outcome: MatchOutcome;
  remOutcome: ReminderOutcome;
}

async function getJson<T>(name: string): Promise<T> {
  const res = await fetch(`/prep-data/${name}`);
  if (!res.ok) throw new Error(`${res.status}: ${name}. Start the page with PREP_DATA_DIR set (see web/README or the report).`);
  return res.json() as Promise<T>;
}

export async function loadPrep(): Promise<PrepData> {
  const [prep, cands, outcome, remOutcome] = await Promise.all([
    getJson<MatchPrep>("match_prep.json"),
    getJson<Candidates>("reminder_candidates.json"),
    getJson<MatchOutcome>("match_outcome.json"),
    getJson<ReminderOutcome>("reminder_outcome.json"),
  ]);
  return { prep, cands, outcome, remOutcome };
}

// ---------- words ----------

export const C9_PLAYERS = ["OXY", "v1c", "Xeppaa", "neT", "mitch"] as const;

export const CLASS_LABEL: Record<MapClass, string> = { pick: "Pick", ban: "Ban", practice: "Practice", hold: "Not enough data" };
export const CLASS_ORDER: MapClass[] = ["pick", "practice", "ban", "hold"];

export const pctOf = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

export function fmtDate(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
export function fmtShortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export const isThin = (m: PrepMap) => m.tags.includes("thin_evidence");

/** "NRG banned it in 4 of 6" (this stage's vetoes). */
export function banWords(team: string, v: VetoSide): string {
  return `${team} banned it in ${v.banned} of ${v.vetoes_seen}`;
}

/** One plain sentence for why the map has its class. */
export function classWhy(m: PrepMap, us: string, them: string): string {
  if (m.class === "hold") {
    const r = m.reasons.find((x) => x.code === "insufficient_maps");
    return r ? `${us} has ${r.us_maps} maps here, ${them} ${r.them_maps}: at least ${r.min_maps} each are needed to compare.` : "Too few maps to compare.";
  }
  const g = Math.round((m.gap ?? 0) * 100);
  if (m.class === "pick") return `${us} wins ${pctOf(m.us.round_rate)} of rounds here, ${them} ${pctOf(m.them.round_rate)}: ${us} ahead by ${g} points.`;
  if (m.class === "ban") return `${us} wins ${pctOf(m.us.round_rate)} of rounds here, ${them} ${pctOf(m.them.round_rate)}: ${us} behind by ${-g} points.`;
  return `${us} ${pctOf(m.us.round_rate)}, ${them} ${pctOf(m.them.round_rate)}: within 5 points, so it is likely to be played and worth practising.`;
}

export const WINDOW_SETUP = 4;
export const isSetup = (h: { window: { index: number } }) => h.window.index === WINDOW_SETUP;
export const windowWords = (h: { window: { index: number } }) => (isSetup(h) ? "Set up before the round" : "First 20 seconds");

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
