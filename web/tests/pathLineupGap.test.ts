// When a team's newest eligible game has an unreadable roster, the record uses the last verifiable
// complete five, says when it was last confirmed, and never attributes unknown rows to it. All synthetic.
//  - producer contract (tests/cutoff-producer.ts): the planned dependency, a reference the upstream builder must match
//  - reader and screen words (record.ts): what the site can check, and what it shows
import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmedOn, readMatchRecord, recordOf, todayOn, wordOf, type RecordFor, type RecordSide } from "../src/path/record.ts";
import { createRecordStore } from "../src/path/recordStore.ts";
import { readRecordSummary } from "../src/path/summary.ts";
import { reconcile, sideFacts, type SourceGame, type SourceSeries } from "./cutoff-producer.ts";
import { syntheticRecord } from "./record-fixture.ts";
import { syntheticSummary } from "./summary-fixture.ts";

const CUT = "2031-08-17T21:00:00Z";
const T = "900005";
const A = ["a1", "a2", "a3", "a4", "a5"];
const B = ["a1", "a2", "a3", "a4", "b5"];
const g = (n: number, map: string, day: string, five: string[] | null, won = true): SourceGame => ({ game_number: n, map, started_at: `${day}T12:00:00Z`, five, score: won ? [13, 8] : [8, 13] });
const ser = (id: string, day: string, games: SourceGame[]): SourceSeries => ({ series_id: id, ended_at: `${day}T20:00:00Z`, games });

// ---- producer contract

test("consecutive missing rows: the last verifiable five stands, dated by the game that confirmed it; no run is claimed across the gap", () => {
  const f = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A)]), ser("2", "2031-08-09", [g(1, "ascent", "2031-08-09", A)]), ser("3", "2031-08-12", [g(1, "ascent", "2031-08-12", null), g(2, "bind", "2031-08-12", A.slice(0, 4))]), ser("4", "2031-08-14", [g(1, "ascent", "2031-08-14", null)])], CUT, T);
  assert.deepEqual(f.lineup, { players: A, date: "2031-08-09" }, "the date is the confirming game's day, not the newest unreadable one");
  assert.equal(f.unread, 3);
  assert.equal(f.inARow, 0, "the newest game is unknown: no uninterrupted appearance is claimed");
  assert.deepEqual(f.perMap.ascent, { games: 2, won: 2, rounds: 42, roundsWon: 26 }, "the unknown rows are in no five's count");
  assert.equal(f.perMap.bind, undefined);
  assert.equal(f.lineup_missing, undefined);
});

test("a gap stops the streak even when the newer readable game is the same five", () => {
  const f = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A)]), ser("2", "2031-08-09", [g(1, "ascent", "2031-08-09", null)]), ser("3", "2031-08-12", [g(1, "ascent", "2031-08-12", A)])], CUT, T);
  assert.equal(f.inARow, 1);
  assert.equal(f.perMap.ascent!.games, 2, "both verified games count, the unknown one in between does not");
});

test("a substitution before the cutoff: the newer five wins, the older games are other players'", () => {
  const f = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A)]), ser("2", "2031-08-10", [g(1, "ascent", "2031-08-10", B)]), ser("3", "2031-08-13", [g(1, "ascent", "2031-08-13", null)])], CUT, T);
  assert.deepEqual(f.lineup, { players: B, date: "2031-08-10" });
  assert.equal(f.perMap.ascent!.games, 1);
  assert.equal(f.otherFives, 1);
});

test("no history against all missing: two different reasons", () => {
  assert.deepEqual(sideFacts([], CUT, T).lineup_missing, "no_prior_games");
  assert.equal(sideFacts([ser(T, "2031-08-01", [g(1, "ascent", "2031-08-01", A)])], CUT, T).lineup_missing, "no_prior_games", "only the target: nothing earlier");
  const none = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", null), g(2, "bind", "2031-08-05", [...A, "a6"])])], CUT, T);
  assert.equal(none.lineup, null);
  assert.equal(none.lineup_missing, "roster_unknown");
  assert.equal(none.unread, 2);
  assert.deepEqual(none.perMap, {}, "no five, no rate");
});

test("a repeated id or a short roster is not a complete five", () => {
  const f = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", ["a1", "a1", "a3", "a4", "a5"])])], CUT, T);
  assert.equal(f.lineup_missing, "roster_unknown");
});

test("cutoff boundaries: an unreadable game in a series that ended one second before the cutoff is a gap; a readable one ending at the cutoff does not exist", () => {
  const old = ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A)]);
  const justBefore: SourceSeries = { series_id: "2", ended_at: "2031-08-17T20:59:59Z", games: [g(1, "ascent", "2031-08-17", null)] };
  const atCut: SourceSeries = { series_id: "3", ended_at: CUT, games: [g(1, "ascent", "2031-08-17", B)] };
  const f = sideFacts([old, justBefore, atCut], CUT, T);
  assert.deepEqual(f.lineup, { players: A, date: "2031-08-05" }, "B is never today's five: its series did not end before the cutoff");
  assert.equal(f.unread, 1, "the unreadable game of the earlier series counts");
  assert.equal(f.inARow, 0);
});

