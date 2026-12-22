// Where the page opens. Pure, so it can be tested.
//  - A link with ?habit= opens that habit, on its own map, side and time (whatever else the link says).
//  - A link with a time (?win=) keeps the map, side and time it names: the page always writes them back.
//  - Otherwise side and time are chosen together: the pair with the most habits that are not common, then the most
//    habits; on a tie attack before defense and before the round before the timed window.
import type { Side } from "../types.ts";
import { habitId } from "./noteSync.ts";
import { WINDOW_SETUP } from "./windows.ts";

export type Win = "setup" | "early";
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

const winOf = (h: { window: { index: number } }): Win => (h.window.index === WINDOW_SETUP ? "setup" : "early");
const PAIRS: { s: Side; w: Win }[] = [
  { s: "attack", w: "setup" },
  { s: "attack", w: "early" },
  { s: "defense", w: "setup" },
  { s: "defense", w: "early" },
];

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
  const map = url.map && maps.includes(url.map) ? url.map : first;
  if (url.win) return { map, side: url.side, win: url.win, habit: null };
  return { map, ...bestSideTime(habits, map), habit: null };
}
