// Types for the as-of match-prep snapshot and helpers that turn its numbers into plain words.
// Every number on the page comes from the files; none is written here (thresholds come from each file's config).
import type { Side } from "../types";
import { title } from "../data";
import { WINDOW_SETUP, winName, winOf, type Win } from "./windows";
import { groupOfMap } from "./groups";
import { planItem } from "./plan";
import { compareWords } from "./rates";
import { readMatchScenes, type MatchScenes } from "./scenes";
import { readMatchStarts, type MatchStarts } from "./starts";
import { LoadError } from "./loadState";
import { cleanNames } from "./names";
export { otherTeamWords, teamName } from "./names";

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
  /** In practice_order: "hold_opponent_picked" for a map with little data that is there because the opponent picked it. */
  bucket?: string;
}
export interface LeftOutVeto {
  series_id: string;
  status: "missing" | "unexpected" | "partial";
  reason: string | null;
}
export interface LeftOutGame {
  game_id: string;
  series_id: string;
  map: string;
  reason: "repeated_game_id" | "no_score" | "no_winner" | "no_map" | string;
}
export interface TeamInfo {
  team_id: string;
  name: string;
  total_maps_before_cutoff: number;
  vetoes_left_out?: LeftOutVeto[];
  games_left_out?: LeftOutGame[];
}
export interface MatchPrep {
  as_of: { target_series_id?: string; cutoff_utc: string; included_series: number; scope: { leagues: string[]; season: number } };
  teams: { us: TeamInfo; them: TeamInfo };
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
  series_id: string;
  date: string;
  opponent: string;
  game_number: number;
  rounds: number[];
  eligible_rounds: number;
  /** Only on a game the player played for another team than the one scouted (a transfer). */
  team?: { id: string; name: string | null };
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
  /** Null when the opponent has no series before the cutoff. */
  context: { stage: string; pool_maps: string[] } | null;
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
  /** Where the evidence rounds are in the recordings (match_scenes.json). Null when the page has no such file. */
  scenes: MatchScenes | null;
  /** Where the teammates stood when each evidence round started (match_starts.json). Null when the page has no such file. */
  starts: MatchStarts | null;
}

/** Next to the page, like the team app's data (data.ts). */
export const fileUrl = (name: string) => `${import.meta.env.BASE_URL}prep-data/${name}`;

async function getJson<T>(name: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(fileUrl(name));
  } catch {
    throw new LoadError(name, null, "network");
  }
  if (!res.ok) throw new LoadError(name, res.status, "status");
  try {
    return (await res.json()) as T;
  } catch {
    throw new LoadError(name, res.status, "unreadable");
  }
}

