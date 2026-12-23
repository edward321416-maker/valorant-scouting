// The way from the team app into match prep, and the list match prep starts from: matches.json (written by
// pipeline/build_match_list.mjs). When that file is missing, or the server answers with something else (a 404 page,
// the app's own HTML, junk), there is no card and no "Match prep" link: never a dead end.
// Pure code (no React, no fetch) so node --test can check it.
import { DEMO, hrefOf } from "./prep/route.ts";
import { storeKey, type StorageLike } from "./prep/store.ts";

export interface MatchTeam {
  id: string;
  name: string;
  /** Maps finished before the match. */
  maps: number;
}
export interface MatchEntry {
  series: string;
  us: MatchTeam;
  /** `last`: when and in which stage they last played before the match (pre-match data), null when unknown. */
  them: MatchTeam & { last: { date: string; stage: string } | null };
  cutoff_utc: string;
  league: string;
  season: string;
  stage: string;
  /** The match's maps (lowercase names, as in the address). */
  maps: string[];
  habits: number;
}

const PT = "America/Los_Angeles";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : null);
const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const isDate = (s: string | null): s is string => !!s && !Number.isNaN(Date.parse(s));
/** "MIBR (1)" -> "MIBR" (the same as match prep's teamName). */
const clean = (n: string) => n.replace(/\s*\(\d+\)$/, "");

function team(v: unknown): MatchTeam | null {
  if (!isObj(v)) return null;
  const id = str(v.id);
  const name = str(v.name);
  const maps = count(v.maps);
  return id && name && maps !== null ? { id, name: clean(name), maps } : null;
}

function entry(v: unknown): MatchEntry | null {
  if (!isObj(v)) return null;
  const series = str(v.series);
  const us = team(v.us);
  const them = team(v.them);
  const cutoff = str(v.cutoff_utc);
  const league = str(v.league);
  const stage = str(v.stage);
  const habits = count(v.habits);
  if (!series || !/^\d{1,12}$/.test(series) || !us || !them || !isDate(cutoff) || !league || !stage || habits === null) return null;
  const rawLast = isObj(v.them) && isObj(v.them.last) ? v.them.last : null;
  const lastDate = rawLast ? str(rawLast.date) : null;
  const lastStage = rawLast ? str(rawLast.stage) : null;
  const maps = Array.isArray(v.maps) ? v.maps.map((m) => str(m)?.toLowerCase() ?? null).filter((m): m is string => !!m) : [];
  return {
    series,
    us,
    them: { ...them, last: isDate(lastDate) && lastStage ? { date: lastDate, stage: lastStage } : null },
    cutoff_utc: cutoff,
    league,
    season: str(v.season) ?? cutoff.slice(0, 4),
    stage,
    maps,
    habits,
  };
}

/** The matches from the server's answer, newest first as the file lists them; null when the answer is not the list or it is empty. */
export function readMatchList(contentType: string | null, body: string): MatchEntry[] | null {
  if (contentType && /html/i.test(contentType)) return null;
  if (body.trimStart().startsWith("<")) return null;
  let p: unknown;
  try {
    p = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(p)) return null;
  const seen = new Set<string>();
  const list = p.map(entry).filter((m): m is MatchEntry => !!m && !seen.has(m.series) && !!seen.add(m.series));
  return list.length ? list : null;
}

/** "Aug 29": a day in Pacific Time. */
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: PT });

/** "VCT Americas Stage 2 2025" */
export const stageWords = (m: MatchEntry) => `${m.league} ${m.stage} ${m.season}`;

/**
 * When the opponent's last match before this one was in another stage, its lineup may be out of date. Only pre-match
 * data: never the match's own roster. Null when nothing needs saying.
 */
export function lineupNote(m: MatchEntry): string | null {
  const last = m.them.last;
  if (!last || last.stage === m.stage) return null;
  return `First match of the stage. ${m.them.name} last played on ${dayOf(last.date)}, so players may have changed.`;
}

/** "Choose one of the 9 teams Cloud9 met in VCT Americas 2025, then a map: ..." */
export function listLine(list: readonly MatchEntry[]): string {
  const us = list[0].us.name;
  const n = list.length;
  const scope = [...new Set(list.map((m) => `${m.league} ${m.season}`))].join(", ");
  return `Choose one of the ${n} ${n === 1 ? "team" : "teams"} ${us} met in ${scope}, then a map: a ban and pick plan, their habits and the rounds behind them, and a note for each player.`;
}

/** The match of a team's page: the latest one against them. `side` is "us" on the scouting team's own page (it has every match). */
export function matchOfTeam(list: readonly MatchEntry[] | null, teamId: string | null): { side: "us" | "them"; entry: MatchEntry | null } | null {
  if (!list || !teamId) return null;
  const them = list.find((m) => m.them.id === teamId);
  if (them) return { side: "them", entry: them };
  return list.some((m) => m.us.id === teamId) ? { side: "us", entry: null } : null;
}

/** "Match prep uses only the 39 maps NRG had finished before this match." */
export function teamLine(t: MatchTeam): string {
  return `Match prep uses only the ${t.maps} ${t.maps === 1 ? "map" : "maps"} ${t.name} had finished before this match.`;
}

/** Where this browser keeps the coach's own notes for a match (prep/store.ts: match, then opponent). */
export const notesKeyOf = (m: MatchEntry) => storeKey(m.series, m.them.id);

/** True once this browser keeps notes the coach wrote for this match (the entry is removed when none are left). */
export function hasOwnNotes(m: MatchEntry | null, storage: StorageLike | null): boolean {
  try {
    return !!m && !!storage && storage.getItem(notesKeyOf(m)) !== null;
  } catch {
    return false;
  }
}

/** Step 1 of match prep: the opponents. */
export const prepHome = (base = "/") => `${base}prep.html`;

/** One match in match prep, on this map when the match has it. The demo match opens with the example until the coach has own notes. */
export function matchHref(m: MatchEntry, map: string | null = null, base = "/", own = false): string {
  const at = map ? map.toLowerCase() : null;
  const example = m.series === DEMO && !own;
  return `${base}prep.html${hrefOf(at && m.maps.includes(at) ? { match: m.series, step: "map", map: at, example } : { match: m.series, example })}`;
}
