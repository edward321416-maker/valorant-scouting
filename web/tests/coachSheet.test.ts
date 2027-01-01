import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, copyToOther, editNotes, simulate, type Plan, type Start, type Team } from "../src/path/coachPlan.ts";
import { removeExamples } from "../src/path/coachPractice.ts";
import {
  ORDER_IDS, answerAt, chooseRow, configureSheets, freshSheet, isBlank, orderId, planOf, resetSheet, setAnswer,
  setSide, setsOf, shapeOf, situationKey, startSheets, walk, withEdits, type Sheet,
} from "../src/path/coachSheet.ts";
import type { Five } from "../src/path/scrims/model.ts";

const pool = ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"];
const five: Five = ["omen", "jett", "sage", "sova", "viper"];
const line = (sheet: Sheet) => walk(sheet).line.map((x) => x.map);
const done = (sheet: Sheet) => simulate(planOf(sheet, pool), pool).done;

/** A Bo3 with us as Team A: we ban Corrode, their Bind -> Haven, their Lotus -> Icebox, their last ban Sunset. */
function whole(): Sheet {
  let s = setAnswer(freshSheet(), 0, [], "corrode");
  s = chooseRow(s, 1, [], "bind");
  s = setAnswer(s, 2, ["bind"], "haven");
  s = chooseRow(s, 3, ["bind"], "lotus");
  s = setAnswer(s, 4, ["bind", "lotus"], "icebox");
  return chooseRow(s, 5, ["bind", "lotus"], "sunset");
}
const sides = (s: Sheet) => setSide(setSide(setSide(s, 0, "haven", "Defense"), 1, "lotus", "Attack"), 2, "ascent", "Attack");

function ofOrder(id: string): Sheet {
  const [format, first, upper] = id.split(":");
  return { ...freshSheet(), format: format as Sheet["format"], first: first as Team, ...(upper ? { upper: upper as Team } : {}) };
}

// Point 1
test("turns, picks and side choosers of all eight orders are the ones of simulate", () => {
  assert.equal(new Set(ORDER_IDS).size, 8);
  for (const id of ORDER_IDS) {
    const sheet = ofOrder(id);
    assert.equal(orderId(sheet), id);
    const view = simulate(planOf(sheet, pool), pool), shape = shapeOf(sheet);
    assert.deepEqual(shape.turns, view.turns.slice(0, 6).map((t) => ({ team: t.team, action: t.action })));
    assert.deepEqual(shape.sets.map((s) => [s.picker, s.chooser]), view.sets.map((s) => [s.picker, s.chooser]));
    assert.deepEqual(shape.sets.map((s) => s.turn), view.turns.flatMap((t, i) => t.action === "Ban" ? [] : [i]));
  }
});

// Point 2
test("changing Team A, format or upper team keeps the answers of every order", () => {
  let book = startSheets();
  assert.ok(!("format" in book.A));
  book = { ...book, A: setAnswer(book.A, 0, [], "corrode") };
  book = configureSheets(book, { first: "them" });
  assert.ok(!("format" in book.A), "Team A alone does not write a format");
  book = { ...book, A: setAnswer(book.A, 1, ["bind"], "haven") };
  book = configureSheets(book, { format: "bo5" });
  assert.deepEqual(line(book.A), []);
  book = { ...book, A: chooseRow(book.A, 0, [], "lotus") };
  book = configureSheets(book, { format: "upper-bo5" });
  assert.equal(book.A.upper, "us");
  book = { ...book, A: setAnswer(book.A, 0, [], "sunset") };
  book = configureSheets(book, { upper: "them" });
  book = configureSheets(book, { format: "bo3" });
  assert.ok(!("upper" in book.A));
  assert.equal(book.A.orders["bo3:us"].answers["0:"], "corrode");
  assert.equal(book.A.orders["bo3:them"].answers["1:bind"], "haven");
  assert.deepEqual(book.A.orders["bo5:them"].rows["0:"], ["lotus"]);
  assert.equal(book.A.orders["upper-bo5:them:us"].answers["0:"], "sunset");
  book = configureSheets(book, { first: "us" });
  assert.deepEqual(line(book.A), ["corrode"]);
});

