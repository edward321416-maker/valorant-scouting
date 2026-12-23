// The match-prep address: which step, which match, and what is open in it. Pure, so it can be tested.
//
//   prep.html                       step 1, the opponents (also with ?example=1)
//   ?match=<series>                 step 2, the maps of that match
//   ?match=<series>&map=<map>       step 3, one map (also with &habit=<id>: that habit's own map)
//   then &side=defense &win=<time> &habit= &player= &view=sheet|after &example=1, as before.
// Addresses from before the steps name no match: with map, side, win, habit, player or view they mean the demo match
// and open what they opened then (one map; the first map of the plan when they name none). A bad side, time or view is
// the default; an unknown match is step 1 and an unknown map is step 2 (the page decides, it knows the matches).
import type { Side } from "../types.ts";
import { readWin, type Win } from "./windows.ts";

/** The demo match: the only one with example notes, and the one older addresses without ?match= mean. */
export const DEMO = "2843069";

export type View = "prep" | "sheet" | "after";
export type Step = "maps" | "map";

export interface Route {
  /** Null: step 1. */
  match: string | null;
  map: string | null;
  side: Side;
  win: Win | null;
  habit: string | null;
  player: string | null;
  view: View;
  example: boolean;
  /** An address from before the steps (no ?match=, but something of the old page). */
  legacy: boolean;
}

const OLD_KEYS = ["map", "side", "win", "habit", "player", "view"];
const SERIES = /^\d{1,12}$/;
const nonEmpty = (v: string | null) => (v && v.trim() ? v : null);

export function readRoute(search: string): Route {
  const p = new URLSearchParams(search);
  const raw = p.get("match");
  const legacy = raw === null && OLD_KEYS.some((k) => p.has(k));
  const view = p.get("view");
  return {
    match: legacy ? DEMO : raw !== null && SERIES.test(raw) ? raw : null,
    map: nonEmpty(p.get("map"))?.toLowerCase() ?? null,
    side: p.get("side") === "defense" ? "defense" : "attack",
    win: readWin(p.get("win")),
    habit: nonEmpty(p.get("habit")),
    player: nonEmpty(p.get("player")),
    view: view === "after" || view === "sheet" ? view : "prep",
    example: p.get("example") === "1",
    legacy,
  };
}

/**
 * Step 2 or 3 for an address of a known match. `maps` are the match's maps; `habitMap` is the map of the address's habit
 * when the match has that habit. An old address always opened a map.
 */
export function stepOf(r: Pick<Route, "map" | "habit" | "legacy">, maps: readonly string[], habitMap: string | null): Step {
  if (r.legacy) return "map";
  if (r.habit && habitMap && maps.includes(habitMap)) return "map";
  return r.map && maps.includes(r.map) ? "map" : "maps";
}

export interface Address {
  match: string | null;
  step?: Step;
  map?: string | null;
  side?: Side;
  win?: Win | null;
  habit?: string | null;
  player?: string | null;
  view?: View;
  example?: boolean;
}

/** The address of a state, as the page writes it: "?match=2843069&map=haven&win=setup". Step 1 is "?" plus the example flag. */
export function hrefOf(a: Address): string {
  const p = new URLSearchParams();
  if (a.match) {
    p.set("match", a.match);
    if (a.step === "map" && a.map) {
      p.set("map", a.map);
      if (a.side === "defense") p.set("side", "defense");
      if (a.win) p.set("win", a.win);
      if (a.habit) p.set("habit", a.habit);
    }
    if (a.player) p.set("player", a.player);
    if (a.view && a.view !== "prep") p.set("view", a.view);
  }
  if (a.example) p.set("example", "1");
  return `?${p.toString()}`;
}

/** A card of step 1: its match's maps, with the example notes only for the demo match and only while the coach has none of their own. */
export const cardHref = (series: string, ownNotes: boolean) => hrefOf({ match: series, example: series === DEMO && !ownNotes });
