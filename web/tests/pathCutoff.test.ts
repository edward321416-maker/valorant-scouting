// The cutoff rule of match_record.json: only series that fully ended strictly before the cutoff, never
// the target, a whole series in or out, filter before line-up, streak, map counts and rates. Two halves, all synthetic:
//  - the producer contract (tests/cutoff-producer.ts), a reference the upstream builder must match: planned dependency, not built here
//  - the reader (record.ts), which refuses what the rule makes impossible and cannot see the end times
import assert from "node:assert/strict";
import { test } from "node:test";
import { momentOf, readMatchRecord, type RecordFor } from "../src/path/record.ts";
import { endOf, keptSeries, sideFacts, sideFactsFilteredLate, type SourceSeries } from "./cutoff-producer.ts";
import { syntheticRecord } from "./record-fixture.ts";

const CUT = "2031-08-17T21:00:00Z";
const T = "900005";
const game = (n: number, map: string, started: string, five: string[], won = true) => ({ game_number: n, map, started_at: started, five, score: (won ? [13, 8] : [8, 13]) as [number, number] });
const A = ["a1", "a2", "a3", "a4", "a5"];
const B = ["a1", "a2", "a3", "a4", "b5"];
const ser = (id: string, ended: string | null | undefined, games = [game(1, "ascent", "2031-08-10T12:00:00Z", A)]): SourceSeries => ({ series_id: id, ended_at: ended, games });
const ids = (all: SourceSeries[]) => keptSeries(all, CUT, T).map((s) => s.series_id);

test("moments: strict forms, equal instants in other zones are equal, impossible days are not moments", () => {
  assert.equal(momentOf("2031-08-17T21:00:00Z"), momentOf("2031-08-17T22:00:00+01:00"));
  assert.equal(momentOf("2031-08-17T21:00:00Z"), momentOf("2031-08-18T06:00:00+09:00"));
  assert.equal(momentOf("2031-08-17T21:00:00"), momentOf("2031-08-17T21:00:00Z"), "no zone means UTC, as in match_cutoff.mjs");
  assert.equal(momentOf("2031-08-17T21:00:00.000Z"), momentOf("2031-08-17T21:00:00Z"));
  assert.equal(momentOf("2031-08-17"), Date.UTC(2031, 7, 17));
  for (const bad of ["", "soon", "2031-02-30", "2031-13-01", "2031-08-17T24:00:00Z", "2031-08-17T21:60:00Z", "17/08/2031", "2031-08-17T21:00:00+9", null, undefined, 5]) assert.equal(momentOf(bad), null, String(bad));
});

test("producer: a series ending just before the cutoff counts, one ending at it or after does not", () => {
  assert.deepEqual(ids([ser("1", "2031-08-17T20:59:59Z")]), ["1"], "one second before");
  assert.deepEqual(ids([ser("1", "2031-08-17T21:00:00Z")]), [], "equal is not before");
  assert.deepEqual(ids([ser("1", "2031-08-17T21:00:01Z")]), [], "one second after");
  assert.deepEqual(ids([ser("1", "2031-08-17T21:00:00.000Z")]), [], "equal with milliseconds");
  assert.deepEqual(ids([ser("1", "2031-08-17T20:59:59.999Z")]), ["1"], "a millisecond before");
});

test("producer: the same instant in another zone is judged by the instant, not by the words", () => {
  assert.deepEqual(ids([ser("1", "2031-08-17T22:00:00+01:00")]), [], "equal instant, +01:00");
  assert.deepEqual(ids([ser("2", "2031-08-17T21:59:59+01:00")]), ["2"], "one second before, +01:00");
  assert.deepEqual(ids([ser("3", "2031-08-18T06:00:00+09:00")]), [], "equal instant, +09:00 (the next day by the clock)");
  assert.deepEqual(ids([ser("4", "2031-08-17T16:00:00-05:00")]), [], "equal instant, -05:00");
  assert.deepEqual(ids([ser("5", "2031-08-17T15:59:59-05:00")]), ["5"], "one second before, -05:00");
  assert.deepEqual(ids([ser("6", "2031-08-17T21:00:00")]), [], "no zone is UTC: equal");
});