test("only their two opening bans share a situation in either order; picks never do", () => {
  const shape = shapeOf(ofOrder("upper-bo5:them:them"));
  assert.equal(situationKey(shape, 1, ["sunset"]), "1:sunset");
  assert.equal(situationKey(shape, 2, ["sunset", "ascent"]), "2:ascent,sunset");
  assert.equal(situationKey(shape, 2, ["ascent", "sunset"]), "2:ascent,sunset");
  assert.equal(situationKey(shape, 5, ["sunset", "ascent", "lotus", "bind"]), "5:ascent,sunset,lotus,bind");
  assert.equal(situationKey(shape, 5, ["sunset", "ascent", "bind", "lotus"]), "5:ascent,sunset,bind,lotus");
  // Their single opening bans of the other orders stay in turn order.
  assert.equal(situationKey(shapeOf(ofOrder("bo3:us")), 5, ["sunset", "ascent"]), "5:sunset,ascent");
  assert.equal(situationKey(shapeOf(ofOrder("bo5:them")), 4, ["sunset", "ascent"]), "4:sunset,ascent");
});

test("the second ban is kept for each first ban, and what follows both is shared", () => {
  let s = chooseRow(ofOrder("upper-bo5:them:them"), 0, [], "sunset");
  s = chooseRow(s, 1, ["sunset"], "ascent");
  s = chooseRow(s, 2, ["sunset", "ascent"], "lotus");
  s = setAnswer(s, 3, ["sunset", "ascent", "lotus"], "bind");
  assert.deepEqual(line(s), ["sunset", "ascent", "lotus", "bind"]);
  s = chooseRow(s, 0, [], "ascent");
  assert.deepEqual(line(s), ["ascent"]);
  s = chooseRow(s, 1, ["ascent"], "sunset");
  assert.deepEqual(line(s), ["ascent", "sunset", "lotus", "bind"]);
  s = chooseRow(s, 1, ["ascent"], "haven");
  assert.deepEqual(line(s), ["ascent", "haven"]);
  s = chooseRow(s, 0, [], "sunset");
  assert.deepEqual(line(s), ["sunset", "ascent", "lotus", "bind"]);
});

// Point 3
test("an answer belongs to what they did: nothing is deleted and a taken answer comes back", () => {
  const first = setAnswer(chooseRow(setAnswer(freshSheet(), 0, [], "corrode"), 1, [], "bind"), 2, ["bind"], "haven");
  assert.deepEqual(line(first), ["corrode", "bind", "haven"]);
  const bind = setAnswer(first, 0, [], "bind");
  assert.deepEqual(line(bind), ["bind"], "their only row is our ban now");
  assert.deepEqual(bind.orders["bo3:us"].rows["1:"], ["bind"]);
  const haven = setAnswer(bind, 0, [], "haven");
  assert.deepEqual(line(haven), ["haven", "bind"]);
  assert.deepEqual(answerAt(haven, 2, ["bind"], ["haven", "bind"]), { map: "haven", state: "taken" });
  assert.deepEqual(line(setAnswer(haven, 0, [], "corrode")), ["corrode", "bind", "haven"]);
  assert.deepEqual(setAnswer(haven, 0, [], "corrode"), first);
});

test("on the line an answer is given, taken or missing", () => {
  const s = setAnswer(freshSheet(), 2, ["bind"], "haven");
  assert.deepEqual(answerAt(s, 2, ["bind"], ["corrode", "bind"]), { map: "haven", state: "given" });
  assert.deepEqual(answerAt(s, 2, ["bind"], ["haven", "bind"]), { map: "haven", state: "taken" });
  assert.deepEqual(answerAt(s, 2, ["lotus"], ["corrode", "lotus"]), { state: "missing" });
  assert.deepEqual(answerAt(s, 0, [], []), { state: "missing" });
});

