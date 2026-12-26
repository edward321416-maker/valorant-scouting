// Address parsing, formatting and settling for path.html. Pure, so it can be tested.

/** Which screen the address means. Nothing set: the opponents. */
export interface Place {
  match: string | null;
  map: string | null;
  why: boolean;
}

const SERIES_RE = /^\d{1,12}$/;

/** Parse ?match=<1-12 digits>&map=<map, lower case>&show=why; map and show count only with a match. */
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  const rawMatch = q.get("match");
  if (!rawMatch || !SERIES_RE.test(rawMatch)) return { match: null, map: null, why: false };
  const rawMap = q.get("map")?.trim().toLowerCase() ?? "";
  return { match: rawMatch, map: rawMap || null, why: q.get("show") === "why" };
}

/** Canonical query string for a place: "?" for opponents, else "?match=..." with optional map and show=why. */
export function hrefOf(p: Place): string {
  if (!p.match) return "?";
  let out = `?match=${p.match}`;
  if (p.map) out += `&map=${p.map.toLowerCase()}`;
  if (p.why) out += "&show=why";
  return out;
}

/** The closest screen that exists. `match`: null when the list has no such match. `games`: the opponent's games on a map. */
export function settle(p: Place, match: { maps: readonly string[]; games: (map: string) => number } | null): Place {
  if (!p.match || !match) return { match: null, map: null, why: false };
  if (!p.map) return { match: p.match, map: null, why: p.why && match.maps.length > 0 };
  if (!match.maps.includes(p.map)) return { match: p.match, map: null, why: false };
  if (p.why && match.games(p.map) <= 0) return { match: p.match, map: p.map, why: false };
  return { match: p.match, map: p.map, why: p.why };
}
