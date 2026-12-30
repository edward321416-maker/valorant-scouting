import { test } from "node:test";
import assert from "node:assert/strict";
import { LoadError } from "../src/prep/loadState.ts";
import { eligibleFive, meetingRows, mapRate, readMatchRecord } from "../src/path/record.ts";
import { createRecordStore, recordNotice } from "../src/path/recordStore.ts";

// All synthetic: nothing here is a real match.
const prep = { as_of: { target_series_id: "900001", cutoff_utc: "2026-01-10T00:00:00Z" }, teams: { us: { team_id: "t1" }, them: { team_id: "t2" } } };
const player = (i: number) => ({ id: `p${i}`, name: `Player${i}`, agent: "omen" });
const five = [1, 2, 3, 4, 5].map(player);
const game = () => ({ date: "2026-01-05", series_id: "800001", game_number: 1, map: "Ascent", opponent: { id: "t9", name: "Foxes" }, five, score: [13, 9], won: true });
const side = (id: string) => ({ team_id: id, left_out: { Ascent: 1 }, lineup: { date: "2026-01-05", players: five }, games: [game()] });
const good = (over: Record<string, unknown> = {}) => ({
  schema_version: 1, kind: "match_record", target_series_id: "900001", as_of: { cutoff_utc: "2026-01-10T00:00:00Z" },
  us: side("t1"), them: side("t2"), ...over,
});

test("a record of this match is read", () => {
  assert.equal(readMatchRecord(good(), "900001", prep).us.games[0]!.score[0], 13);
});

const sideWith = (over: object) => ({ ...side("t1"), ...over });
const rejected: [string, unknown][] = [
  ["wrong kind", good({ kind: "match_path" })],
  ["schema_version 2", good({ schema_version: 2 })],
  ["another match", good({ target_series_id: "900002" })],
  ["another cutoff", good({ as_of: { cutoff_utc: "2026-01-11T00:00:00Z" } })],
  ["no as_of", good({ as_of: null })],
  ["us is another team", good({ us: side("t2") })],
  ["sides swapped", good({ us: side("t2"), them: side("t1") })],
  ["opponent as text", good({ us: sideWith({ games: [{ ...game(), opponent: "Foxes" }] }) })],
  ["game_number missing", good({ us: sideWith({ games: [{ ...game(), game_number: undefined }] }) })],
  ["won as text", good({ us: sideWith({ games: [{ ...game(), won: "yes" }] }) })],
  ["four players in five", good({ us: sideWith({ games: [{ ...game(), five: five.slice(0, 4) }] }) })],
  ["score not whole", good({ us: sideWith({ games: [{ ...game(), score: [13.5, 9] }] }) })],
  ["score as text", good({ them: sideWith({ games: [{ ...game(), score: ["13", "9"] }] }) })],
  ["games not a list", good({ us: sideWith({ games: {} }) })],
  ["left_out not counts", good({ us: sideWith({ left_out: { Ascent: "1" } }) })],
  ["lineup of four", good({ us: sideWith({ lineup: { date: null, players: five.slice(0, 4) } }) })],
  ["a list", []],
  ["empty body", null],
  ["html text", "<html></html>"],
];
for (const [name, raw] of rejected) {
  test(`unreadable: ${name}`, () => {
    assert.throws(() => readMatchRecord(raw, "900001", prep), (e: unknown) => e instanceof LoadError && e.message === "Not readable: 900001/match_record.json");
  });
}

test("a match whose own prep names another series is refused", () => {
  assert.throws(() => readMatchRecord(good(), "900001", { ...prep, as_of: { target_series_id: "900002", cutoff_utc: "2026-01-10T00:00:00Z" } }), LoadError);
});

