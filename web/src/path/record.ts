// match_record.json: the games behind the advice of one match (spec section 7). Loaded apart from the rest of the match
// (recordStore.ts), because its failure stops only the parts that need it (spec 5.11). The reader keeps to the shape of
// spec section 7. PROVISIONAL: no producer of this file exists yet (no pipeline/build_match_record.mjs, no entry in
// docs/data-contract.md), so the schema is the spec's example, not a tested contract. See slice-B-reader-contract.md.
import { LoadError } from "../prep/loadState.ts";
import { eligibleFive, momentOf } from "./eligible.ts";
export { eligibleFive, momentOf };

export interface RecordPlayer {
  id: string;
  name: string;
  /** Spec 7 lists it on the five of a game; the reader does not need it. */
  agent?: string;
}

export interface RecordGame {
  date: string;
  series_id: string;
  game_number: number;
  map: string;
  opponent: { id: string; name: string };
  five: RecordPlayer[];
  /** [own, opponent] rounds. */
  score: [number, number];
  won: boolean;
}

export type LineupMissing = "no_prior_games" | "roster_unknown";
const MISSING: readonly string[] = ["no_prior_games", "roster_unknown"];

export interface RecordSide {
  team_id: string;
  /** Games of the list's maps that the record could not use, by map. */
  left_out: Record<string, number>;
  /** Today's players: the five of the newest ELIGIBLE game whose five is complete and readable, so when the
   *  newest game's roster cannot be read it is the last five that could be verified. `date` is the day that five was last confirmed
   *  (its game's day), null when the producer cannot tell: the reader never makes one up. Null `lineup`: see `lineup_missing`. */
  lineup: { date: string | null; players: RecordPlayer[] } | null;
  /** Why there is no line-up (required then, absent otherwise): no eligible game at all, or games whose rosters cannot be read. */
  lineup_missing?: LineupMissing;
  /** Newest first. */
  games: RecordGame[];
}

export interface MatchRecord {
  schema_version: 1;
  kind: "match_record";
  target_series_id: string;
  as_of: Record<string, unknown>;
  us: RecordSide;
  them: RecordSide;
}

