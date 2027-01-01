import { test } from "node:test";
import assert from "node:assert/strict";
import { blankNotes, fresh, startBook } from "../src/path/coachPlan.ts";
import { createDraft, type Fixture } from "../src/path/coachDraft.ts";
import { chooseRow, freshSheet, planOf, setAnswer, setSide, walk, withEdits, type Sheet } from "../src/path/coachSheet.ts";
import { createSheetDraft } from "../src/path/coachSheetDraft.ts";

const f: Fixture = { series: "900001", us: "10", them: "11", cutoff: 100, pool: ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"] };

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { values.set(key, raw); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
type Draft = ReturnType<typeof createSheetDraft>;
const open = (draft: Draft) => { const { book } = draft.snapshot(); return book[book.active]; };
const show = (draft: Draft, active: "A" | "B") => draft.save({ ...draft.snapshot().book, active });
/** Settings, answers, rows and sides: what one step holds. */
const veto = ({ first, format, upper, orders }: Sheet) => structuredClone({ first, format, upper, orders });
const answer = (map: string) => (s: Sheet) => setAnswer(s, 0, [], map);

// Point 8
test("undo takes back one press at a time", () => {
  const store = memory(), draft = createSheetDraft(f, store);
  assert.equal(draft.snapshot().canUndo, false);
  const presses: [string, () => void][] = [
    ["answer", () => draft.press(answer("corrode"))],
    ["chosen row", () => draft.press((s) => chooseRow(s, 1, [], "bind"))],
    ["answer with the move to the next row", () => draft.press((s) => chooseRow(setAnswer(s, 2, ["bind"], "haven"), 1, [], "lotus"))],
    ["fill", () => draft.press((s) => ["ascent", "icebox", "sunset"].reduce((x, m) => setAnswer(x, 2, [m], "haven"), s))],
    ["side", () => draft.press((s) => setSide(s, 0, "haven", "Defense"))],
    ["last map", () => draft.press((s) => chooseRow(s, 5, ["lotus", "ascent"], "sunset"))],
    ["format", () => draft.configure({ format: "upper-bo5" })],
    ["upper team", () => draft.configure({ upper: "them" })],
    ["Team A", () => draft.configure({ first: "them" })],
  ];
  const before: ReturnType<typeof veto>[] = [];
  for (const [what, press] of presses) {
    before.push(veto(open(draft)));
    press();
    assert.notEqual(JSON.stringify(veto(open(draft))), JSON.stringify(before.at(-1)), what);
    assert.equal(draft.snapshot().canUndo, true, what);
  }
  for (const [what] of presses.reverse()) {
    draft.undo();
    assert.deepEqual(veto(open(draft)), before.pop(), what);
    assert.deepEqual(createSheetDraft(f, store).snapshot().book.A, open(draft), what + " is saved");
  }
  assert.deepEqual(open(draft), freshSheet(), "to the very start: no format field is left behind");
  assert.equal(draft.snapshot().canUndo, false);
  const shown = draft.snapshot();
  draft.undo();
  assert.equal(draft.snapshot(), shown, "nothing to undo");
});

test("Plan A and B have their own steps; choosing a plan is no step and a press without change is none", () => {
  const draft = createSheetDraft(f, memory());
  draft.press(answer("corrode"));
  draft.press(answer("corrode"));
  show(draft, "B");
  assert.equal(draft.snapshot().canUndo, false);
  draft.press(answer("haven"));
  show(draft, "A");
  draft.undo();
  assert.deepEqual(open(draft), freshSheet());
  assert.equal(draft.snapshot().canUndo, false);
  assert.deepEqual(walk(draft.snapshot().book.B).used, ["haven"]);
  show(draft, "B");
  assert.equal(draft.snapshot().canUndo, true);
});

test("the steps stay while this tab lives and are gone after a reload", () => {
  const store = memory(), draft = createSheetDraft(f, store);
  draft.press(answer("corrode"));
  draft.refresh(); // what a page does when it opens again
  assert.equal(draft.snapshot().canUndo, true);
  assert.equal(createSheetDraft(f, store).snapshot().canUndo, false);
});

test("at most 100 steps", () => {
  const draft = createSheetDraft(f, memory());
  for (let i = 0; i < 130; i++) draft.press(answer(i % 2 ? "haven" : "corrode"));
  let steps = 0;
  while (draft.snapshot().canUndo) {
    draft.undo();
    steps++;
  }
  assert.equal(steps, 100);
  assert.deepEqual(walk(open(draft)).used, ["haven"], "the state after the 30th press");
});

test("undo leaves agents, calls and examples as they are now", () => {
  const draft = createSheetDraft(f, memory());
  draft.press(answer("corrode"));
  draft.press((s) => chooseRow(s, 1, [], "bind"));
  const notes = { "0:haven": { ...blankNotes(), attack: "written later", Main: ["omen", null, null, null, null] as const } };
  const { book } = draft.snapshot();
  draft.save({ ...book, A: withEdits(book.A, { ...planOf(book.A, f.pool), notes }) });
  draft.undo();
  assert.deepEqual(open(draft).notes, notes);
  assert.deepEqual(walk(open(draft)).used, ["corrode"]);
  draft.undo();
  assert.deepEqual(open(draft).notes, notes);
  assert.equal(draft.snapshot().canUndo, false);
});

test("format on A, edit B, undo A, undo B: B keeps the format it has since it was edited", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "bo5" });
  assert.equal(draft.snapshot().book.B.format, "bo5");
  show(draft, "B");
  assert.equal(draft.snapshot().canUndo, false, "no step on the other plan");
  draft.press(answer("haven"));
  show(draft, "A");
  draft.undo();
  assert.equal(draft.snapshot().book.A.format, undefined);
  assert.equal(draft.snapshot().book.B.format, "bo5");
  show(draft, "B");
  draft.undo();
  assert.equal(open(draft).format, "bo5");
  assert.deepEqual(walk(open(draft)).used, []);
  assert.equal(draft.snapshot().book.A.format, undefined);
});