// A transport the test resolves by hand.
function deferred() {
  const calls: { series: string; ok: (v: unknown) => void; fail: (e: unknown) => void }[] = [];
  const store = createRecordStore((series) => new Promise((ok, fail) => void calls.push({ series, ok, fail })));
  return { store, calls };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const p2 = { ...prep, as_of: { target_series_id: "900002", cutoff_utc: "2026-01-10T00:00:00Z" } };

test("idle, loading, ready; a ready record is kept and not asked for again", async () => {
  const { store, calls } = deferred();
  assert.equal(store.get("900001").phase, "idle");
  store.request("900001", prep);
  assert.equal(store.get("900001").phase, "loading");
  store.request("900001", prep); // already awaited
  assert.equal(calls.length, 1);
  calls[0]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
  store.request("900001", prep);
  store.retry("900001", prep);
  assert.equal(calls.length, 1);
});

test("a failure is not kept: a visit and a press ask again; one press is one request", async () => {
  const { store, calls } = deferred();
  store.request("900001", prep);
  calls[0]!.fail(new LoadError("900001/match_record.json", 404, "status"));
  await tick();
  assert.deepEqual(store.get("900001"), { phase: "failed", error: "404: 900001/match_record.json" });
  store.retry("900001", prep);
  store.retry("900001", prep); // pressed while waiting: no request
  assert.equal(calls.length, 2);
  assert.equal(store.get("900001").phase, "loading");
  calls[1]!.fail(new LoadError("900001/match_record.json", null, "network"));
  await tick();
  assert.deepEqual(store.get("900001"), { phase: "failed", error: "No answer: 900001/match_record.json" });
  store.request("900001", prep); // a new visit
  assert.equal(calls.length, 3);
  calls[2]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
});

test("an unreadable answer is a failed load, with no data left", async () => {
  const { store, calls } = deferred();
  store.request("900001", prep);
  calls[0]!.ok(good({ target_series_id: "900002" }));
  await tick();
  assert.deepEqual(store.get("900001"), { phase: "failed", error: "Not readable: 900001/match_record.json" });
});

test("an answer for another match never lands under this one (the record of B served for A)", async () => {
  const { store, calls } = deferred();
  store.request("900001", prep);
  store.request("900002", p2);
  calls[1]!.ok(good({ target_series_id: "900002" })); // B's file, B's request
  calls[0]!.ok(good({ target_series_id: "900002" })); // B's file served for A
  await tick();
  assert.equal(store.get("900002").phase, "ready");
  assert.equal(store.get("900001").phase, "failed");
  assert.equal(store.get("900001").phase === "failed" && store.get("900001").phase, "failed");
});

test("leaving for another match and back: a late answer fills only its own match; a failed retry of A does not touch B", async () => {
  const { store, calls } = deferred();
  store.request("900001", prep);
  calls[0]!.fail(new LoadError("900001/match_record.json", 500, "status"));
  await tick();
  store.retry("900001", prep); // pending, then the user goes to B
  store.request("900002", p2);
  calls[2]!.ok(good({ target_series_id: "900002" }));
  await tick();
  calls[1]!.fail(new LoadError("900001/match_record.json", 500, "status"));
  await tick();
  assert.equal(store.get("900002").phase, "ready");
  assert.equal(store.get("900001").phase, "failed");
  // Back on A, asked again; the answer now fills A.
  store.request("900001", prep);
  calls[3]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
});

test("switching map inside a match changes nothing: the state is per match, not per map", async () => {
  const { store, calls } = deferred();
  store.request("900001", prep);
  store.request("900001", prep); // the screen for another map mounts the same hook
  assert.equal(calls.length, 1);
  calls[0]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
});

test("listeners hear every change and can leave", async () => {
  const { store, calls } = deferred();
  let n = 0;
  const off = store.subscribe(() => n++);
  store.request("900001", prep);
  assert.equal(n, 1);
  calls[0]!.ok(good());
  await tick();
  assert.equal(n, 2);
  off();
  store.request("900002", p2);
  assert.equal(n, 2);
});

test("what a dependent part says: the file and cause, or plain loading, and nothing once ready", () => {
  assert.deepEqual(recordNotice({ phase: "loading" }), { text: "Loading games", detail: null, retry: false, role: "status" });
  assert.deepEqual(recordNotice({ phase: "idle" }), { text: "Loading games", detail: null, retry: false, role: "status" });
  const f = recordNotice({ phase: "failed", error: "404: 900001/match_record.json" })!;
  assert.equal(f.text, "404: 900001/match_record.json");
  assert.equal(f.retry, true);
  assert.equal(recordNotice({ phase: "ready", record: good() as never }), null);
  assert.ok(!/\d+\s*%|game\(s\)/.test(f.text));
});

// ---- leaving a match cancels what it awaited; a map change of the same match does not

function held() {
  const calls: { series: string; signal?: AbortSignal; ok: (v: unknown) => void; fail: (e: unknown) => void }[] = [];
  const store = createRecordStore((series, signal) => new Promise((ok, fail) => void calls.push({ series, signal, ok, fail })));
  return { store, calls };
}

test("A to B to A: A's awaited request is cancelled on B, a late answer of it is dropped, and the second visit asks once and gets its own answer", async () => {
  const { store, calls } = held();
  store.request("900001", prep);
  store.focus("900001");
  assert.equal(store.get("900001").phase, "loading");
  store.focus("900002"); // the person went to B
  store.request("900002", p2);
  assert.equal(calls[0]!.signal?.aborted, true, "the stale request was cancelled");
  assert.equal(store.get("900001").phase, "idle");
  // back to A: a new request, exactly one
  store.focus("900001");
  store.request("900001", prep);
  store.request("900001", prep);
  assert.equal(calls.filter((c) => c.series === "900001").length, 2);
  // the old request answers late (it cannot have been stopped in the network): dropped, the second request is still awaited
  calls[0]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "loading", "the stale answer did not fill A");
  calls[2]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
  assert.equal(store.get("900002").phase, "idle", "B was left again when A came back and had not answered");
});

