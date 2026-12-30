// SYNTHETIC PRODUCER CONTRACT for the cutoff rule of match_record.json:
//   a series counts only if its end is KNOWN, as a full moment, and lies STRICTLY BEFORE the preparation cutoff; the target series
//   never counts. A series that is still running, ends at the cutoff or later, or has no readable end is left out WHOLE, also its
//   maps that ended earlier. The filter comes FIRST: the latest line-up, the streak, the map counts and the win rates are all
//   made from the kept series only. A start time is never used to guess an end.
// This is a reference for the builder that writes the file (upstream, not in this site and not changed here): the site cannot
// enforce it, because a game row carries no end time. The site's reader only refuses what is impossible under the rule
// (record.ts, beforeTheCutoff). Pure; nothing is read from any data.
import { momentOf } from "../src/path/record.ts";

export interface SourceGame {
  game_number: number;
  map: string;
  started_at: string;
  /** The five players' ids; null, fewer than five or repeated ids when the roster cannot be read. */
  five: string[] | null;
  /** Rounds won, rounds lost, for the team the record is about. */
  score: [number, number];
}
export interface SourceSeries {
  series_id: string;
  /** When the whole series ended; absent, null or unreadable when unknown. */
  ended_at?: string | null;
  games: SourceGame[];
}

/** The end of a series as a moment, or null: it must be a full time (a bare date could be any hour of that day) and a real one. */
export function endOf(s: SourceSeries): number | null {
  if (typeof s.ended_at !== "string" || !/[T ]\d{2}:\d{2}/.test(s.ended_at)) return null;
  return momentOf(s.ended_at);
}

/** The series that may count for a record: end known and strictly before the cutoff, and not the target. */
export function keptSeries(all: readonly SourceSeries[], cutoff: string, target: string): SourceSeries[] {
  const c = momentOf(cutoff);
  if (c === null) return [];
  return all.filter((s) => {
    const e = endOf(s);
    return s.series_id !== target && e !== null && e < c;
  });
}

/** A game that can be used: exactly five different ids AND a start that is a real moment. Anything else is "unreadable": never completed,
 *  never guessed, and above all never given a date (a missing start is not 1970). */
export const readable = (g: Pick<SourceGame, "five" | "started_at">): g is { five: string[]; started_at: string } => momentOf(g.started_at) !== null && Array.isArray(g.five) && g.five.length === 5 && new Set(g.five).size === 5 && g.five.every((id) => typeof id === "string" && id !== "");

export type LineupMissing = "no_prior_games" | "roster_unknown";

export interface SideFacts {
  /** Eligible games with a readable five, newest first (what the record lists). */
  games: (SourceGame & { series_id: string; five: string[] })[];
  /** Eligible games whose roster cannot be read: counted, never attributed to any five. */
  unread: number;
  /** The five of the newest eligible game whose five is readable, and the day of THAT game (the day it was last
   *  confirmed), whatever newer unreadable games there are. Null when no eligible game has a readable five. */
  lineup: { players: string[]; date: string } | null;
  lineup_missing?: LineupMissing;
  /** Per map, from the games of the lineup's five only (verified games); other fives are listed apart. */
  perMap: Record<string, { games: number; won: number; rounds: number; roundsWon: number }>;
  otherFives: number;
  /** Games in a row with the lineup's five, from the newest eligible game. An unreadable game is a gap: it stops the count, and when
   *  the newest game is unreadable nothing is claimed (0). */
  inARow: number;
}

/** Everything the record says about one side, made from the kept series only (filter first). */
export function sideFacts(all: readonly SourceSeries[], cutoff: string, target: string): SideFacts {
  const eligible = keptSeries(all, cutoff, target)
    .flatMap((s) => s.games.map((g) => ({ ...g, series_id: s.series_id })))
    // Newest first. A game with no start has no place in this order: it is unreadable (left out, counted, a gap), so it is never sorted by a made-up time.
    .sort((a, b) => (momentOf(b.started_at) ?? 0) - (momentOf(a.started_at) ?? 0) || b.game_number - a.game_number);
  const games = eligible.filter(readable) as SideFacts["games"];
  const unread = eligible.length - games.length;
  const newest = games[0];
  const lineup = newest ? { players: [...newest.five].sort(), date: new Date(momentOf(newest.started_at)!).toISOString().slice(0, 10) } : null;
  const same = (g: Pick<SourceGame, "five" | "started_at">) => lineup !== null && readable(g) && [...g.five].sort().join("|") === lineup.players.join("|");
  let inARow = 0;
  // A game with no start cannot be placed in the order: it may be the newest, so no run is claimed at all.
  const undated = eligible.some((g) => momentOf(g.started_at) === null);
  for (const g of undated ? [] : eligible) {
    if (!same(g)) break;
    inARow++;
  }
  const perMap: SideFacts["perMap"] = {};
  for (const g of games.filter(same)) {
    const m = (perMap[g.map] ??= { games: 0, won: 0, rounds: 0, roundsWon: 0 });
    m.games++;
    m.won += g.score[0] > g.score[1] ? 1 : 0;
    m.rounds += g.score[0] + g.score[1];
    m.roundsWon += g.score[0];
  }
  const out: SideFacts = { games, unread, lineup, perMap, otherFives: games.filter((g) => !same(g)).length, inARow };
  if (!lineup) out.lineup_missing = eligible.length === 0 ? "no_prior_games" : "roster_unknown";
  return out;
}

export interface Reconciliation {
  source: number;
  excluded: { target: number; endUnknown: number; endAtOrAfterCutoff: number };
  eligible: number;
  listed: number;
  leftOut: number;
}

/** Every source game of a map is accounted for: source = excluded by the cutoff rule + listed + left out (unreadable roster). */
export function reconcile(all: readonly SourceSeries[], cutoff: string, target: string, map: string): Reconciliation {
  const c = momentOf(cutoff) ?? -Infinity;
  const r: Reconciliation = { source: 0, excluded: { target: 0, endUnknown: 0, endAtOrAfterCutoff: 0 }, eligible: 0, listed: 0, leftOut: 0 };
  for (const s of all) {
    const n = s.games.filter((g) => g.map === map);
    r.source += n.length;
    const e = endOf(s);
    if (s.series_id === target) r.excluded.target += n.length;
    else if (e === null) r.excluded.endUnknown += n.length;
    else if (!(e < c)) r.excluded.endAtOrAfterCutoff += n.length;
    else {
      r.eligible += n.length;
      r.listed += n.filter(readable).length;
      r.leftOut += n.filter((g) => !readable(g)).length;
    }
  }
  return r;
}

/** The WRONG order, kept only as a negative control: the cutoff applied to the games afterwards by their start, with every series
 *  trusted (what a start-only rule does). The tests must show that its numbers differ from the contract's where they should. */
export function sideFactsFilteredLate(all: readonly SourceSeries[], cutoff: string, target: string): SideFacts {
  const c = momentOf(cutoff) ?? 0;
  const startedBefore = all
    .filter((s) => s.series_id !== target)
    .map((s) => ({ ...s, games: s.games.filter((g) => (momentOf(g.started_at) ?? Infinity) < c) }));
  return sideFacts(startedBefore.map((s) => ({ ...s, ended_at: "1970-01-01T00:00:00Z" })), cutoff, target);
}
