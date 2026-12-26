// Address parsing, formatting and settling for path.html. Pure, so it can be tested.
import { C9_PLAYERS } from "../prep/names.ts";

export type AfterView = "after" | "after-maps";

/** Which screen the address means. Nothing set: the opponents. */
export interface Place {
  match: string | null;
  map: string | null;
  /** The player whose habit is on screen. */
  habit: string | null;
  show: "why" | "clip" | "tell" | null;
  /** The clip the video starts with, or the one that goes along with a line, "<series>-<game>-<round>"; null: the usual one. */
  clip: string | null;
  /** Instead of a map: the sheet for our players, or after the match what became of the habits and of the maps we advised. */
  view: "sheet" | AfterView | null;
  /** On the sheet: the one of our players whose page is on screen. */
  player: string | null;
}

/** What exists for a match, so that a wrong address can be corrected. */
export interface MatchFacts {
  maps: readonly string[];
  games(map: string): number;
  /** The players with a habit screen on this map, in order. */
  habits(map: string): readonly string[];
  /** The clips of this player's habit. */
  clips(map: string, player: string): readonly string[];
  /** There is a sheet: something to write a line about, or a saved line. */
  sheet: boolean;
  /** The ones of our players who have a line. */
  players: readonly string[];
  /** The screens after the match that have something to say, in order. */
  after: readonly AfterView[];
}

const ID_RE = /^\d{1,12}$/;
const CLIP_RE = /^\d{1,12}-\d{1,2}-\d{1,2}$/;

const NONE: Place = { match: null, map: null, habit: null, show: null, clip: null, view: null, player: null };

/** Parse ?match=<1-12 digits> with &map=<lower>&habit=<1-12 digits>&show=why|clip|tell&clip=<s-g-r>, with &view=sheet&player=<ours>,
 *  or with &view=after|after-maps&show=why. */
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  const match = q.get("match");
  if (!match || !ID_RE.test(match)) return { ...NONE };
  const view = q.get("view");
  if (view === "after" || view === "after-maps") return { ...NONE, match, view, show: q.get("show") === "why" ? "why" : null };
  if (view === "sheet") {
    const player = C9_PLAYERS.find((p) => p === q.get("player")) ?? null;
    return { ...NONE, match, view, player };
  }
  const map = q.get("map")?.trim().toLowerCase() || null;
  const rawHabit = q.get("habit");
  const habit = map && rawHabit && ID_RE.test(rawHabit) ? rawHabit : null;
  const rawShow = q.get("show");
  const show = rawShow === "why" || (habit && (rawShow === "clip" || rawShow === "tell")) ? rawShow : null;
  const rawClip = q.get("clip");
  const clip = (show === "clip" || show === "tell") && rawClip && CLIP_RE.test(rawClip) ? rawClip : null;
  return { ...NONE, match, map, habit, show, clip };
}

/** Canonical query string for a place in fixed parameter order, dropping parts that do not count. */
export function hrefOf(p: Partial<Place>): string {
  if (!p.match) return "?";
  if (p.view === "sheet") return `?match=${p.match}&view=sheet${p.player ? `&player=${p.player}` : ""}`;
  if (p.view) return `?match=${p.match}&view=${p.view}${p.show === "why" ? "&show=why" : ""}`;
  const map = p.map ? p.map.toLowerCase() : null;
  const habit = map && p.habit ? p.habit : null;
  const show = p.show === "why" || (habit && (p.show === "clip" || p.show === "tell")) ? p.show : null;
  const clip = (show === "clip" || show === "tell") && p.clip ? p.clip : null;
  let out = `?match=${p.match}`;
  if (map) out += `&map=${map}`;
  if (habit) out += `&habit=${habit}`;
  if (show) out += `&show=${show}`;
  if (clip) out += `&clip=${clip}`;
  return out;
}

/** The closest screen that exists. `match`: null when the list has no such match. */
export function settle(p: Place, match: MatchFacts | null): Place {
  if (!p.match || !match) return { ...NONE };
  const at = (rest: Partial<Place>): Place => ({ ...NONE, match: p.match, ...rest });
  if (p.view === "sheet") return match.sheet ? at({ view: "sheet", player: p.player && match.players.includes(p.player) ? p.player : null }) : at({});
  // One of the two may have nothing to say: then the other one.
  if (p.view) return match.after.includes(p.view) ? at({ view: p.view, show: p.show === "why" ? "why" : null }) : at({ view: match.after[0] ?? null });
  if (!p.map) return at({ show: p.show === "why" && !p.habit && match.maps.length > 0 ? "why" : null });
  const { map, habit } = p;
  if (!match.maps.includes(map)) return at({});
  if (!habit) return at({ map, show: p.show === "why" && match.games(map) > 0 ? "why" : null });
  if (!match.habits(map).includes(habit)) return at({ map });
  if (p.show !== "clip" && p.show !== "tell") return at({ map, habit, show: p.show });
  // A line can be written without a clip; a video cannot be shown without one.
  const clips = match.clips(map, habit);
  if (p.show === "clip" && !clips.length) return at({ map, habit });
  return at({ map, habit, show: p.show, clip: p.clip && clips.includes(p.clip) ? p.clip : null });
}