test("producer: an end that is missing or unreadable is not guessed; a start never stands for an end", () => {
  const started = [game(1, "ascent", "2031-01-01T10:00:00Z", A)]; // started long before: still no end, still out
  for (const e of [undefined, null, "", "soon", "2031-02-30T10:00:00Z", "2031-08-10", "yesterday"]) {
    assert.deepEqual(ids([ser("1", e as string | null | undefined, started)]), [], `end ${JSON.stringify(e)}`);
  }
  assert.equal(endOf(ser("1", "2031-08-10")), null, "a bare date is not a moment of the end (any hour of that day)");
  assert.notEqual(endOf(ser("1", "2031-08-10T09:30:00Z")), null);
});

test("producer: a series that crosses the cutoff is out whole, also its maps that ended earlier", () => {
  const crossing = ser("1", "2031-08-17T23:00:00Z", [
    game(1, "ascent", "2031-08-17T10:00:00Z", B), // this map ended hours before the cutoff
    game(2, "bind", "2031-08-17T12:00:00Z", B),
    game(3, "haven", "2031-08-17T20:30:00Z", B), // ... and this one runs over it
  ]);
  const older = ser("2", "2031-08-10T18:00:00Z", [game(1, "ascent", "2031-08-10T12:00:00Z", A, false)]);
  assert.deepEqual(ids([crossing, older]), ["2"]);
  const f = sideFacts([crossing, older], CUT, T);
  assert.deepEqual(f.games.map((g) => `${g.series_id}/${g.map}`), ["2/ascent"], "no map of the crossing series is listed");
  assert.deepEqual(f.lineup?.players, A, "the crossing series does not define today's players");
  assert.deepEqual(Object.keys(f.perMap), ["ascent"]);
  assert.deepEqual(f.perMap.ascent, { games: 1, won: 0, rounds: 21, roundsWon: 8 }, "its counts and rate come from the kept series only");
  assert.equal(f.inARow, 1);
});

test("producer: the target series never counts, whatever its own end says", () => {
  assert.deepEqual(ids([ser(T, "2031-08-01T00:00:00Z"), ser("1", "2031-08-02T00:00:00Z")]), ["1"]);
  assert.deepEqual(sideFacts([ser(T, "2031-08-01T00:00:00Z")], CUT, T).games, []);
});

test("producer: filter first: a newest game of an unfinished series changes neither line-up, streak, counts nor rates", () => {
  const kept1 = ser("1", "2031-08-08T20:00:00Z", [game(1, "ascent", "2031-08-08T12:00:00Z", A), game(2, "bind", "2031-08-08T14:00:00Z", A)]);
  const kept2 = ser("2", "2031-08-12T20:00:00Z", [game(1, "ascent", "2031-08-12T12:00:00Z", A, false)]);
  const running = ser("3", null, [game(1, "ascent", "2031-08-17T20:00:00Z", B), game(2, "ascent", "2031-08-17T20:30:00Z", B)]);
  const after = ser("4", "2031-08-19T20:00:00Z", [game(1, "bind", "2031-08-18T12:00:00Z", B)]);
  const f = sideFacts([kept1, kept2, running, after], CUT, T);
  assert.deepEqual(f, sideFacts([kept1, kept2], CUT, T), "the same facts as if the other series did not exist");
  assert.deepEqual(f.lineup?.players, A);
  assert.equal(f.inARow, 3, "the streak is not broken by the unfinished series' five");
  assert.deepEqual(f.perMap.ascent, { games: 2, won: 1, rounds: 42, roundsWon: 21 });
  assert.deepEqual(f.perMap.bind, { games: 1, won: 1, rounds: 21, roundsWon: 13 });
});