test("undo takes the other plan back while it is still empty and has that format", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "upper-bo5" });
  show(draft, "B");
  draft.press((s) => chooseRow(s, 3, [], "bind"));
  show(draft, "A");
  draft.undo();
  const { A, B } = draft.snapshot().book;
  assert.equal(A.format, undefined);
  assert.ok(!("format" in B) && !("upper" in B), "a chosen row leaves B empty");
  assert.deepEqual(B.orders["upper-bo5:us:us"].rows["3:"], ["bind"]);
  show(draft, "B");
  draft.undo();
  assert.equal(open(draft).format, undefined, "its own step does not bring the format back");
  assert.deepEqual(open(draft).orders["upper-bo5:us:us"].rows["3:"], undefined);
});

test("B's step from before it followed A takes back its row and not the format", () => {
  const draft = createSheetDraft(f, memory());
  draft.press(answer("corrode"));
  show(draft, "B");
  draft.press((s) => chooseRow(s, 1, [], "bind"));
  show(draft, "A");
  draft.configure({ format: "bo5" });
  show(draft, "B");
  draft.undo();
  assert.equal(open(draft).format, "bo5");
  assert.deepEqual(open(draft).orders["bo3:us"].rows["1:"], undefined);
});

test("undo does not touch a plan that chose another format since", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "bo5" });
  draft.press(answer("corrode"));
  show(draft, "B");
  draft.configure({ format: "upper-bo5" });
  show(draft, "A");
  draft.undo();
  draft.undo();
  assert.equal(open(draft).format, undefined);
  assert.equal(draft.snapshot().book.B.format, "upper-bo5");
});

/** Team A and format of one plan. */
const settings = (draft: Draft, key: "A" | "B") => {
  const { first, format, upper } = draft.snapshot().book[key];
  return [first, format, upper];
};

// A step holds only the settings its press changed, so what came from the other plan stays.
test("undoing Team A on B keeps the format B has since taken from A", () => {
  const draft = createSheetDraft(f, memory());
  show(draft, "B");
  draft.configure({ first: "them" });
  show(draft, "A");
  draft.configure({ format: "bo5" });
  assert.deepEqual(settings(draft, "B"), ["them", "bo5", undefined]);
  show(draft, "B");
  draft.undo();
  assert.deepEqual(settings(draft, "B"), ["us", "bo5", undefined]);
  assert.deepEqual(settings(draft, "A"), ["us", "bo5", undefined]);
  assert.equal(draft.snapshot().canUndo, false);
});

test("undoing Team A on B does not bring back a format that A has taken back since", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "bo5" });
  show(draft, "B");
  draft.configure({ first: "them" });
  show(draft, "A");
  draft.undo();
  assert.deepEqual(settings(draft, "B"), ["them", undefined, undefined], "B keeps its own Team A");
  assert.ok(!("format" in draft.snapshot().book.B));
  show(draft, "B");
  draft.undo();
  assert.deepEqual(settings(draft, "B"), ["us", undefined, undefined]);
  assert.ok(!("format" in draft.snapshot().book.B));
});