test("date accuracy: the day is the confirming game's UTC day, even near midnight", () => {
  const late: SourceSeries = { series_id: "1", ended_at: "2031-08-10T03:00:00Z", games: [{ ...g(1, "ascent", "2031-08-09", A), started_at: "2031-08-09T23:30:00Z" }] };
  assert.equal(sideFacts([late], CUT, T).lineup?.date, "2031-08-09");
});

test("source reconciliation: every source game is listed, left out or excluded for a named reason", () => {
  const all = [
    ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A), g(2, "ascent", "2031-08-05", null)]),
    ser(T, "2031-08-02", [g(1, "ascent", "2031-08-02", A)]), // the target
    { series_id: "3", ended_at: null, games: [g(1, "ascent", "2031-08-06", A)] }, // end unknown
    { series_id: "4", ended_at: CUT, games: [g(1, "ascent", "2031-08-06", A)] }, // ends at the cutoff
    { series_id: "5", ended_at: "2031-08-20T00:00:00Z", games: [g(1, "ascent", "2031-08-16", A), g(2, "bind", "2031-08-16", A)] }, // late
  ] as SourceSeries[];
  const r = reconcile(all, CUT, T, "ascent");
  assert.deepEqual(r, { source: 6, excluded: { target: 1, endUnknown: 1, endAtOrAfterCutoff: 2 }, eligible: 2, listed: 1, leftOut: 1 });
  assert.equal(r.source, r.excluded.target + r.excluded.endUnknown + r.excluded.endAtOrAfterCutoff + r.listed + r.leftOut);
  const f = sideFacts(all, CUT, T);
  assert.equal(f.games.filter((x) => x.map === "ascent").length, r.listed);
  assert.equal(f.unread, r.leftOut, "the same left-out count the record would carry");
});

test("a game with no start is not 1970: it is unreadable, never the confirming game, never dated, and no run is claimed", () => {
  const undated = (n: number, map: string, five: string[] | null): SourceGame => ({ ...g(n, map, "2031-08-12", five), started_at: undefined as unknown as string });
  const f = sideFacts([ser("1", "2031-08-05", [g(1, "ascent", "2031-08-05", A)]), ser("2", "2031-08-12", [undated(1, "ascent", B)])], CUT, T);
  assert.deepEqual(f.lineup, { players: A, date: "2031-08-05" }, "the dated game confirms; the undated one with a complete five does not become the line-up");
  assert.equal(f.unread, 1, "counted as left out");
  assert.equal(f.inARow, 0, "it may be the newest: nothing is claimed");
  assert.equal(f.perMap.ascent!.games, 1);
  // alone, an undated game gives no line-up and no date at all: not 1970-01-01
  const only = sideFacts([ser("1", "2031-08-12", [undated(1, "ascent", A)])], CUT, T);
  assert.equal(only.lineup, null);
  assert.equal(only.lineup_missing, "roster_unknown");
  for (const bad of [undefined, null, "", "soon", "2031-02-30"]) {
    const r = sideFacts([ser("1", "2031-08-12", [{ ...g(1, "ascent", "2031-08-12", A), started_at: bad as unknown as string }])], CUT, T);
    assert.equal(r.lineup, null, String(bad));
    assert.ok(!JSON.stringify(r).includes("1970"), `no 1970 for ${String(bad)}`);
  }
  // negative control: the old reading (a missing start is time 0) would have dated the line-up 1970-01-01
  assert.equal(new Date(0).toISOString().slice(0, 10), "1970-01-01");
  assert.ok(reconcile([ser("1", "2031-08-12", [undated(1, "ascent", A)])], CUT, T, "ascent").leftOut === 1, "the source reconciliation counts it as left out");
});

// ---- reader and words

const prep = { as_of: { target_series_id: T, cutoff_utc: CUT }, teams: { us: { team_id: "1" }, them: { team_id: "2" } }, maps: [{ map: "ascent" }, { map: "bind" }] } as unknown as RecordFor & { maps: { map: string }[] };
const base = () => syntheticRecord(prep);
const withThem = (them: Record<string, unknown>) => ({ ...base(), them: { ...base().them, ...them } });
const reads = (raw: unknown) => {
  try {
    readMatchRecord(raw, T, prep);
    return true;
  } catch {
    return false;
  }
};
const noFive = (reason: unknown, left: Record<string, number> = {}) => ({ lineup: null, games: [], left_out: left, lineup_missing: reason });

