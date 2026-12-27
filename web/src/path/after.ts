// After the match: which habits came back, and what became of the maps we advised. Only the After screens read this; the
// screens for the preparation learn from it that these screens exist and nothing else. Pure, so it can be tested.
//
// It says what happened and does not say that the advice was right: one map proves nothing.
import { mapGroups, type GroupPrep } from "../prep/groups.ts";
import type { Habit } from "../prep/habit.ts";
import { habitId } from "../prep/noteSync.ts";
import { vetoStatus, type VetoAction } from "../prep/veto.ts";
import { habitsOn } from "./habits.ts";
import type { MatchPath } from "./matchPath.ts";
import { agentName, listWords, mapName } from "./names.ts";
import type { AfterView } from "./route.ts";
import { mapsTitle, shelfOf, type PlanGroups, type ShelfKey } from "./shelf.ts";

/** What became of one habit in the match. */
export type Result =
  /** Seen in at least a quarter of the rounds it could have been seen in, or not. */
  | { is: "back" | "not"; rounds: number; of: number }
  /** No chance: the map was not played; the player was on another agent or not there; fewer than eight rounds to do it in. */
  | { is: "map" | "agent" | "short" };

/** A map that was played, with the rounds of both teams. */
export interface PlayedMap {
  map: string;
  us: number;
  them: number;
}

export interface After {
  /** In the order they were played. */
  played: PlayedMap[];
  /** Maps won by Cloud9 and by the opponent. */
  won: { us: number; them: number };
  /** The recorded picks and bans; empty when there are none or when they contradict the match. */
  veto: { map: string; action: "ban" | "pick" | "decider"; by: "us" | "them" | null }[];
  record: "full" | "part" | "none";
  /** By the habit's id. */
  results: Map<string, Result>;
}