test("a stale failure after the second visit started never shows; a stale good answer after a failed second visit never fills it", async () => {
  const { store, calls } = held();
  store.request("900001", prep);
  store.focus("900002");
  store.focus("900001");
  store.request("900001", prep); // second request
  calls[0]!.fail(new LoadError("900001/match_record.json", 500, "status")); // stale failure
  await tick();
  assert.equal(store.get("900001").phase, "loading");
  calls[1]!.fail(new LoadError("900001/match_record.json", 404, "status"));
  await tick();
  assert.deepEqual(store.get("900001"), { phase: "failed", error: "404: 900001/match_record.json" });
  calls[0]!.ok(good()); // the stale one answers well, after everything
  await tick();
  assert.equal(store.get("900001").phase, "failed", "a cancelled attempt never counts, even with data");
});

test("the same match with another map: nothing is cancelled, nothing is asked twice", async () => {
  const { store, calls } = held();
  for (let i = 0; i < 4; i++) {
    store.focus("900001"); // every map change of the same match asks the store again
    store.request("900001", prep);
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.signal?.aborted, false);
  calls[0]!.ok(good());
  await tick();
  assert.equal(store.get("900001").phase, "ready");
  store.focus("900002"); // a ready record is kept when the person leaves
  store.focus("900001");
  assert.equal(store.get("900001").phase, "ready");
  assert.equal(calls.length, 1);
});

test("a retry in flight is cancelled on leaving too, and a failed or ready record of another match is left as it is", async () => {
  const { store, calls } = held();
  store.request("900001", prep);
  calls[0]!.fail(new LoadError("900001/match_record.json", 500, "status"));
  await tick();
  store.request("900002", p2);
  calls[1]!.ok(good({ target_series_id: "900002" }));
  await tick();
  store.retry("900001", prep); // pending
  store.focus("900003");
  assert.equal(calls[2]!.signal?.aborted, true);
  assert.equal(store.get("900002").phase, "ready");
  assert.equal(store.get("900001").phase, "idle");
});

// ---- what a record must be before it is read: identity, duplicates, required names and agents, one score and win, one spelling of a map

