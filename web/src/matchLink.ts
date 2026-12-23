// The way from the team app into match prep: a card on the team list and on the two teams' own pages.
// Built only from match_prep.json. When that file is missing, or the server answers with something else
// (a 404 page, the app's own HTML), there is no card and no "Match prep" link: never a dead end.
// Pure code (no React, no fetch) so node --test can check it.
import { storeKey, type StorageLike } from "./prep/store.ts";

export interface MatchLink {
  us: { id: string; name: string; maps: number };
  them: { id: string; name: string; maps: number };
  /** "Cloud9 vs NRG" */
  heading: string;
  /** League, stage and date, then what the page holds. */
  line: string;
  /** "Aug 29": the match day in Pacific Time. */
  day: string;
  /** Maps the match prep page has (lowercase names, as in the URL). */
  maps: string[];
  /** Where this browser keeps the coach's own notes for the match (prep/store.ts). */
  notesKey: string;
}

const PT = "America/Los_Angeles";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function team(v: unknown): MatchLink["us"] | null {
  if (!isObj(v)) return null;
  const id = typeof v.team_id === "number" ? String(v.team_id) : str(v.team_id);
  const name = str(v.name);
  const maps = typeof v.total_maps_before_cutoff === "number" ? v.total_maps_before_cutoff : null;
  return id && name && maps !== null ? { id, name, maps } : null;
}

/** The card's text from the server's answer, or null when the answer is not the match data. */
export function readMatchLink(contentType: string | null, body: string): MatchLink | null {
  if (contentType && /html/i.test(contentType)) return null;
  if (body.trimStart().startsWith("<")) return null;
  let p: unknown;
  try {
    p = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isObj(p) || !isObj(p.teams) || !isObj(p.as_of)) return null;
  const us = team(p.teams.us);
  const them = team(p.teams.them);
  const cutoff = str(p.as_of.cutoff_utc);
  const when = cutoff ? new Date(cutoff) : null;
  if (!us || !them || !when || Number.isNaN(when.getTime())) return null;
  const scope = isObj(p.as_of.scope) ? p.as_of.scope : {};
  const leagues = Array.isArray(scope.leagues) ? scope.leagues.map(str).filter((l): l is string => !!l) : [];
  const stage = isObj(p.pool) ? str(p.pool.stage) : null;
  const maps = Array.isArray(p.maps) ? p.maps.map((m) => (isObj(m) ? (str(m.map)?.toLowerCase() ?? null) : null)).filter((m): m is string => !!m) : [];
  const day = when.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: PT });
  const date = when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: PT });
  const where = [leagues.join(", "), stage].filter(Boolean).join(" ");
  return {
    us,
    them,
    heading: `${us.name} vs ${them.name}`,
    line: `${where ? `${where}, ` : ""}${date}. A map plan, ${them.name}'s habits with the rounds on video, and a note for each player.`,
    day,
    maps,
    notesKey: storeKey(str(p.as_of.target_series_id) ?? "match", them.id),
  };
}

/** The team of this page when it plays in the match, else null. */
export function sideOf(link: MatchLink, teamId: string | null) {
  if (!teamId) return null;
  return link.us.id === teamId ? link.us : link.them.id === teamId ? link.them : null;
}

/** "Match prep uses only the 39 maps NRG had finished before this match." */
export function teamLine(t: MatchLink["us"]): string {
  return `Match prep uses only the ${t.maps} ${t.maps === 1 ? "map" : "maps"} ${t.name} had finished before this match.`;
}

/** True once this browser keeps notes the coach wrote for this match (the entry is removed when none are left). */
export function hasOwnNotes(link: MatchLink | null, storage: StorageLike | null): boolean {
  try {
    return !!link && !!storage && storage.getItem(link.notesKey) !== null;
  } catch {
    return false;
  }
}

/** Link to match prep, on this map when the match has it: with the coach's own notes once there are some, else with the example. */
export function prepHref(link: MatchLink | null, map: string | null = null, base = "/", own = false): string {
  const p = new URLSearchParams();
  if (!own) p.set("example", "1");
  if (map && link?.maps.includes(map.toLowerCase())) p.set("map", map.toLowerCase());
  const q = p.toString();
  return `${base}prep.html${q ? `?${q}` : ""}`;
}