test("of a list of rows the line takes the first map that is still free", () => {
  let s = chooseRow(chooseRow(freshSheet(), 1, [], "bind"), 1, [], "corrode");
  assert.deepEqual(s.orders["bo3:us"].rows["1:"], ["corrode", "bind"]);
  s = setAnswer(s, 0, [], "corrode");
  assert.deepEqual(line(s), ["corrode", "bind"]);
  s = setAnswer(s, 0, [], "haven");
  assert.deepEqual(line(s), ["haven", "corrode"]);
  assert.deepEqual(chooseRow(s, 1, [], "bind").orders["bo3:us"].rows["1:"], ["bind", "corrode"]);
});

// Point 4
test("a complete sheet is a done plan with our sides turned into the chooser's", () => {
  const ours = sides(whole());
  const plan = planOf(ours, pool);
  assert.deepEqual(plan, {
    first: "us", notes: {}, set: 0,
    moves: [{ map: "corrode" }, { map: "bind" }, { map: "haven" }, { side: "Attack" }, { map: "lotus" }, { side: "Attack" },
      { map: "icebox" }, { map: "sunset" }, { side: "Attack" }],
  });
  assert.ok(done(ours));
  assert.deepEqual(simulate(plan, pool).sets.map((s) => [s.map, s.ours]), [["haven", "Defense"], ["lotus", "Attack"], ["ascent", "Attack"]]);
});

test("the decider side of the other team is turned too", () => {
  let s = ofOrder("bo3:them");
  s = chooseRow(s, 0, [], "corrode");
  s = setAnswer(s, 1, ["corrode"], "bind");
  s = chooseRow(s, 2, ["corrode"], "haven");
  s = setAnswer(s, 3, ["corrode", "haven"], "lotus");
  s = chooseRow(s, 4, ["corrode", "haven"], "icebox");
  s = setAnswer(s, 5, ["corrode", "haven", "icebox"], "sunset");
  s = setSide(setSide(setSide(s, 0, "haven", "Attack"), 1, "lotus", "Attack"), 2, "ascent", "Defense");
  const plan = planOf(s, pool);
  assert.deepEqual(plan.moves.slice(-1), [{ side: "Attack" }], "they choose on the decider: their Attack is our Defense");
  assert.deepEqual(simulate(plan, pool).sets.map((x) => x.ours), ["Attack", "Attack", "Defense"]);
  assert.ok(simulate(plan, pool).done);
});

test("the line ends at the first missing map or side; a later side stays on the sheet", () => {
  let s = setSide(whole(), 1, "lotus", "Attack");
  assert.deepEqual(planOf(s, pool).moves, [{ map: "corrode" }, { map: "bind" }, { map: "haven" }]);
  assert.ok(!done(s));
  assert.equal(s.orders["bo3:us"].sides["1:lotus"], "Attack");
  s = setSide(s, 0, "haven", "Defense");
  assert.equal(planOf(s, pool).moves.length, 8);
  assert.ok(!done(s), "only the decider side is missing");
  assert.ok(done(setSide(s, 2, "ascent", "Attack")));
  assert.deepEqual(planOf(setSide(freshSheet(), 2, "ascent", "Attack"), pool).moves, []);
  assert.deepEqual(planOf(setAnswer(sides(whole()), 4, ["bind", "lotus"], "haven"), pool).moves.length, 6,
    "a taken answer ends the line before it");
});