/** Optional files: without them the page works as before. Read later against the match they are for. */
async function getOptional(name: string): Promise<unknown> {
  try {
    const res = await fetch(fileUrl(name));
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** One match's files (`series` is its folder), with the team names cleaned once (see cleanNames). */
export async function loadPrep(series: string): Promise<PrepData> {
  const [prep, cands, outcome, remOutcome, scenes, starts] = await Promise.all([
    getJson<MatchPrep>(`${series}/match_prep.json`),
    getJson<Candidates>(`${series}/reminder_candidates.json`),
    getJson<MatchOutcome>(`${series}/match_outcome.json`),
    getJson<{ rows: OutcomeRow[] }>(`${series}/reminder_outcome.json`),
    getOptional(`${series}/match_scenes.json`),
    getOptional(`${series}/match_starts.json`),
  ]);
  const target = prep.as_of.target_series_id;
  return cleanNames({ prep, cands, outcome, remOutcome, scenes: readMatchScenes(scenes, target), starts: readMatchStarts(starts, target) });
}

// ---------- words ----------

export const C9_PLAYERS = ["OXY", "v1c", "Xeppaa", "neT", "mitch"] as const;

/** The map's tag, the same words and color as its card (planOrder): "Pick 2", "Practice 1", "No plan". */
export function mapTag(m: PrepMap, d: PrepData): { cls: string; label: string } {
  const it = planItem(d.prep, m.map);
  return it ? { cls: it.cls, label: it.tag } : { cls: "hold", label: "" };
}

export { pctOf } from "./rates";
export const mapName = (m: string) => title(m);

/** "ALARMBOT" -> "Alarmbot", "TURRET" -> "Turret"; names with a slash (ZERO/POINT) stay as they are. */
export function abilityName(n: string): string {
  if (n.includes("/") || n !== n.toUpperCase()) return n;
  return n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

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

/** "VCT Americas - Stage 2 2025": the match's own league, stage and season (not the stage the opponent last played in). */
export const stageLabel = (d: PrepData) => `${d.prep.as_of.scope.leagues.join(", ")} - ${d.prep.pool.stage} ${d.prep.as_of.scope.season}`;

export { WINDOW_SETUP, winOf, type Win };
export const isSetup = (h: { window: { index: number } }) => h.window.index === WINDOW_SETUP;
export const winLabel = (w: Win) => winName(w);

export { habitId, howOften } from "./noteSync";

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


export const sideWords = (s: Side, them: string) => (s === "attack" ? `${them} attacking` : `${them} defending`);

/** Habits for one map, side and time, own ones first, then by how often. */
export function habitsFor(d: PrepData, map: string, side: Side, win: Win): Habit[] {
  return d.cands.candidates
    .filter((h) => h.map === map && h.side === side && winOf(h) === win)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.rate - a.rate || b.games - a.games);
}

const ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const ordinal = (n: number) => ORDINAL[n - 1] ?? `number ${n}`;

/**
 * One sentence: why this map is in its group (the group of its tag). Thresholds come from the file's config. With an
 * unknown pool there is no plan, so it only compares the two teams and gives no advice.
 */
export function classWhy(m: PrepMap, d: PrepData): string {
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const cfg = d.prep.config;
  const group = groupOfMap(d.prep, m.map);
  // The gap in words is the difference of the two percentages shown next to it; a rate that is not known is said in
  // words (./rates.ts). "Less than a point" only on a pick or ban map; elsewhere equal rates are "close".
  const firm = group === "pick" || group === "ban";
  const words = (lean: "ahead" | "behind" | "close" | "none", then?: string) =>
    compareWords(us, m.us.round_rate, them, m.them.round_rate, lean, { firm, then, exact: m.gap });
  const thin = `${us} has ${m.us.maps} ${m.us.maps === 1 ? "map" : "maps"} here and ${them} ${m.them.maps}: comparing needs at least ${cfg.min_maps_for_class} each.`;
  const compare = m.class === "hold" ? thin : words(m.class === "pick" ? "ahead" : m.class === "ban" ? "behind" : "close");
  if (group === "no_recommendation") return compare;
  if (group === "our_usual_bans") {
    const v = m.veto_this_stage.us;
    return `${us} banned this map in ${v.banned} of its ${v.vetoes_seen} vetoes this stage, so it is not suggested. ${words("none")}`;
  }
  if (group === "practice") {
    const item = d.prep.orders.practice_order.find((x) => x.map === m.map) as (OrderItem & { reasons?: Reason[] }) | undefined;
    if (item?.bucket === "hold_opponent_picked") {
      const v = m.veto_this_stage.them;
      return `In Practice because ${them} picked it in ${v.picked} of its ${v.vetoes_seen} ${v.vetoes_seen === 1 ? "veto" : "vetoes"} this stage. ${thin}`;
    }
    const over = item?.reasons?.find((r) => r.code === "ban_beyond_first_two");
    if (m.class === "ban" && (item?.bucket === "ban_overflow" || over)) {
      const rank = typeof over?.ban_rank === "number" ? over.ban_rank : d.prep.orders.ban_order.findIndex((x) => x.map === m.map) + 1;
      return `${words("behind")} It is ${rank > 0 ? `${ordinal(rank)} on the ban list` : "on the ban list"} and a team bans two maps, so practice it too.`;
    }
    if (m.class === "practice") return words("close", ", so it is worth practicing");
  }
  return compare;
}

/** Extra notes on how sure the group is. */
export function classCaveats(m: PrepMap, d: PrepData): string[] {
  const cfg = d.prep.config;
  const out: string[] = [];
  const group = groupOfMap(d.prep, m.map);
  if (isThin(m)) out.push(`Thin evidence: ${d.prep.teams.us.name} ${m.us.maps} and ${d.prep.teams.them.name} ${m.them.maps} maps here.`);
  // A map Cloud9 usually bans is not suggested, and an unknown pool has no groups, so how close it is to another group
  // does not matter there.
  if (m.fragile && group !== "our_usual_bans" && group !== "no_recommendation") out.push(`One more ${cfg.fragile_sim_win_rounds}–${cfg.fragile_sim_loss_rounds} map would move it to another group.`);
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

const listWords = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
const VETO_WHY: Record<string, string> = { missing: "is missing", unexpected: "contradicts itself", partial: "stops before every ban is known" };
const GAME_WHY: Record<string, string> = { no_score: "has no score", no_winner: "has no winner", no_map: "has no map", repeated_game_id: "repeats another map" };

/** "Not counted: 2 NRG vetoes and 1 Cloud9 veto, because the record is missing or contradicts itself." Null when nothing was left out. */
export function leftOutNote(d: PrepData): string | null {
  const { us, them } = d.prep.teams;
  const part = (kind: "vetoes_left_out" | "games_left_out", one: string, many: string, why: Record<string, string>, key: (x: LeftOutVeto | LeftOutGame) => string) => {
    const counts = [them, us].map((t) => ({ t, xs: (t[kind] ?? []) as (LeftOutVeto | LeftOutGame)[] })).filter((x) => x.xs.length > 0);
    if (!counts.length) return null;
    const who = counts.map(({ t, xs }) => `${xs.length} ${t.name} ${xs.length === 1 ? one : many}`).join(" and ");
    const reasons = [...new Set(counts.flatMap(({ xs }) => xs.map((x) => why[key(x)] ?? "is incomplete")))];
    return `Not counted: ${who}, because the record ${listWords(reasons)}.`;
  };
  const notes = [
    part("vetoes_left_out", "veto", "vetoes", VETO_WHY, (x) => (x as LeftOutVeto).status),
    part("games_left_out", "map", "maps", GAME_WHY, (x) => (x as LeftOutGame).reason),
  ].filter((x): x is string => !!x);
  return notes.length ? notes.join(" ") : null;
}