test("negative control: filtering the games by their start afterwards (the old rule) gives other numbers, so the order matters", () => {
  const kept = ser("1", "2031-08-12T20:00:00Z", [game(1, "ascent", "2031-08-12T12:00:00Z", A)]);
  const crossing = ser("2", "2031-08-18T01:00:00Z", [game(1, "ascent", "2031-08-17T10:00:00Z", B), game(2, "ascent", "2031-08-17T12:00:00Z", B)]);
  const right = sideFacts([kept, crossing], CUT, T);
  const late = sideFactsFilteredLate([kept, crossing], CUT, T);
  assert.deepEqual(right.lineup?.players, A);
  assert.deepEqual(late.lineup?.players, B, "a start-only rule lets the crossing series define today's players");
  assert.ok(JSON.stringify(late.perMap) !== JSON.stringify(right.perMap), "the map counts differ");
  assert.ok(late.inARow !== right.inARow, `the streak differs (${late.inARow} against ${right.inARow})`);
});

// ---- the reader

const prepOf = (cut: string) => ({ as_of: { target_series_id: T, cutoff_utc: cut }, teams: { us: { team_id: "1" }, them: { team_id: "2" } }, maps: [{ map: "ascent" }, { map: "bind" }] }) as unknown as RecordFor & { maps: { map: string }[] };
const recordWith = (cut: string, edit: (r: ReturnType<typeof syntheticRecord>) => void = () => {}) => {
  const r = syntheticRecord(prepOf(cut));
  r.target_series_id = T;
  edit(r);
  return r;
};
const reads = (cut: string, edit?: (r: ReturnType<typeof syntheticRecord>) => void) => {
  try {
    readMatchRecord(recordWith(cut, edit), T, prepOf(cut));
    return true;
  } catch {
    return false;
  }
};

test("reader: a record of games before the cutoff is read", () => assert.equal(reads(CUT), true));

test("reader: a game of the target series is refused, on either side", () => {
  assert.equal(reads(CUT, (r) => { r.us.games[0]!.series_id = T; }), false);
  assert.equal(reads(CUT, (r) => { r.them.games[0]!.series_id = T; }), false);
});

test("reader: a game starting just before the cutoff is read, at it or after is refused (also in other zones)", () => {
  const set = (d: string) => (r: ReturnType<typeof syntheticRecord>) => { r.them.games[0]!.date = d; };
  assert.equal(reads(CUT, set("2031-08-17T20:59:59Z")), true);
  assert.equal(reads(CUT, set("2031-08-17T21:59:59+01:00")), true);
  assert.equal(reads(CUT, set("2031-08-17T21:00:00Z")), false, "equal");
  assert.equal(reads(CUT, set("2031-08-17T22:00:00+01:00")), false, "equal in another zone");
  assert.equal(reads(CUT, set("2031-08-18T06:00:00+09:00")), false, "equal, next day by the clock");
  assert.equal(reads(CUT, set("2031-08-17T21:00:01Z")), false, "after");
  assert.equal(reads(CUT, set("2031-08-20")), false, "a later day");
  assert.equal(reads(CUT, set("2031-08-17")), true, "a bare day starts at midnight: before a 21:00 cutoff (the reader cannot know more)");
});

test("reader: missing or invalid dates are refused", () => {
  for (const d of ["", "soon", "2031-02-30", "17.08.2031"]) assert.equal(reads(CUT, (r) => { r.us.games[0]!.date = d; }), false, JSON.stringify(d));
  assert.equal(reads(CUT, (r) => { delete (r.us.games[0] as { date?: string }).date; }), false, "no date");
  assert.equal(reads("not a time"), false, "an unreadable cutoff reads nothing");
});

test("reader: a line-up day at or after the cutoff is refused, a missing line-up day (null) is allowed", () => {
  assert.equal(reads(CUT, (r) => { r.us.lineup!.date = "2031-08-17T21:00:00Z"; }), false);
  assert.equal(reads(CUT, (r) => { r.us.lineup!.date = "2031-08-17T20:00:00Z"; }), true);
  assert.equal(reads(CUT, (r) => { r.us.lineup!.date = null; }), true);
});

test("reader: what it cannot see stays the producer's: a game starting before the cutoff in a series that ended after it is read", () => {
  // The row has no end time. This is the documented gap (spec 15.1): only the builder, with tests/cutoff-producer.ts as its contract, closes it.
  assert.equal(reads(CUT, (r) => { r.them.games[0]!.date = "2031-08-17T20:30:00Z"; }), true);
});