test("the sets are read from the sheet itself, so a later side stands before an earlier one", () => {
  const s = setSide(whole(), 1, "lotus", "Attack");
  assert.deepEqual(setsOf(s, pool), [
    { number: 1, turn: 2, picker: "us", chooser: "them", map: "haven", ours: undefined },
    { number: 2, turn: 3, picker: "them", chooser: "us", map: "lotus", ours: "Attack" },
    { number: 3, turn: 6, picker: null, chooser: "us", map: "ascent", ours: undefined },
  ]);
  // The decider is known only after all six bans and picks.
  const short = setAnswer(setSide(whole(), 2, "ascent", "Defense"), 4, ["bind", "lotus"], "haven");
  assert.deepEqual(setsOf(short, pool).map((x) => [x.map, x.ours]), [["haven", undefined], ["lotus", undefined], [undefined, undefined]]);
  assert.deepEqual(setsOf(sides(whole()), pool).map((x) => x.ours), simulate(planOf(sides(whole()), pool), pool).sets.map((x) => x.ours));
});

test("the moves of any sheet are legal for advance", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const map = () => pool[random(7)];
  let complete = 0;
  for (let round = 0; round < 4000; round++) {
    let s = ofOrder(ORDER_IDS[random(8)]);
    const shape = shapeOf(s), theirs: string[] = [];
    // Fill along the line, with holes and maps that are already used.
    for (let turn = 0; turn < 6; turn++) {
      const press = shape.turns[turn].team === "us" ? setAnswer : chooseRow;
      if (random(12)) s = press(s, turn, theirs, map());
      if (random(12)) s = press(s, turn, theirs, map());
      const next = walk(s).line[turn]?.map;
      if (next === undefined) break;
      if (shape.turns[turn].team === "them") theirs.push(next);
    }
    for (let set = 0; set < shape.sets.length; set++) for (const m of pool) if (random(10)) s = setSide(s, set, m, random(2) ? "Attack" : "Defense");
    const plan = planOf(s, pool);
    let replay: Plan = { ...plan, moves: [] };
    for (const move of plan.moves) {
      const next = advance(replay, pool, move);
      assert.notEqual(next, replay);
      replay = next;
    }
    if (simulate(replay, pool).done) complete++;
  }
  assert.ok(complete > 300 && complete < 3700, "both complete and cut lines were tried: " + complete);
});

test("Set prep edits go back to the sheet and every veto change puts the set back to 0", () => {
  const ready = sides(whole());
  let plan = editNotes({ ...planOf(ready, pool), set: 1 }, pool, "lotus", { attack: "go B", tier: "Sub", Sub: five }, "example");
  const edited = withEdits(ready, plan);
  assert.deepEqual(planOf(edited, pool), plan);
  assert.equal(edited.set, 1);
  assert.deepEqual(edited.orders, ready.orders);
  assert.equal(withEdits(edited, planOf(edited, pool)), edited);
  for (const changed of [
    setAnswer(edited, 4, ["bind", "lotus"], "ascent"),
    chooseRow(edited, 5, ["bind", "lotus"], "ascent"),
    setSide(edited, 1, "lotus", "Defense"),
    configureSheets({ ...startSheets(), A: edited }, { first: "them" }).A,
  ]) {
    assert.equal(changed.set, 0);
    assert.deepEqual(changed.notes, edited.notes);
  }
  assert.equal(setSide(edited, 1, "lotus", "Attack"), edited, "the same press changes nothing");
  assert.equal(setAnswer(edited, 0, [], "corrode"), edited);
  assert.equal(chooseRow(edited, 1, [], "bind"), edited);
});

test("impossible presses change nothing", () => {
  const s = freshSheet();
  assert.equal(setAnswer(s, 1, [], "bind"), s, "their turn");
  assert.equal(chooseRow(s, 0, [], "bind"), s, "our turn");
  assert.equal(setAnswer(s, 6, ["bind", "lotus", "haven"], "icebox"), s, "decider");
  assert.equal(setAnswer(s, 2, [], "haven"), s, "situation too short");
  assert.equal(setAnswer(s, 2, ["bind"], "bind"), s, "their map");
  assert.equal(chooseRow(s, 3, ["bind"], "bind"), s, "their map");
  assert.equal(chooseRow(s, 5, ["bind", "bind"], "lotus"), s, "a map twice");
  assert.equal(setSide(s, 3, "bind", "Attack"), s, "Bo3 has three sets");
  assert.equal(setSide(s, 0, "bind", "Left" as Start), s);
});