/** A habit from before the match and what became of it. */
export interface Judged {
  habit: Habit;
  result: Result;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function readPlayed(v: unknown, usId: string, themId: string): PlayedMap[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((m) => {
    if (!isObj(m) || typeof m.map !== "string" || !m.map || !count(m.team1_score) || !count(m.team2_score)) return [];
    const first = m.team1_id === usId;
    if ((first ? m.team2_id : m.team1_id) !== themId || (first ? m.team1_id : m.team2_id) !== usId) return [];
    return [{ map: m.map.toLowerCase(), us: first ? m.team1_score : m.team2_score, them: first ? m.team2_score : m.team1_score }];
  });
}

/** The words of reminders/outcome.mjs in the pipeline. */
function readResult(row: Record<string, unknown>): Result | null {
  const { result } = row;
  if (result === "appeared" || result === "did not appear") {
    if (!count(row.new_rounds) || !count(row.new_eligible)) return null;
    return { is: row.in_25pct === true ? "back" : "not", rounds: row.new_rounds, of: row.new_eligible };
  }
  if (result === "map not played") return { is: "map" };
  if (typeof result !== "string" || !result.startsWith("no chance")) return null;
  return { is: /^no chance \(\d+ eligible rounds\)$/.test(result) ? "short" : "agent" };
}

const STEPS = ["ban", "pick", "decider"] as const;

/** match_outcome.json and reminder_outcome.json of this match. null: nothing is known about how it went. */
export function readAfter(outcome: unknown, rows: unknown, series: string, usId: string, themId: string): After | null {
  if (!isObj(outcome) || outcome.target_series_id !== series) return null;
  const played = readPlayed(outcome.maps, usId, themId);
  if (!played.length) return null;

  const raw = isObj(outcome.veto) && Array.isArray(outcome.veto.actions) ? outcome.veto : { actions: [] };
  const actions = (raw.actions as unknown[]).filter((a): a is VetoAction => isObj(a) && typeof a.map === "string");
  const status = vetoStatus({ format: raw.format, actions }, { seriesTeamIds: [usId, themId], playedMaps: played.map((m) => m.map) });
  const record = status === "complete" ? "full" : status === "partial" ? "part" : "none";
  const veto = record === "none" ? [] : actions.flatMap((a): After["veto"] => {
    const action = STEPS.find((s) => s === a.action);
    return action ? [{ map: a.map.toLowerCase(), action, by: action === "decider" ? null : a.team_id === usId ? "us" : "them" }] : [];
  });

  const results = new Map<string, Result>();
  if (isObj(rows) && rows.target === series && Array.isArray(rows.rows)) {
    for (const row of rows.rows) {
      if (!isObj(row) || row.list !== "candidates" || !isObj(row.player) || !isObj(row.ability) || !isObj(row.window)) continue;
      const result = readResult(row);
      if (result) results.set(habitId(row as unknown as Habit), result);
    }
  }
  const won = { us: played.filter((m) => m.us > m.them).length, them: played.filter((m) => m.them > m.us).length };
  return { played, won, veto, record, results };
}

// ---- the habits

/** Did this habit have a chance to be seen? */
export const hadChance = (r: Result): r is Extract<Result, { rounds: number }> => r.is === "back" || r.is === "not";

/** The habits with a screen of their own (`screens`, in the order of the shelf) and what became of them: first the maps
 *  that were played, in that order, then the others. */
export function judge(screens: readonly Habit[], after: After): Judged[] {
  const at = (map: string) => {
    const i = after.played.findIndex((m) => m.map === map);
    return i < 0 ? after.played.length : i;
  };
  return screens
    .flatMap((habit) => {
      const result = after.results.get(habitId(habit));
      return result ? [{ habit, result }] : [];
    })
    .sort((a, b) => at(a.habit.map) - at(b.habit.map)); // stable: within a map as on the shelf
}

const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const inWords = (n: number) => WORDS[n] ?? String(n);
const unique = (xs: readonly string[]) => [...new Set(xs)];

/** Behind "On Aug 29, ": "five of six did it again." */
export function againWords(list: readonly Judged[]): string {
  const had = list.filter((x) => hadChance(x.result));
  const back = had.filter((x) => x.result.is === "back").length;
  const n = had.length;
  if (n === 0) return "nobody had the chance.";
  if (n === 1) return `${had[0].habit.player.name} ${back ? "did it" : "did not do it"} again.`;
  if (n === 2) return `${["neither", "one of two", "both"][back]} did it again.`;
  const who = back === n ? `all ${inWords(n)}` : back === 0 ? `none of the ${inWords(n)}` : `${inWords(back)} of ${inWords(n)}`;
  return `${who} did it again.`;
}

/** More pictures than these do not fit beside each other. A match of up to five maps can have more. */
const PICTURES = 3;

/** Who had no chance and why, which maps have no picture, and what a check means. */
export function chanceLine(list: readonly Judged[]): string {
  const out: string[] = [];
  const of = (is: Result["is"]) => list.filter((x) => x.result.is === is).map((x) => x.habit);
  const names = (hs: readonly Habit[]) => listWords(unique(hs.map((h) => h.player.name)), "and");

  const maps = unique(of("map").map((h) => mapName(h.map)));
  if (maps.length) out.push(`${listWords(maps, "and")} ${maps.length === 1 ? "was" : "were"} not played.`);
  const other = of("agent");
  if (other.length === 1) out.push(`${other[0].player.name} did not play ${agentName(other[0].agent)} on ${mapName(other[0].map)}.`);
  else if (other.length) out.push(`${names(other)} did not play the same agents.`);
  const few = of("short");
  if (few.length) out.push(`${names(few)} had too few rounds${few.length === 1 ? ` on ${mapName(few[0].map)}` : ""} to tell.`);
  const had = list.filter((x) => hadChance(x.result));
  const more = unique(had.map((x) => mapName(x.habit.map))).slice(PICTURES);
  if (more.length) out.push(`${listWords(more, "and")} ${more.length === 1 ? "is" : "are"} listed under “Why we say this”.`);
  if (had.length) out.push("A check means at least one round in four.");
  return out.join(" ");
}

export interface AfterMap {
  map: string;
  marks: Judged[];
  /** Beside the map's name: "2 of 3", "not played" or nothing. */
  line: string;
  /** What the picture shows, for a screen reader. */
  says: string;
}

/** The pictures: the maps where a habit had a chance. When none had one: the maps the habits are from. */
export function afterMaps(list: readonly Judged[]): AfterMap[] {
  const had = list.filter((x) => hadChance(x.result));
  const shown = had.length ? had : list;
  return unique(shown.map((x) => x.habit.map)).slice(0, PICTURES).map((map) => {
    const marks = shown.filter((x) => x.habit.map === map);
    const names = (is: Result["is"]) => listWords(marks.filter((x) => x.result.is === is).map((x) => x.habit.player.name), "and");
    const from = `${mapName(map)} from above`;
    if (!had.length) {
      const all = listWords(marks.map((x) => x.habit.player.name), "and");
      return marks.some((x) => x.result.is === "map")
        ? { map, marks, line: "not played", says: `${from}: ${all}. The map was not played.` }
        : { map, marks, line: "", says: `${from}: ${all}, without a chance.` };
    }
    const back = marks.filter((x) => x.result.is === "back").length;
    const says = [names("back") && `${names("back")} did it again`, names("not") && `${names("not")} did not`].filter(Boolean).join(", ");
    return { map, marks, line: marks.length > 1 ? `${back} of ${marks.length}` : "", says: `${from}: ${says}.` };
  });
}

/** The last column of the table with the numbers, where there is no share to show. The data does not say whether the player
 *  was on another agent or not there at all: "not on Raze" is true for both. */
export function noChance({ habit, result }: Judged): string {
  return result.is === "map" ? "not played" : result.is === "short" ? "too few rounds" : `not on ${agentName(habit.agent)}`;
}

// ---- the maps

/** One line of "Our list and what happened". */
export interface AdviceRow {
  map: string;
  happened: string;
  /** Cloud9's score, or null when the map was not played. */
  score: string | null;
}
export interface Advice {
  /** "Corrode was on the ban list." */
  title: string;
  /** The map in the picture. */
  map: string;
  score: string | null;
  text: string;
  /** The whole list: the groups of the maps screen; "other" for maps that were played and are not on it. */
  groups: { key: ShelfKey | "other"; rows: AdviceRow[] }[];
}

const scoreOf = (m: PlayedMap) => `${m.us}–${m.them}`;
/** In a sentence a score stays in one piece and on the line of the word before it (a word joiner behind the dash, a no-break space). */
const endedAt = (ms: readonly PlayedMap[]) => `ended\u00a0${listWords(ms.map((m) => scoreOf(m).replace("–", "–\u2060")), "and")}`;

/** Our list of maps next to what happened. null: there was no advice. `said` is the title of the maps screen. */
export function mapAdvice(groups: PlanGroups, after: After, us: string, them: string, said: string): Advice | null {
  const list = (key: string) => groups.filter((g) => g.group === key).flatMap((g) => g.maps);
  // What we usually ban is on the list, but no advice of its own.
  const lists = { ban: list("ban"), pick: list("pick"), practice: list("practice"), usual: list("our_usual_bans") };
  if (!lists.ban.length && !lists.pick.length && !lists.practice.length) return null;

  const playedOn = (maps: readonly string[]) => after.played.filter((m) => maps.includes(m.map));
  // The picture: a map from the ban list, else one to pick, to practice, or of our usual bans; the clearest result of them,
  // won or lost.
  const key = (["ban", "pick", "practice", "usual"] as const).find((k) => playedOn(lists[k]).length > 0);
  const rows = adviceRows(groups, after, us, them);
  if (!key) {
    const map = [...lists.pick, ...lists.practice, ...lists.ban][0];
    return { title: "Nothing on our list was played.", map, score: null, text: `We said: ${said}`, groups: rows };
  }
  const [top, ...rest] = [...playedOn(lists[key])].sort((a, b) => Math.abs(b.us - b.them) - Math.abs(a.us - a.them));
  const title = `${mapName(top.map)} ${{ ban: "was on the ban list", pick: "was on the pick list", practice: "was a map to practice", usual: "is one of our usual bans" }[key]}.`;

  const text = [`${us}'s score on it.`];
  const names = (ms: readonly PlayedMap[]) => listWords(ms.map((m) => mapName(m.map)), "and");
  if (rest.length) text.push(`${names(rest)}, ${rest.length === 1 ? "another one" : "others like it"}, ${endedAt(rest)}.`);
  const picks = playedOn(lists.pick);
  if (key === "ban" && picks.length) text.push(`${names(picks)}, ${partOf(picks.length, lists.pick.length, "to pick")}, ${endedAt(picks)}.`);
  if (key !== "practice" && lists.practice.length) text.push(practiceLine(names(playedOn(lists.practice)), playedOn(lists.practice).length, lists.practice.map(mapName)));
  return { title, map: top.map, score: scoreOf(top), text: text.join(" "), groups: rows };
}

/** "the map to pick", "one of the two maps to pick", "the two maps to practice" */
function partOf(n: number, all: number, todo: string): string {
  if (all === 1) return `the map ${todo}`;
  return n === all ? `the ${inWords(all)} maps ${todo}` : `${inWords(n)} of the ${inWords(all)} maps ${todo}`;
}

function practiceLine(names: string, n: number, all: readonly string[]): string {
  const todo = "to practice";
  if (n === 0) return all.length === 1 ? `${all[0]}, the map ${todo}, was not played.` : all.length === 2 ? `Neither map ${todo} was played.` : `None of the ${inWords(all.length)} maps ${todo} was played.`;
  const verb = n === 1 ? "was" : n === all.length ? (n === 2 ? "were both" : "were all") : "were";
  return `${names}, ${partOf(n, all.length, todo)}, ${verb} played.`;
}

function adviceRows(groups: PlanGroups, after: After, us: string, them: string): Advice["groups"] {
  const row = (map: string): AdviceRow => {
    const step = after.veto.find((v) => v.map === map);
    const played = after.played.find((m) => m.map === map);
    const happened = !step ? (played ? "Played" : "Not played")
      : step.action === "decider" ? (played ? "Last map" : "Last map, not needed")
      : `${step.by === "us" ? us : them} ${step.action === "ban" ? "banned" : "picked"} it`;
    return { map, happened, score: played ? scoreOf(played) : null };
  };
  const shelf = shelfOf(groups).groups;
  const known = new Set(shelf.flatMap((g) => g.maps));
  const other = after.played.map((m) => m.map).filter((m) => !known.has(m));
  return [...shelf.map((g) => ({ key: g.key, rows: g.maps.map(row) })), ...(other.length ? [{ key: "other" as const, rows: other.map(row) }] : [])];
}

/** Under the title of the whole list: "Cloud9 1, Red Foxes 2." and, when picks and bans are missing, that they are. */
export function resultLine(after: After, us: string, them: string): string {
  const veto = { full: "", part: " Not all picks and bans are in the data.", none: " The picks and bans are not in the data." }[after.record];
  return `${us} ${after.won.us}, ${them} ${after.won.them}.${veto}`;
}

// ---- both screens

/** Everything the screens after the match show. */
export interface LookBack {
  after: After;
  /** The habits and what became of them; empty when no habit has a screen or a result. */
  judged: Judged[];
  /** The maps we advised and what became of them; null when we advised none. */
  advice: Advice | null;
  /** The screens that have something to say, in order. */
  views: AfterView[];
}

/** null: nothing is known about how the match went. `us` and `them` are the teams' names as the screens write them. */
export function lookBack(after: After | null, prep: GroupPrep, path: MatchPath | null, habits: readonly Habit[], us: string, them: string): LookBack | null {
  if (!after) return null;
  const groups = mapGroups(prep);
  const shelf = shelfOf(groups);
  const maps = shelf.all ?? shelf.groups.flatMap((g) => g.maps);
  const judged = judge(maps.flatMap((m) => habitsOn(m, path, habits)), after);
  const advice = mapAdvice(groups, after, us, them, mapsTitle(groups));
  return { after, judged, advice, views: [...(judged.length ? (["after"] as const) : []), ...(advice ? (["after-maps"] as const) : [])] };
}