/** What the reader needs of the match it is for. */
export interface RecordFor {
  /** `scope` and `fingerprint` are the as-of view's own (match_prep.json): when the record also carries them they must be the same. */
  as_of: { target_series_id?: string; cutoff_utc: string; scope?: { leagues: string[]; season: number }; fingerprint?: string };
  /** Which team is which: a record whose sides are other teams is of another match. */
  teams: { us: { team_id: string }; them: { team_id: string } };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
/** A required text: present and not blank. */
const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const distinct = (ids: readonly string[]) => new Set(ids).size === ids.length;

function player(v: unknown): v is RecordPlayer {
  return isObj(v) && str(v.id) && str(v.name);
}

/** The five of a game: five different players, each with a name and the agent played (spec 7 lists it; the screens say it). */
function gameFive(v: unknown): v is (RecordPlayer & { agent: string })[] {
  return Array.isArray(v) && v.length === 5 && v.every((p) => player(p) && str((p as RecordPlayer).agent)) && distinct(v.map((p: RecordPlayer) => p.id));
}

/** The line-up: five different players with a name each (no agent: it is not a game). */
function lineupFive(v: unknown): v is RecordPlayer[] {
  return Array.isArray(v) && v.length === 5 && v.every(player) && distinct(v.map((p: RecordPlayer) => p.id));
}

function game(v: unknown): v is RecordGame {
  return (
    isObj(v) &&
    str(v.date) &&
    str(v.series_id) &&
    typeof v.game_number === "number" &&
    Number.isInteger(v.game_number) &&
    v.game_number > 0 &&
    str(v.map) &&
    isObj(v.opponent) &&
    str(v.opponent.id) &&
    str(v.opponent.name) &&
    gameFive(v.five) &&
    Array.isArray(v.score) &&
    v.score.length === 2 &&
    count(v.score[0]) &&
    count(v.score[1]) &&
    typeof v.won === "boolean" &&
    // The score and the win are one fact: a win has more rounds than the other side, a loss fewer, and no game ends level.
    v.score[0] !== v.score[1] &&
    v.won === (v.score[0] > v.score[1])
  );
}

function side(v: unknown): v is RecordSide {
  if (!isObj(v) || !str(v.team_id) || !Array.isArray(v.games) || !v.games.every(game)) return false;
  // The same game twice is one game counted twice.
  if (!distinct(v.games.map((g: RecordGame) => `${g.series_id}|${g.game_number}`))) return false;
  if (!isObj(v.left_out) || !Object.values(v.left_out).every(count)) return false;
  const l = v.lineup;
  // No five means no game with a readable five (it would have given one) and a reason that says which kind of nothing it is.
  if (l === null) {
    if (v.games.length > 0 || typeof v.lineup_missing !== "string" || !MISSING.includes(v.lineup_missing)) return false;
    if (v.lineup_missing === "no_prior_games" && !Object.values(v.left_out).every((n) => n === 0)) return false;
    return true;
  }
  if (v.lineup_missing !== undefined) return false;
  return isObj(l) && (l.date === null || momentOf(l.date) !== null) && lineupFive(l.players);
}

/** What the reader can see of the cutoff rule (spec 6.1, 7: only series that fully ended strictly before the cutoff, never the
 *  match itself). A game row carries no end time, so "the series ended before the cutoff" is the producer's to keep (spec 15.1,
 *  tests/cutoff-producer.ts). The reader refuses what is impossible under that rule: a game of the target series, a game or a line-up
 *  day that is not a moment, or that starts at or after the cutoff (a series that started then cannot have ended before it). */
function beforeTheCutoff(v: RecordSide, series: string, cutoff: number): boolean {
  const ok = (day: unknown) => {
    const t = momentOf(day);
    return t !== null && t < cutoff;
  };
  return v.games.every((g) => g.series_id !== series && ok(g.date)) && (v.lineup === null || v.lineup.date === null || ok(v.lineup.date));
}

/** The record for `series`, or a LoadError("unreadable") when it is not one, or is one of another match or another cutoff:
 *  one match is never shown under another. */
export function readMatchRecord(raw: unknown, series: string, prep: RecordFor): MatchRecord {
  const bad = () => new LoadError(`${series}/match_record.json`, null, "unreadable");
  if (!isObj(raw) || raw.kind !== "match_record" || raw.schema_version !== 1) throw bad();
  if (raw.target_series_id !== series) throw bad();
  if (prep.as_of.target_series_id && prep.as_of.target_series_id !== series) throw bad();
  if (!isObj(raw.as_of) || raw.as_of.cutoff_utc !== prep.as_of.cutoff_utc) throw bad();
  // What the record says of its own view, when it says it, must be the match's: another scope or fingerprint is another view.
  if (raw.as_of.fingerprint !== undefined && prep.as_of.fingerprint !== undefined && raw.as_of.fingerprint !== prep.as_of.fingerprint) throw bad();
  if (raw.as_of.scope !== undefined && prep.as_of.scope !== undefined && scopeKey(raw.as_of.scope) !== scopeKey(prep.as_of.scope)) throw bad();
  if (!side(raw.us) || !side(raw.them)) throw bad();
  const cutoff = momentOf(prep.as_of.cutoff_utc);
  if (cutoff === null || !beforeTheCutoff(raw.us, series, cutoff) || !beforeTheCutoff(raw.them, series, cutoff)) throw bad();
  if (String(raw.us.team_id) !== String(prep.teams.us.team_id) || String(raw.them.team_id) !== String(prep.teams.them.team_id)) throw bad();
  const us = normalised(raw.us);
  const them = normalised(raw.them);
  if (!us || !them) throw bad();
  return { ...(raw as unknown as MatchRecord), us, them };
}

/** A scope as one text, leagues in any order; anything that is not a scope is its own text, so it never equals one. */
function scopeKey(v: unknown): string {
  if (!isObj(v) || !Array.isArray(v.leagues)) return `?${JSON.stringify(v)}`;
  return JSON.stringify([[...v.leagues].map(String).sort(), v.season]);
}

/** The same side with map names in lower case, as the match's maps are (`Ascent` and `ascent` are one map). Two spellings of one map in
 *  the left-out counts, or the same game twice after that, make the side unreadable (null): nothing is merged by guessing. */
function normalised(v: RecordSide): RecordSide | null {
  const left: Record<string, number> = {};
  for (const [name, n] of Object.entries(v.left_out)) {
    const map = name.trim().toLowerCase();
    if (map === "" || Object.hasOwn(left, map)) return null;
    left[map] = n;
  }
  const games = v.games.map((g) => ({ ...g, map: g.map.trim().toLowerCase() }));
  // Preserve producer order within the same day when finer timestamps are absent.
  games.sort((a, b) => momentOf(b.date)! - momentOf(a.date)!);
  return { ...v, left_out: left, games };
}

// ---- What the screens read of a record (spec 6.1, 6.2, 6.6). Pure.

export const gamesOn = (side: RecordSide, map: string): RecordGame[] => side.games.filter((g) => g.map === map);

/** Games left out for this map, as the record counts them (which games are left out is the producer's rule, not decided here). */
export const leftOutOn = (side: RecordSide, map: string): number => side.left_out[map] ?? 0;

/** Today's players are the record's `lineup`. A record without one (lineup null) has no "today", so no game is of today's players:
 *  nothing is guessed from the games instead (nullable lineup is an open question of the contract). */
const idsOf = (players: readonly RecordPlayer[]) => JSON.stringify(players.map((p) => p.id).sort());

/** Games on `map` whose five are exactly the latest line-up (6.1). */
export function todayOn(side: RecordSide, map: string): RecordGame[] {
  if (!side.lineup) return [];
  const want = idsOf(side.lineup.players);
  return gamesOn(side, map).filter((g) => idsOf(g.five) === want);
}

export interface Share {
  /** Maps won over maps played, whole percent, halves up. */
  pct: number;
  games: number;
  won: number;
}

/** Whole percent of w out of p, halves up, in integers: 5 of 8 is 63, never 62. */
export const percentOf = (w: number, p: number): number => Math.floor((200 * w + p) / (2 * p));

/** Count each eligible map once, regardless of its score or overtime. */
export function shareOf(games: readonly RecordGame[]): Share | null {
  if (!games.length) return null;
  const won = games.filter((g) => g.won).length;
  return { pct: percentOf(won, games.length), games: games.length, won };
}

export const mapRate = (side: RecordSide, map: string) => shareOf(todayOn(side, map));

/** One opponent-perspective row per game. Retain direct meetings even outside the rate's roster. */
export function meetingRows(record: MatchRecord, map: string) {
  const counted = new Set(todayOn(record.them, map));
  return gamesOn(record.them, map)
    .map((game) => ({ game, counted: counted.has(game), direct: game.opponent.id === record.us.team_id }))
    .filter((row) => row.counted || row.direct);
}

export function missingRate(side: RecordSide, map: string): string {
  if (side.lineup_missing === "no_prior_games") return "No earlier games";
  if (!side.lineup) return "Five unknown";
  if (leftOutOn(side, map)) return "No verified sample";
  return gamesOn(side, map).length ? "No games with this five" : "Not played";
}

export type WordKind = "off" | "few" | "us" | "them" | "even";
export interface Word {
  text: string;
  kind: WordKind;
  /** Whole percent of each side's maps won with the last confirmed five; null when it has fewer than 2 games. */
  us: Share | null;
  them: Share | null;
}

/** The word on a card, first line that fits (6.2). `us` and `them` are the two sides of the record. */
export function wordOf(us: RecordSide, them: RecordSide, map: string): Word {
  const ours = gamesOn(us, map);
  const theirs = gamesOn(them, map);
  const none = { us: null, them: null };
  // Games on this map that exist but cannot be used (no readable line-up, left out) are not "no game": it is not known what the side did.
  const unknown = (s: RecordSide) => gamesOn(s, map).length === 0 && leftOutOn(s, map) > 0;
  // A side with no verified five (no earlier games, or rosters that cannot be read) says nothing of the map: not "does not play it".
  if (us.lineup === null || them.lineup === null) return { text: "Too few games", kind: "few", ...none };
  if (unknown(us) || unknown(them)) return { text: "Too few games", kind: "few", ...none };
  if (!ours.length && !theirs.length) return { text: "Neither plays it", kind: "off", ...none };
  if (!ours.length) return { text: "We don't play it", kind: "off", ...none };
  if (!theirs.length) return { text: "They don't play it", kind: "off", ...none };
  const a = mapRate(us, map);
  const b = mapRate(them, map);
  const sa = a && a.games >= 2 ? a : null;
  const sb = b && b.games >= 2 ? b : null;
  if (!sa || !sb) return { text: "Too few games", kind: "few", us: sa, them: sb };
  if (sa.pct - sb.pct >= 5) return { text: "We win more", kind: "us", us: sa, them: sb };
  if (sb.pct - sa.pct >= 5) return { text: "They win more", kind: "them", us: sa, them: sb };
  return { text: "Even", kind: "even", us: sa, them: sb };
}

export interface MapRecord {
  headline: string;
  /** "With the players they have now" (n of 1 or more), else null. */
  withNow: string | null;
  /** "With other players: 1 of 3." or "With other players they won 1 of 3.", else null. */
  withOthers: string | null;
  /** "One more game: line-up not known." and the like, else null. */
  unread: string | null;
  /** The day today's five was last confirmed ("Five last confirmed 2031-08-20."), else null: no five, or a producer that
   *  cannot say the day. It says nothing about the games in between (a newer game may have had no readable roster), so it never
   *  claims that the five played without a break. */
  confirmed: string | null;
  /** The games of today's players, newest first as the record has them. */
  games: RecordGame[];
  /** Columns of the list: up to 3 games one row each, 4 to 6 two columns, 7 or more three. */
  columns: 1 | 2 | 3;
}

/** The day (UTC, `YYYY-MM-DD`) today's five was last confirmed, or null when there is no five or no readable day. */
export function confirmedOn(side: RecordSide): string | null {
  const t = side.lineup ? momentOf(side.lineup.date) : null;
  return t === null ? null : `Five last confirmed ${new Date(t).toISOString().slice(0, 10)}.`;
}

const cap = (map: string) => map.charAt(0).toUpperCase() + map.slice(1);

/** The record of the pressed map (6.6). `team` is the short name of the side. */
export function recordOf(side: RecordSide, map: string, team: string): MapRecord {
  if (side.lineup === null) {
    // No verified five: no rate and no "today's players". Which kind of nothing it is comes from the producer.
    return {
      headline: side.lineup_missing === "no_prior_games" ? `${team} have no earlier games this season` : `${team}: their five cannot be read from their games`,
      withNow: null,
      withOthers: null,
      unread: null,
      confirmed: null,
      games: [],
      columns: 1,
    };
  }
  const all = gamesOn(side, map);
  const today = todayOn(side, map);
  const others = all.filter((g) => !today.includes(g));
  const M = cap(map);
  const n = today.length;
  const w = today.filter((g) => g.won).length;
  const x = others.filter((g) => g.won).length;
  let headline: string;
  if (all.length === 0) headline = `${team} have not played ${M} this season`;
  else if (n === 0) headline = `${team} have not played ${M} with today's players`;
  else if (n === 1) headline = `${team} ${w ? "won" : "lost"} their only game on ${M}`;
  else if (w === n || w === 0) headline = `${team} ${w ? "won" : "lost"} ${n === 2 ? "both" : `all ${n}`} on ${M}`;
  else headline = `${team} won ${w} of ${n} on ${M}`;
  const k = leftOutOn(side, map);
  // The same facts in words that do not claim more than is known: with games left out, "only" and "none" are "only known" and "no known".
  if (all.length === 0 && k > 0) headline = `${team}: ${k === 1 ? "one game" : `${k} games`} on ${M} cannot be read`;
  else if (n === 0 && all.length > 0 && k > 0) headline = `${team} have no known game on ${M} with today's players`;
  else if (n === 1 && k > 0) headline = `${team} ${w ? "won" : "lost"} their only known game on ${M}`;
  return {
    headline,
    withNow: n >= 1 ? "With the players they have now" : null,
    withOthers: others.length === 0 ? null : n >= 1 ? `With other players: ${x} of ${others.length}.` : `With other players they won ${x} of ${others.length}.`,
    unread: k >= 1 && all.length > 0 ? `${k === 1 ? "One more game" : `${k} more games`}: line-up not known.` : null,
    confirmed: confirmedOn(side),
    games: today,
    columns: n <= 3 ? 1 : n <= 6 ? 2 : 3,
  };
}