test("removeExamples and Copy to Plan work on sheets", () => {
  const plan = editNotes(planOf(sides(whole()), pool), pool, "haven", { Main: five, attack: "go" }, "example");
  const book = copyToOther({ ...startSheets(), A: withEdits(sides(whole()), plan) });
  assert.equal(book.active, "B");
  assert.deepEqual(book.B, book.A);
  assert.ok(book.B.orders !== book.A.orders);
  const clean = removeExamples(book);
  for (const key of ["A", "B"] as const) {
    assert.deepEqual(clean[key].notes["0:haven"].Main, [null, null, null, null, null]);
    assert.equal(clean[key].notes["0:haven"].attack, "go");
    assert.equal(clean[key].notes["0:haven"].example, undefined);
    assert.deepEqual(clean[key].orders, book[key].orders);
  }
});

// Points 6, 8 and 19: what an empty plan is
test("a plan is empty without answers, sides and notes; chosen rows alone do not count", () => {
  assert.ok(isBlank(freshSheet()));
  assert.ok(isBlank(chooseRow(freshSheet(), 1, [], "bind")));
  assert.ok(!isBlank(setAnswer(freshSheet(), 0, [], "bind")));
  assert.ok(!isBlank(setSide(freshSheet(), 0, "bind", "Attack")));
  assert.ok(!isBlank({ ...freshSheet(), notes: sides(whole()).notes, orders: sides(whole()).orders }));
  assert.ok(!isBlank(withEdits(freshSheet(), editNotes(planOf(sides(whole()), pool), pool, "haven", { attack: "go" }))));
  assert.ok(!isBlank(setAnswer({ ...freshSheet(), format: "bo5" }, 0, [], "bind")));
});

test("reset empties every order and the notes of one plan and keeps its settings", () => {
  let book = configureSheets(startSheets(), { format: "upper-bo5" });
  book = { ...book, A: setAnswer({ ...book.A, first: "them", upper: "them" }, 3, ["bind", "lotus", "haven"], "sunset") };
  book = { ...book, A: withEdits(book.A, { ...planOf(book.A, pool), notes: planOf(withNotes(), pool).notes }), B: withNotes() };
  const emptied = resetSheet(book.A);
  assert.deepEqual(emptied, { ...freshSheet(), first: "them", format: "upper-bo5", upper: "them" });
  assert.ok(isBlank(emptied));
});
function withNotes(): Sheet {
  return withEdits(sides(whole()), editNotes(planOf(sides(whole()), pool), pool, "haven", { attack: "go" }));
}

test("a format change reaches the other plan only while that one is empty", () => {
  let book = startSheets();
  book = { ...book, B: chooseRow(book.B, 0, [], "bind") };
  let next = configureSheets(book, { format: "bo5" });
  assert.equal(next.B.format, "bo5", "a plan with only chosen rows is empty");
  assert.deepEqual(next.B.orders, book.B.orders);
  next = configureSheets(next, { format: "upper-bo5" });
  assert.deepEqual([next.B.format, next.B.upper], ["upper-bo5", "us"]);
  next = configureSheets(next, { format: "bo3" });
  assert.ok(!("upper" in next.B));
  book = { ...book, B: setAnswer(book.B, 0, [], "bind") };
  next = configureSheets(book, { format: "bo5" });
  assert.equal(next.B, book.B);
  next = configureSheets({ ...startSheets(), active: "B" }, { format: "bo5" });
  assert.equal(next.A.format, "bo5");
  assert.equal(configureSheets(book, { first: "them" }).B, book.B, "Team A and upper team stay with their plan");
  assert.equal(configureSheets(book, { first: "us" }), book, "no change at all");
});