const unreadable = (e: unknown) => e instanceof LoadError && e.message === "Not readable: 900001/match_record.json";
const gameWith = (over: Record<string, unknown>) => ({ ...game(), ...over });
const strict: [string, unknown][] = [
  ["duplicate players in a five", good({ us: sideWith({ games: [gameWith({ five: [player(1), player(2), player(3), player(4), player(1)] })] }) })],
  ["the same player twice by id with other names", good({ us: sideWith({ games: [gameWith({ five: [player(1), { ...player(1), name: "Other" }, player(3), player(4), player(5)] })] }) })],
  ["duplicate players in the line-up", good({ us: sideWith({ lineup: { date: null, players: [player(1), player(1), player(3), player(4), player(5)] } }) })],
  ["the same game twice", good({ us: sideWith({ games: [game(), game()] }) })],
  ["a player without a name", good({ us: sideWith({ games: [gameWith({ five: [{ id: "p1", agent: "omen" }, player(2), player(3), player(4), player(5)] })] }) })],
  ["a player with a blank name", good({ us: sideWith({ games: [gameWith({ five: [{ id: "p1", name: "  ", agent: "omen" }, player(2), player(3), player(4), player(5)] })] }) })],
  ["a player without an agent", good({ us: sideWith({ games: [gameWith({ five: [{ id: "p1", name: "P" }, player(2), player(3), player(4), player(5)] })] }) })],
  ["a player with a blank agent", good({ us: sideWith({ games: [gameWith({ five: [{ id: "p1", name: "P", agent: "" }, player(2), player(3), player(4), player(5)] })] }) })],
  ["a player in the line-up without a name", good({ us: sideWith({ lineup: { date: null, players: [{ id: "p1" }, player(2), player(3), player(4), player(5)] } }) })],
  ["an opponent without a name", good({ us: sideWith({ games: [gameWith({ opponent: { id: "t9", name: "" } })] }) })],
  ["a map name that is blank", good({ us: sideWith({ games: [gameWith({ map: " " })] }) })],
  ["a win with fewer rounds", good({ us: sideWith({ games: [gameWith({ score: [9, 13], won: true })] }) })],
  ["a loss with more rounds", good({ us: sideWith({ games: [gameWith({ score: [13, 9], won: false })] }) })],
  ["a level score", good({ us: sideWith({ games: [gameWith({ score: [12, 12], won: true })] }) })],
  ["two spellings of a map in the left-out counts", good({ us: sideWith({ left_out: { Ascent: 1, ascent: 1 } }) })],
  ["a fingerprint of another view", good({ as_of: { cutoff_utc: "2026-01-10T00:00:00Z", fingerprint: "b".repeat(64) } })],
  ["a scope of another view", good({ as_of: { cutoff_utc: "2026-01-10T00:00:00Z", scope: { leagues: ["Other League"], season: 2025 } } })],
  ["a scope that is not one", good({ as_of: { cutoff_utc: "2026-01-10T00:00:00Z", scope: "all" } })],
];
const viewPrep = { ...prep, as_of: { ...prep.as_of, fingerprint: "a".repeat(64), scope: { leagues: ["League A", "League B"], season: 2026 } } };
for (const [name, raw] of strict) {
  test(`unreadable: ${name}`, () => {
    assert.throws(() => readMatchRecord(raw, "900001", viewPrep), unreadable);
  });
}

test("the view the record names is the match's: the same fingerprint, the same scope in any order, or none stated, is read", () => {
  const as = (extra: Record<string, unknown>) => good({ as_of: { cutoff_utc: "2026-01-10T00:00:00Z", ...extra } });
  assert.ok(readMatchRecord(as({ fingerprint: "a".repeat(64) }), "900001", viewPrep), );
  assert.ok(readMatchRecord(as({ scope: { leagues: ["League B", "League A"], season: 2026 } }), "900001", viewPrep), );
  assert.ok(readMatchRecord(as({}), "900001", viewPrep), "a record that does not state them is read: no producer agrees to them yet");
  assert.ok(readMatchRecord(as({ fingerprint: "b".repeat(64) }), "900001", prep), "nothing to compare with: not invented");
});

test("a map is one map in any case: games and left-out counts are read under the lower-case name, the input is not changed", () => {
  const raw = good({ us: sideWith({ left_out: { Ascent: 2 }, games: [gameWith({ map: " Ascent " }), gameWith({ map: "BIND", game_number: 2 })] }) });
  const before = JSON.stringify(raw);
  const r = readMatchRecord(raw, "900001", prep);
  assert.deepEqual(r.us.games.map((x) => x.map), ["ascent", "bind"]);
  assert.deepEqual(r.us.left_out, { ascent: 2 });
  assert.equal(JSON.stringify(raw), before, "the answer of the network is not rewritten");
});

test("a five of five different players with names and agents is read (negative control for the strict cases above)", () => {
  assert.ok(readMatchRecord(good(), "900001", viewPrep), );
});

test("select by team ID, keep other-roster meetings once and out of the rate", () => {
  const direct = { ...game(), opponent: { id: "t1", name: "Alias" } };
  const old = { ...direct, game_number: 2, five: [...five.slice(1), player(6)] };
  const other = { ...game(), game_number: 3, opponent: { id: "t3", name: "Alias" } };
  const r = readMatchRecord(good({ them: { ...side("t2"), games: [direct, old, other] } }), "900001", prep);
  assert.deepEqual(meetingRows(r, "ascent").map((x) => [x.direct, x.counted]), [[true,true],[true,false],[false,true]]);
  assert.deepEqual(mapRate(r.them, "ascent"), { games: 2, won: 2, pct: 100 });
});

test("the independent opponent five still needs a complete earlier non-target game", () => {
  const valid = (g: ReturnType<typeof game>) => eligibleFive(g, "900001", prep.as_of.cutoff_utc);
  assert.ok(valid(game()));
  assert.equal(valid({ ...game(), date: prep.as_of.cutoff_utc }), false);
  assert.equal(valid({ ...game(), series_id: "900001" }), false);
  assert.equal(valid({ ...game(), five: five.slice(1) }), false);
});
