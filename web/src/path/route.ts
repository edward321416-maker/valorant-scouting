// Address parsing, formatting and settling for path.html. Pure, so it can be tested.

/** Which screen the address means. Nothing set: the opponents. */
export interface Place {
  match: string | null;
  map: string | null;
  /** The player whose habit is on screen. */
  habit: string | null;
  show: "why" | "clip" | null;
  /** The clip the video starts with, "<series>-<game>-<round>"; null: the first one. */
  clip: string | null;
}

/** What exists for a match, so that a wrong address can be corrected. */
export interface MatchFacts {
  maps: readonly string[];
  games(map: string): number;
  /** The players with a habit screen on this map, in order. */
  habits(map: string): readonly string[];
  /** The clips of this player's habit. */
  clips(map: string, player: string): readonly string[];
}

const ID_RE = /^\d{1,12}$/;
const CLIP_RE = /^\d{1,12}-\d{1,2}-\d{1,2}$/;

const NONE: Place = { match: null, map: null, habit: null, show: null, clip: null };

/** Parse ?match=<1-12 digits>&map=<lower>&habit=<1-12 digits>&show=why|clip&clip=<s-g-r>. */
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  const rawMatch = q.get("match");
  if (!rawMatch || !ID_RE.test(rawMatch)) return { ...NONE };
  const rawMap = q.get("map")?.trim().toLowerCase() ?? "";
  const map = rawMap || null;
  const rawHabit = q.get("habit");
  const habit = map && rawHabit && ID_RE.test(rawHabit) ? rawHabit : null;
  const rawShow = q.get("show");
  const show: "why" | "clip" | null = rawShow === "why" ? "why" : rawShow === "clip" && habit ? "clip" : null;
  const rawClip = q.get("clip");
  const clip = show === "clip" && rawClip && CLIP_RE.test(rawClip) ? rawClip : null;
  return { match: rawMatch, map, habit, show, clip };
}

/** Canonical query string for a place in fixed parameter order, dropping parts that do not count. */
export function hrefOf(p: Partial<Place>): string {
  if (!p.match) return "?";
  const map = p.map ? p.map.toLowerCase() : null;
  const habit = map && p.habit ? p.habit : null;
  const show = p.show === "why" ? "why" : p.show === "clip" && habit ? "clip" : null;
  const clip = show === "clip" && p.clip ? p.clip : null;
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
  if (!p.map) {
    if (p.habit) return { match: p.match, map: null, habit: null, show: null, clip: null };
    return {
      match: p.match,
      map: null,
      habit: null,
      show: p.show === "why" && match.maps.length > 0 ? "why" : null,
      clip: null,
    };
  }
  if (!match.maps.includes(p.map)) return { match: p.match, map: null, habit: null, show: null, clip: null };
  if (!p.habit) {
    return {
      match: p.match,
      map: p.map,
      habit: null,
      show: p.show === "why" && match.games(p.map) > 0 ? "why" : null,
      clip: null,
    };
  }
  if (!match.habits(p.map).includes(p.habit)) {
    return { match: p.match, map: p.map, habit: null, show: null, clip: null };
  }
  if (p.show === "why") return { match: p.match, map: p.map, habit: p.habit, show: "why", clip: null };
  if (p.show === "clip") {
    const clips = match.clips(p.map, p.habit);
    if (!clips.length) return { match: p.match, map: p.map, habit: p.habit, show: null, clip: null };
    const clip = p.clip && clips.includes(p.clip) ? p.clip : null;
    return { match: p.match, map: p.map, habit: p.habit, show: "clip", clip };
  }
  return { match: p.match, map: p.map, habit: p.habit, show: null, clip: null };
}
