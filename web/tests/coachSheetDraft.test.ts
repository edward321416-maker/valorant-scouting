import { test } from "node:test";
import assert from "node:assert/strict";
import { blankNotes, fresh, noteKey, startBook, type Book, type Plan } from "../src/path/coachPlan.ts";
import { createDraft, fixtureKey, type Fixture } from "../src/path/coachDraft.ts";
import {
  ORDER_IDS, chooseRow, freshSheet, planOf, setAnswer, setSide, shapeOf, situationKey, startSheets, theirTurnsBefore, walk,
  withEdits, type Order, type OrderId, type Sheet, type SheetBook,
} from "../src/path/coachSheet.ts";
import { SHEET_LIMIT, createSheetDraft, readSheets, sheetKey, writeSheets } from "../src/path/coachSheetDraft.ts";
import type { Five } from "../src/path/scrims/model.ts";

const f: Fixture = { series: "900001", us: "10", them: "11", cutoff: 100, pool: ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"] };
const NEW = sheetKey(f), OLD = fixtureKey(f);

function memory() {
  const values = new Map<string, string>(), writes: string[] = [];
  return {
    writes,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { writes.push("set " + key); values.set(key, raw); },
    removeItem: (key: string) => { writes.push("remove " + key); values.delete(key); },
  };
}
/** Locks that run only when the test says so, in the order asked. */
function queued() {
  const waiting: (() => void)[] = [], names: string[] = [];
  const locks = { request: async (name: string, write: () => void) => { names.push(name); waiting.push(write); } } as unknown as LockManager;
  return { locks, names, run: () => waiting.splice(0).forEach((write) => write()) };
}
const answer = (map: string) => (s: Sheet) => setAnswer(s, 0, [], map);
const line = (s: Sheet) => walk(s).line.map((x) => x.map);

/** An old draft, written by the old code itself. */
function oldTab(store: ReturnType<typeof memory>, A: Plan, B: Plan = fresh(), active: Book["active"] = "A") {
  const tab = createDraft(f, store);
  tab.save({ active, A, B });
  assert.equal(tab.snapshot().status, "Saved · This browser");
  return tab;
}
const v1: Plan = {
  ...fresh(), moves: [{ map: "corrode" }, { map: "bind" }, { map: "haven" }, { side: "Defense" }],
  notes: { "0:haven": { ...blankNotes(), attack: "Old call" } },
};
const v2: Plan = { ...fresh(), first: "them", format: "bo5", moves: [{ map: "bind" }, { map: "lotus" }, { map: "haven" }, { side: "Attack" }] };

const newer: Plan = { ...fresh(), format: "bo5", moves: [{ map: "sunset" }, { map: "bind" }] };

// Point 5
test("the new key carries the same list as the old one", () => {
  assert.equal(NEW, "coach-sheets:v1:" + OLD.slice("coach-plan:v1:".length));
  assert.equal(sheetKey({ ...f, pool: [...f.pool].reverse() }), NEW);
});

test("a saved sheet is read back by a new tab, whatever the order of the pool", () => {
  const store = memory();
  const tab = createSheetDraft(f, store);
  assert.equal(tab.snapshot().status, "Autosave · This browser");
  assert.deepEqual(tab.snapshot().book, startSheets());
  tab.press(answer("corrode"));
  assert.equal(tab.snapshot().status, "Saved · This browser");
  const book = tab.snapshot().book;
  assert.deepEqual(readSheets(store.getItem(NEW)!, f), book);
  assert.deepEqual(createSheetDraft({ ...f, pool: [...f.pool].reverse() }, store).snapshot().book, book);
  assert.equal(store.getItem(OLD), null);
  for (const other of [{ us: "12" }, { them: "12" }, { cutoff: 99 }, { series: "2" }, { cutoff: null }, { pool: [] }])
    assert.equal(readSheets(store.getItem(NEW)!, { ...f, ...other }), null);
});

test("an unusable fixture has no draft and writes nothing", () => {
  const store = memory();
  const tab = createSheetDraft({ ...f, pool: [] }, store);
  tab.press(answer("corrode"));
  assert.equal(tab.snapshot().status, "Draft unavailable");
  assert.deepEqual(store.writes, []);
});

// Point 3, each step through a reload
test("ban Corrode, their Bind, Haven; change the ban twice and back: the first line is there again", () => {
  const store = memory();
  const step = (change: (s: Sheet) => Sheet) => {
    createSheetDraft(f, store).press(change);
    return line(createSheetDraft(f, store).snapshot().book.A);
  };
  step(answer("corrode"));
  step((s) => chooseRow(s, 1, [], "bind"));
  assert.deepEqual(step((s) => setAnswer(s, 2, ["bind"], "haven")), ["corrode", "bind", "haven"]);
  assert.deepEqual(step(answer("bind")), ["bind"]);
  assert.deepEqual(step(answer("haven")), ["haven", "bind"]);
  assert.deepEqual(step(answer("corrode")), ["corrode", "bind", "haven"]);
});

/** A stored book with one part of Plan A's Bo3 order replaced. */
function broken(change: (data: Record<string, any>) => void) {
  const store = memory();
  const tab = createSheetDraft(f, store);
  tab.press((s) => chooseRow(setAnswer(s, 2, ["bind"], "haven"), 1, [], "bind"));
  const data = JSON.parse(store.getItem(NEW)!);
  change(data);
  return JSON.stringify(data);
}
const order = (change: (o: Record<string, any>) => void, id = "bo3:us") => broken((d) => change(d.book.A.orders[id]));

test("the reader takes only what the writer writes", () => {
  const good = broken(() => {});
  assert.ok(readSheets(good, f));
  const bad: Record<string, string> = {
    "unknown field of the entry": broken((d) => { d.summary = 1; }),
    "unknown field of the book": broken((d) => { d.book.C = d.book.A; }),
    "unknown field of a plan": broken((d) => { d.book.A.moves = []; }),
    "unknown field of an order": order((o) => { o.fill = {}; }),
    "version": broken((d) => { d.version = 2; }),
    "fixture": broken((d) => { d.fixture = OLD; }),
    "active": broken((d) => { d.book.active = "C"; }),
    "an order that does not exist": broken((d) => { d.book.A.orders["bo7:us"] = d.book.A.orders["bo3:us"]; }),
    "an order missing": broken((d) => { delete d.book.A.orders["bo5:us"]; }),
    "answer outside the pool": order((o) => { o.answers = { "0:": "pearl" }; }),
    "row outside the pool": order((o) => { o.rows = { "1:": ["pearl"] }; }),
    "situation outside the pool": order((o) => { o.answers = { "2:pearl": "haven" }; }),
    "side outside the pool": order((o) => { o.sides = { "0:pearl": "Attack" }; }),
    "answer on their turn": order((o) => { o.answers = { "1:": "haven" }; }),
    "answer on the decider": order((o) => { o.answers = { "6:bind,lotus,haven": "icebox" }; }),
    "row on our turn": order((o) => { o.rows = { "0:": ["haven"] }; }),
    "too few maps in the situation": order((o) => { o.answers = { "2:": "haven" }; }),
    "too many maps in the situation": order((o) => { o.answers = { "0:bind": "haven" }; }),
    "a map twice in the situation": order((o) => { o.answers = { "5:bind,bind": "haven" }; }, "bo3:them"),
    "an unsorted opening pair": order((o) => { o.answers = { "3:sunset,ascent,lotus": "haven" }; }, "upper-bo5:them:them"),
    "a key written another way": order((o) => { o.answers = { "02:bind": "haven" }; }),
    "an answer in its own situation": order((o) => { o.answers = { "2:bind": "bind" }; }),
    "a row in its own situation": order((o) => { o.rows = { "3:bind": ["lotus", "bind"] }; }),
    "an empty list": order((o) => { o.rows = { "1:": [] }; }),
    "a list with a map twice": order((o) => { o.rows = { "1:": ["bind", "bind"] }; }),
    "a list that is no list": order((o) => { o.rows = { "1:": "bind" }; }),
    "a side for a set that does not exist": order((o) => { o.sides = { "3:bind": "Attack" }; }),
    "a side that is no side": order((o) => { o.sides = { "0:bind": "Left" }; }),
    "no first team": broken((d) => { delete d.book.A.first; }),
    "upper team without the upper format": broken((d) => { d.book.A.upper = "us"; }),
    "the upper format without upper team": broken((d) => { d.book.A.format = "upper-bo5"; }),
    "a format that does not exist": broken((d) => { d.book.A.format = "bo7"; }),
    "a long call": broken((d) => { d.book.A.notes = { "0:bind": { ...blankNotes(), attack: "a".repeat(43) } }; }),
    "a note on a map outside the pool": broken((d) => { d.book.A.notes = { "0:pearl": blankNotes() }; }),
    "a sixth set of notes": broken((d) => { d.book.A.notes = { "5:bind": blankNotes() }; }),
    "a set open before the line is complete": broken((d) => { d.book.A.set = 1; }),
    "a set the format does not have": broken((d) => { d.book.A.set = 3; }),
    "a space": good.replace('{"version":1', '{"version": 1'),
    "a field twice": good.replace('"version":1', '"version":1,"version":1'),
    "not JSON": "{",
    "null": "null",
  };
  for (const [what, raw] of Object.entries(bad)) {
    assert.notEqual(raw, good, what);
    assert.equal(readSheets(raw, f), null, what);
    const store = memory();
    oldTab(store, v1);
    const old = store.getItem(OLD);
    store.setItem(NEW, raw);
    const before = store.writes.length;
    const tab = createSheetDraft(f, store);
    assert.equal(tab.snapshot().status, "Invalid draft · Not saved", what);
    assert.deepEqual(tab.snapshot().book, startSheets(), what + ": no fall back to the old draft");
    tab.press(answer("lotus"));
    tab.reset();
    assert.ok(tab.snapshot().status.includes("Not saved"), what);
    assert.equal(store.writes.length, before, what + ": nothing overwritten");
    assert.equal(store.getItem(NEW), raw);
    assert.equal(store.getItem(OLD), old);
  }
});

test("an answer that is only taken by our own earlier move is valid", () => {
  const store = memory();
  const tab = createSheetDraft(f, store);
  tab.press((s) => setAnswer(chooseRow(setAnswer(s, 0, [], "haven"), 1, [], "bind"), 2, ["bind"], "haven"));
  assert.equal(tab.snapshot().status, "Saved · This browser");
  assert.deepEqual(createSheetDraft(f, store).snapshot().book, tab.snapshot().book);
});

// The largest sheet: every answer, full row lists and sides of all eight orders, 35 notes with calls that all need escaping.
const longest: Fixture = { ...f, pool: ["fracture", "corrode", "summit", "breeze", "ascent", "sunset", "icebox"] };
const longFive: Five = ["brimstone", "deadlock", "chamber", "killjoy", "phoenix"];
function sequences(maps: readonly string[], length: number): string[][] {
  return length === 0 ? [[]] : sequences(maps, length - 1).flatMap((s) => maps.filter((m) => !s.includes(m)).map((m) => [...s, m]));
}
function largest() {
  const counts = { answers: 0, rows: 0, sides: 0 };
  const orders = Object.fromEntries(ORDER_IDS.map((id) => {
    const [format, first, upper] = id.split(":");
    const shape = shapeOf({ format, first, upper } as Pick<Sheet, "first" | "format" | "upper">);
    const result = { answers: {} as Record<string, string>, rows: {} as Record<string, string[]>, sides: {} as Record<string, "Defense"> };
    for (const [turn, { team }] of shape.turns.entries()) {
      for (const theirs of sequences(longest.pool, theirTurnsBefore(shape, turn))) {
        const free = longest.pool.filter((m) => !theirs.includes(m)), key = situationKey(shape, turn, theirs);
        if (team === "us") result.answers[key] = free[0];
        else result.rows[key] = free;
      }
    }
    shape.sets.forEach((_, set) => longest.pool.forEach((m) => { result.sides[noteKey(set, m)] = "Defense"; }));
    counts.answers += Object.keys(result.answers).length;
    counts.rows += Object.keys(result.rows).length;
    counts.sides += Object.keys(result.sides).length;
    return [id, result];
  })) as unknown as Record<OrderId, Order>;
  const notes = Object.fromEntries([0, 1, 2, 3, 4].flatMap((set) => longest.pool.map((m) => [noteKey(set, m), {
    Main: longFive, Sub: longFive, opponent: longFive, tier: "Main" as const, example: { Main: true as const, Sub: true as const },
    attack: "\u0001".repeat(42), defense: "\u001f".repeat(42),
  }])));
  const sheet: Sheet = { first: "them", format: "upper-bo5", upper: "them", set: 0, notes, orders };
  return { counts, book: { active: "A", A: sheet, B: structuredClone(sheet) } as SheetBook };
}

test("the largest sheet of both plans is under the limit, written and read back", () => {
  const { book, counts } = largest();
  assert.deepEqual(counts, { answers: 1330, rows: 484, sides: 252 });
  assert.equal(Object.keys(book.A.notes).length, 35);
  const raw = writeSheets(book, longest);
  assert.ok(raw.length < SHEET_LIMIT, "length " + raw.length);
  assert.ok(raw.length > 200000, "it is the large one: " + raw.length);
  assert.deepEqual(readSheets(raw, longest), book);
  const store = memory();
  createSheetDraft(longest, store).save(book);
  assert.deepEqual(createSheetDraft(longest, store).snapshot().book, book);
});

test("above the limit the edit stays in memory and storage keeps what it had", () => {
  assert.equal(SHEET_LIMIT, 500000);
  // A fixture whose key alone leaves room for the first save only.
  const probe = createSheetDraft(f, memory());
  probe.press(answer("corrode"));
  const room = SHEET_LIMIT - writeSheets(probe.snapshot().book, f).length;
  const full = { ...f, series: f.series + "x".repeat(room - 10) };
  const store = memory(), tab = createSheetDraft(full, store);
  tab.press(answer("corrode"));
  assert.equal(tab.snapshot().status, "Saved · This browser");
  const saved = store.getItem(tab.key)!;
  tab.press((s) => chooseRow(s, 1, [], "bind"));
  assert.equal(tab.snapshot().status, "Not saved · In memory only");
  assert.deepEqual(line(tab.snapshot().book.A), ["corrode", "bind"]);
  assert.equal(store.getItem(tab.key), saved);
  tab.refresh();
  assert.deepEqual(line(tab.snapshot().book.A), ["corrode", "bind"], "a refresh with nothing new keeps the edit");
  const over = writeSheets(tab.snapshot().book, full);
  assert.ok(over.length > SHEET_LIMIT);
  assert.equal(readSheets(over, full), null);
});

test("a second tab: compare and set, and the messages of the old screen", () => {
  const store = memory();
  const a = createSheetDraft(f, store);
  a.press(answer("corrode"));
  const b = createSheetDraft(f, store);
  a.press(answer("haven"));
  b.press(answer("lotus"));
  assert.equal(b.snapshot().status, "Another tab changed the draft · Edit not saved");
  assert.deepEqual(line(b.snapshot().book.A), ["haven"]);
  const watching = createSheetDraft(f, store);
  a.press(answer("sunset"));
  watching.heard("something else");
  assert.deepEqual(line(watching.snapshot().book.A), ["haven"]);
  watching.heard(NEW);
  assert.deepEqual(line(watching.snapshot().book.A), ["sunset"]);
  assert.equal(watching.snapshot().status, "Saved · This browser");
  a.reset();
  assert.equal(store.getItem(NEW), null);
  b.press(answer("lotus"));
  assert.equal(b.snapshot().status, "Another tab cleared the draft · Edit not saved");
  watching.heard(null);
  assert.equal(watching.snapshot().status, "Another tab cleared the draft");
  assert.deepEqual(watching.snapshot().book, startSheets());
  assert.equal(a.snapshot().status, "Autosave · This browser");
});

test("a save that waits for the lock loses to a change made meanwhile", () => {
  const store = memory(), gate = queued();
  const slow = createSheetDraft(f, store, gate.locks), fast = createSheetDraft(f, store);
  slow.press(answer("corrode"));
  assert.equal(slow.snapshot().status, "Saving…");
  fast.press(answer("haven"));
  gate.run();
  assert.equal(slow.snapshot().status, "Another tab changed the draft · Edit not saved");
  assert.deepEqual(line(slow.snapshot().book.A), ["haven"]);
  slow.press(answer("lotus"));
  gate.run();
  assert.equal(slow.snapshot().status, "Saved · This browser");
  assert.deepEqual(gate.names, [OLD, OLD], "the lock of the old code");
});

test("quota and blocked storage keep the edit in memory only", () => {
  const fail = () => { throw new Error(); };
  for (const store of [null, { ...memory(), getItem: fail }, { ...memory(), setItem: fail }]) {
    const tab = createSheetDraft(f, store);
    tab.press(answer("corrode"));
    tab.refresh();
    assert.deepEqual(line(tab.snapshot().book.A), ["corrode"]);
    assert.equal(tab.snapshot().status, "Not saved · In memory only");
  }
});

// Point 6
test("old drafts of both versions are read along their line, never written or deleted", () => {
  for (const [old, version] of [[v1, 1], [v2, 2]] as const) {
    const store = memory();
    oldTab(store, old, fresh(), "B");
    const raw = store.getItem(OLD)!;
    assert.equal(JSON.parse(raw).version, version);
    const tab = createSheetDraft(f, store);
    const { book, status } = tab.snapshot();
    assert.equal(status, "Autosave · This browser", "not saved before the first edit");
    assert.equal(book.active, "B");
    assert.deepEqual(planOf(book.A, f.pool), old);
    assert.deepEqual(planOf(book.B, f.pool), fresh());
    assert.equal(store.getItem(NEW), null);
    tab.save({ ...book, active: "A" });
    assert.equal(tab.snapshot().status, "Saved · This browser");
    assert.ok(store.getItem(NEW));
    tab.reset();
    assert.equal(store.getItem(OLD), raw);
    assert.deepEqual(store.writes.filter((w) => w.endsWith(OLD)), ["set " + OLD]);
  }
});

test("an old draft counts only while there is no new entry", () => {
  const store = memory();
  const old = oldTab(store, v1);
  const tab = createSheetDraft(f, store);
  tab.press(answer("lotus"));
  const saved = tab.snapshot();
  old.save({ ...startBook(), A: v2 });
  tab.heard(OLD);
  assert.equal(tab.snapshot(), saved);
  assert.deepEqual(line(createSheetDraft(f, store).snapshot().book.A), ["lotus", "bind", "haven"]);
  tab.press(answer("sunset"));
  assert.equal(tab.snapshot().status, "Saved · This browser");
});

test("an unreadable old draft is invalid and nothing is written", () => {
  const store = memory();
  store.setItem(OLD, "{");
  const tab = createSheetDraft(f, store);
  assert.equal(tab.snapshot().status, "Invalid draft · Not saved");
  tab.press(answer("corrode"));
  assert.deepEqual(store.writes, ["set " + OLD]);
});

test("an old tab writes between our reading and our first save", () => {
  for (const gate of [undefined, queued()]) {
    const store = memory();
    const old = oldTab(store, v1);
    const tab = createSheetDraft(f, store, gate?.locks);
    if (gate) tab.press(answer("lotus"));
    old.save({ ...startBook(), A: newer });
    const raw = store.getItem(OLD);
    if (gate) gate.run();
    else tab.press(answer("lotus"));
    assert.equal(tab.snapshot().status, "Another tab changed the draft · Edit not saved");
    assert.equal(store.getItem(NEW), null);
    assert.equal(store.getItem(OLD), raw);
    assert.deepEqual(planOf(tab.snapshot().book.A, f.pool), newer);
    // The event of that write arrives late: nothing more changes.
    const shown = tab.snapshot();
    tab.heard(OLD);
    assert.equal(tab.snapshot(), shown);
    tab.press(answer("lotus"));
    gate?.run();
    assert.equal(tab.snapshot().status, "Saved · This browser");
    assert.deepEqual(line(createSheetDraft(f, store).snapshot().book.A), ["lotus", "bind"]);
  }
});

test("a storage event of the old key refreshes while there is no new entry", () => {
  const store = memory();
  const old = oldTab(store, v1);
  const tab = createSheetDraft(f, store);
  old.save({ ...startBook(), A: v2 });
  tab.heard(OLD);
  assert.equal(tab.snapshot().status, "Autosave · This browser");
  assert.deepEqual(planOf(tab.snapshot().book.A, f.pool), v2);
  old.save(startBook());
  assert.equal(store.getItem(OLD), null);
  tab.heard(OLD);
  assert.equal(tab.snapshot().status, "Another tab cleared the draft");
  assert.deepEqual(tab.snapshot().book, startSheets());
});

test("two new tabs with their first save: the second one loses", () => {
  for (const gate of [undefined, queued()]) {
    const store = memory();
    oldTab(store, v1);
    const one = createSheetDraft(f, store, gate?.locks), two = createSheetDraft(f, store, gate?.locks);
    one.press(answer("lotus"));
    two.press(answer("sunset"));
    gate?.run();
    assert.equal(one.snapshot().status, "Saved · This browser");
    assert.equal(two.snapshot().status, "Another tab changed the draft · Edit not saved");
    assert.deepEqual(line(two.snapshot().book.A), ["lotus", "bind", "haven"]);
    assert.deepEqual(createSheetDraft(f, store).snapshot().book, one.snapshot().book);
    if (gate) assert.deepEqual(gate.names, [OLD, OLD]);
  }
});

test("a reset right away keeps an empty entry, so the old plan does not come back", () => {
  const store = memory();
  oldTab(store, v1);
  const raw = store.getItem(OLD);
  createSheetDraft(f, store).reset();
  assert.ok(store.getItem(NEW));
  assert.equal(store.getItem(OLD), raw);
  const reloaded = createSheetDraft(f, store);
  assert.deepEqual(reloaded.snapshot().book, startSheets());
  assert.equal(reloaded.snapshot().status, "Saved · This browser");
});

test("two empty plans of Team A us and Bo3 remove the entry; other settings stay saved", () => {
  const store = memory(), tab = createSheetDraft(f, store);
  tab.press(answer("corrode"));
  tab.reset();
  assert.equal(store.getItem(NEW), null);
  assert.equal(tab.snapshot().status, "Autosave · This browser");
  // Rows alone do not count, but this tab keeps them.
  tab.press((s) => chooseRow(s, 1, [], "bind"));
  assert.equal(store.getItem(NEW), null);
  assert.deepEqual(tab.snapshot().book.A.orders["bo3:us"].rows["1:"], ["bind"]);
  tab.configure({ first: "them" });
  assert.ok(store.getItem(NEW));
  tab.configure({ first: "us" });
  assert.equal(store.getItem(NEW), null);
  tab.configure({ format: "bo3" });
  assert.equal(store.getItem(NEW), null);
  tab.configure({ format: "bo5" });
  assert.ok(store.getItem(NEW));
  assert.equal(createSheetDraft(f, store).snapshot().book.B.format, "bo5");
});

test("reset and copy touch one plan; Set prep edits and the open plan are saved", () => {
  const store = memory(), tab = createSheetDraft(f, store);
  tab.press(answer("corrode"));
  tab.copy();
  assert.equal(tab.snapshot().book.active, "B");
  assert.deepEqual(tab.snapshot().book.B, tab.snapshot().book.A);
  tab.press((s) => setSide(s, 0, "haven", "Attack"));
  const B = tab.snapshot().book.B;
  tab.save({ ...tab.snapshot().book, active: "A" });
  const book = tab.snapshot().book;
  tab.save({ ...book, A: withEdits(book.A, { ...planOf(book.A, f.pool), notes: { "0:bind": blankNotes() } }) });
  tab.reset();
  assert.deepEqual(createSheetDraft(f, store).snapshot().book, { active: "A", A: freshSheet(), B });
});