test("reader: no five needs a reason and no games; a five has no reason; a date is a real day or null", () => {
  assert.equal(reads(withThem(noFive("roster_unknown", { ascent: 2 }))), true);
  assert.equal(reads(withThem(noFive("no_prior_games"))), true);
  assert.equal(reads(withThem(noFive(undefined))), false, "no reason");
  assert.equal(reads(withThem(noFive("other"))), false, "unknown reason");
  assert.equal(reads(withThem(noFive("no_prior_games", { ascent: 1 }))), false, "no prior games, yet games left out");
  assert.equal(reads(withThem({ lineup: null, lineup_missing: "roster_unknown" })), false, "no five but games listed");
  assert.equal(reads(withThem({ lineup_missing: "roster_unknown" })), false, "a five and a reason");
  const l = base().them.lineup!;
  assert.equal(reads(withThem({ lineup: { ...l, date: null } })), true, "no date: the line is simply not shown");
  assert.equal(reads(withThem({ lineup: { ...l, date: "soon" } })), false);
  assert.equal(reads(withThem({ lineup: { ...l, date: "2031-02-30" } })), false);
});

test("words: the three kinds of nothing and the date line", () => {
  const r = base();
  assert.equal(recordOf({ ...r.them, ...noFive("no_prior_games") } as RecordSide, "ascent", "Them").headline, "Them have no earlier games this season");
  const unknown = recordOf({ ...r.them, ...noFive("roster_unknown", { ascent: 3 }) } as RecordSide, "ascent", "Them");
  assert.equal(unknown.headline, "Them: their five cannot be read from their games");
  assert.deepEqual([unknown.withNow, unknown.withOthers, unknown.unread, unknown.confirmed, unknown.games.length], [null, null, null, null, 0], "no rate, no list, nothing invented");
  const day = r.them.lineup!.date!;
  assert.equal(recordOf(r.them, "ascent", "Them").confirmed, `Five last confirmed ${day}.`);
  assert.equal(confirmedOn({ ...r.them, lineup: { ...r.them.lineup!, date: null } }), null, "no date from the producer: no line, no made-up day");
  assert.equal(confirmedOn({ ...r.them, lineup: { ...r.them.lineup!, date: "2031-08-09T23:30:00-05:00" } }), "Five last confirmed 2031-08-10.", "the UTC day");
});

test("differing sides: one side without a five turns the card word to too few games, the other side's panel stays whole", () => {
  const r = base();
  const none = { ...r.them, ...noFive("roster_unknown", { ascent: 2 }) } as RecordSide;
  assert.deepEqual(todayOn(none, "ascent"), []);
  assert.ok(recordOf(r.us, "ascent", "Us").games.length > 0, "our list is whole when only theirs is unknown");
  assert.equal(wordOf(r.us, none, "ascent").text, "Too few games", "not 'They don't play it'");
  const noneUs = { ...r.us, ...noFive("no_prior_games") } as RecordSide;
  assert.equal(wordOf(noneUs, r.them, "ascent").text, "Too few games", "not 'We don't play it'");
  assert.equal(wordOf(noneUs, none, "ascent").kind, "few");
});

test("a late answer for another match never shows its line-up date under this one", async () => {
  const calls: { ok: (v: unknown) => void }[] = [];
  const store = createRecordStore(() => new Promise((ok) => void calls.push({ ok })));
  const prepB = { ...prep, as_of: { target_series_id: "900006", cutoff_utc: CUT } };
  store.request(T, prep);
  store.request("900006", prepB);
  const forB = syntheticRecord(prepB);
  forB.target_series_id = "900006";
  calls[1]!.ok(forB);
  calls[0]!.ok(forB); // B's file for A
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(store.get("900006").phase, "ready");
  assert.equal(store.get(T).phase, "failed", "A did not take B's record and so none of B's dates");
});

// ---- the public summary keeps its allowlist: no dates, ids, names, details (the full set of cases: pathSummary.test.ts)

test("summary: a date, an id, a name, or a reason of the detailed record is refused", () => {
  const sp = { maps: [{ map: "ascent" }, { map: "bind" }] };
  const side = (extra: Record<string, unknown>) => ({ us: { maps: {}, ...extra }, them: { maps: {} } });
  for (const extra of [{ lineup_missing: "roster_unknown" }, { lineup_date: "2031-08-09" }, { confirmed_on: "2031-08-09" }, { lineup: { date: "2031-08-09" } }, { player_ids: ["a1"] }, { name: "x" }, { team_id: "1" }]) {
    assert.throws(() => readRecordSummary(syntheticSummary(sp, side(extra)), "slot-1", sp));
  }
  readRecordSummary(syntheticSummary(sp), "slot-1", sp);
});
