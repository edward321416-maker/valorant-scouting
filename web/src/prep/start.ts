// Where the page opens. Pure, so it can be tested.
//  - A link with ?habit= opens that habit, on its own map, side and time (whatever else the link says).
//  - A link with a time (?win=) keeps the map, side and time it names (the page always writes them back), as long as
//    its map is one of this match's maps or it names no map, and the time is one the switch offers for this match
//    (winsOf); a time it does not offer opens like a plain link to the map.
//  - Otherwise side and time are chosen together: the pair with the most habits that are not common, then the most
//    habits; on a tie attack before defense, and before the round before the timed windows, earliest first.
import type { Side } from "../types.ts";
import { habitId } from "./noteSync.ts";
import { WIN_ORDER, winOf, winsOf, type Win } from "./windows.ts";

export type { Win };
export interface StartHabit {
  player: { id: string };
  map: string;
  side: Side;
  ability: { key: string };
  area: string;
  window: { index: number };
  kind: string;
}
export interface StartUrl {
  map: string | null;
  side: Side;
  win: Win | null;
  habit: string | null;
}

// Every side and time, in the order that wins a tie: attack before defense, then the order of the time switch.
const PAIRS: { s: Side; w: Win }[] = (["attack", "defense"] as Side[]).flatMap((s) => WIN_ORDER.map((w) => ({ s, w })));

/** The side and time with the most habits that are not common on this map (see the rule above). */
export function bestSideTime(habits: readonly StartHabit[], map: string): { side: Side; win: Win } {
  const score = PAIRS.map(({ s, w }) => {
    const xs = habits.filter((h) => h.map === map && h.side === s && winOf(h) === w);
    return { s, w, own: xs.filter((h) => h.kind !== "common").length, all: xs.length };
  });
  const best = score.reduce((a, b) => (b.own > a.own || (b.own === a.own && b.all > a.all) ? b : a));
  return { side: best.s, win: best.w };
}

export function startOf(url: StartUrl, habits: readonly StartHabit[], maps: readonly string[], first: string): { map: string; side: Side; win: Win; habit: string | null } {
  const h = url.habit ? habits.find((x) => habitId(x) === url.habit) : undefined;
  if (h && maps.includes(h.map)) return { map: h.map, side: h.side, win: winOf(h), habit: url.habit };
  const known = !url.map || maps.includes(url.map);
  const map = url.map && known ? url.map : first;
  // A side and time belong to the link's map: a map from another match does not bring them along.
  if (url.win && known && winsOf(habits).includes(url.win)) return { map, side: url.side, win: url.win, habit: null };
  return { map, ...bestSideTime(habits, map), habit: null };
}

const countAt = (habits: readonly StartHabit[], map: string, s: Side, w: Win) => habits.filter((h) => h.map === map && h.side === s && winOf(h) === w).length;

/**
 * After a map switch: keep side and time unless they are empty on the new map; then take the side and time with the
 * most habits (attack before defense, before the round before the timed window on a tie). Nothing anywhere: unchanged.
 */
export function landOnMap(habits: readonly StartHabit[], map: string, side: Side, win: Win): { side: Side; win: Win } {
  if (countAt(habits, map, side, win) > 0) return { side, win };
  const best = PAIRS.map(({ s, w }) => ({ s, w, n: countAt(habits, map, s, w) })).sort((a, b) => b.n - a.n)[0];
  return best.n > 0 ? { side: best.s, win: best.w } : { side, win };
}

/** After a side switch: keep the time unless the new side has nothing then but something at another time (the first such). */
export function landOnSide(habits: readonly StartHabit[], map: string, side: Side, win: Win): Win {
  if (countAt(habits, map, side, win) > 0) return win;
  return WIN_ORDER.find((w) => countAt(habits, map, side, w) > 0) ?? win;
}