test("an upper team step taken back after the other plan left that format is used up, not stuck", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "upper-bo5" });
  show(draft, "B");
  draft.configure({ upper: "them" });
  show(draft, "A");
  draft.configure({ format: "bo3" });
  show(draft, "B");
  assert.deepEqual(settings(draft, "B"), ["us", "bo3", undefined]);
  draft.undo();
  assert.deepEqual(settings(draft, "B"), ["us", "bo3", undefined]);
  assert.equal(draft.snapshot().status, "Autosave · This browser", "two empty Bo3 plans need no entry");
  assert.equal(draft.snapshot().canUndo, false);
});

test("a format step puts back the upper team it removed or added", () => {
  const draft = createSheetDraft(f, memory());
  draft.configure({ format: "upper-bo5" });
  draft.configure({ upper: "them" });
  draft.configure({ first: "them" });
  draft.configure({ format: "bo5" });
  draft.undo();
  assert.deepEqual(settings(draft, "A"), ["them", "upper-bo5", "them"]);
  draft.undo();
  assert.deepEqual(settings(draft, "A"), ["us", "upper-bo5", "them"]);
  draft.undo();
  assert.deepEqual(settings(draft, "A"), ["us", "upper-bo5", "us"]);
  draft.undo();
  assert.deepEqual(open(draft), freshSheet());
});

test("Reset and a copy onto a plan empty its steps", () => {
  const draft = createSheetDraft(f, memory());
  draft.press(answer("corrode"));
  draft.copy();
  assert.equal(draft.snapshot().book.active, "B");
  assert.equal(draft.snapshot().canUndo, false);
  draft.press(answer("haven"));
  draft.copy(); // B onto A
  assert.equal(draft.snapshot().canUndo, false);
  show(draft, "B");
  assert.equal(draft.snapshot().canUndo, true, "the source keeps its steps");
  draft.reset();
  assert.equal(draft.snapshot().canUndo, false);
});

function twoSteps(draft: Draft) {
  show(draft, "A");
  draft.press(answer("corrode"));
  show(draft, "B");
  draft.press(answer("haven"));
}
function noSteps(draft: Draft) {
  assert.equal(draft.snapshot().canUndo, false);
  show(draft, draft.snapshot().book.active === "A" ? "B" : "A");
  assert.equal(draft.snapshot().canUndo, false);
}

test("a change from another tab empties the steps of both plans", () => {
  const store = memory();
  // Seen on coming back to the page, without any event.
  const away = createSheetDraft(f, store);
  twoSteps(away);
  createSheetDraft(f, store).press(answer("lotus"));
  away.refresh();
  assert.equal(away.snapshot().status, "Saved · This browser");
  noSteps(away);
  // Seen by an Undo that loses to it: the other tab's plan stays.
  const shared = memory(), late = createSheetDraft(f, shared);
  twoSteps(late);
  createSheetDraft(f, shared).press(answer("sunset"));
  const theirs = createSheetDraft(f, shared).snapshot().book;
  late.undo();
  assert.equal(late.snapshot().status, "Another tab changed the draft · Edit not saved");
  assert.deepEqual(late.snapshot().book, theirs);
  noSteps(late);
});

test("a change of the old draft by an old tab empties the steps too", () => {
  const store = memory();
  const draft = createSheetDraft(f, { ...store, setItem: () => { throw new Error(); } });
  draft.press(answer("corrode"));
  assert.equal(draft.snapshot().canUndo, true);
  createDraft(f, store).save({ ...startBook(), A: { ...fresh(), moves: [{ map: "haven" }] } });
  draft.heard(null);
  assert.equal(draft.snapshot().status, "Another tab changed the draft · Edit not saved");
  noSteps(draft);
});

test("blocked storage keeps undo in memory", () => {
  const draft = createSheetDraft(f, null);
  draft.press(answer("corrode"));
  draft.press(answer("haven"));
  draft.undo();
  assert.deepEqual(walk(open(draft)).used, ["corrode"]);
  assert.equal(draft.snapshot().status, "Not saved · In memory only");
  assert.equal(draft.snapshot().canUndo, true);
});

test("a press the reader would refuse changes nothing and is no step", () => {
  const draft = createSheetDraft(f, memory());
  draft.press(answer("pearl"));
  assert.deepEqual(open(draft), freshSheet());
  assert.equal(draft.snapshot().canUndo, false);
});
