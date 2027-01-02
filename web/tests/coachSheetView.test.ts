import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseRow, freshSheet, planOf, setAnswer, setSide, settle, setsOf, shapeOf, walk, type Sheet } from "../src/path/coachSheet.ts";
import {
  answeredText, byShare, canAsk, columnHead, columnsOf, countsText, defaultAsked, fill, fillTargets, firstTurns, lastHead,
  lastPart, openPart, pressCard, pressRow, pressed, shownSheet, stillOpen, titleText, type CountOf,
} from "../src/path/coachSheetView.ts";
import { shortTeam } from "../src/path/names.ts";

const pool = ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"];
/** Banned and picked in the observed vetoes of the made-up opponent, all of 5. */
const seen: Record<string, [ban: number, pick: number]> = {
  sunset: [4, 0], ascent: [2, 0], bind: [2, 0], icebox: [1, 1], lotus: [1, 2], corrode: [0, 2], haven: [0, 0],
};
const counts: CountOf = (map, action) => seen[map] && { n: seen[map][action === "Pick" ? 1 : 0], of: 5 };
const shown = (s: Sheet) => shownSheet(s, pool, counts);
const line = (s: Sheet) => walk(s).line.map((x) => x.map);
const rows = (s: Sheet, column = 0) => columnsOf(shown(s), pool, counts)[column].rows;
const names = (s: Sheet, column = 0) => rows(s, column).map((r) => r.map);
const card = (s: Sheet, asked: number, map: string) => pressCard(s, pool, counts, asked, map);
const banned = () => pressed(freshSheet(), pool, counts, (s) => setAnswer(s, 0, [], "corrode"));

test("rows are sorted by share, then by the number, then by name; maps without a count stand at the end", () => {
  const table: Record<string, [number, number]> = { a: [2, 2], b: [3, 8], c: [0, 8], e: [1, 2], f: [2, 4] };
  const of: CountOf = (m) => table[m] ? { n: table[m][0], of: table[m][1] } : null;
  // 2/2 = 1, then the halves (the larger number first), 3/8, 0/8, then none (by name).
  assert.deepEqual(byShare(["z", "c", "b", "e", "d", "a", "f"], of, "Ban"), ["a", "f", "e", "b", "c", "d", "z"]);
});

test("a column lists every map they can still take, and our answer to it", () => {
  const s = banned();
  assert.deepEqual(names(s), ["sunset", "ascent", "bind", "icebox", "lotus", "haven"]);
  assert.ok(rows(s).every((r) => r.answer?.state === "missing"));
  // Their second turn waits for our pick; then it is sorted by what they picked.
  assert.equal(columnsOf(shown(s), pool, counts)[1].reached, false);
  assert.deepEqual(names(setAnswer(s, 2, ["sunset"], "bind"), 1), ["lotus", "icebox", "ascent", "haven"]);
  // Their last turn has nothing of ours after it: it is not a column.
  assert.equal(columnsOf(shown(s), pool, counts).length, 2);
  // Without our first ban nothing can be reached.
  assert.deepEqual(columnsOf(shown(freshSheet()), pool, counts).map((c) => [c.reached, c.rows.length]), [[false, 0], [false, 0]]);
});

test("the shown line goes on with the first row from the top whose answer is open, saved at the END of its list", () => {
  const first = banned();
  // Sunset is the top row; its answer is open, so the press saved it.
  assert.deepEqual(first.orders["bo3:us"].rows, { "1:": ["sunset"] });
  assert.deepEqual(line(first), ["corrode", "sunset"]);
  // With Sunset answered, the suggestion on a sheet without a row there is the next open one.
  const answered = setAnswer({ ...first, orders: { ...first.orders, "bo3:us": { ...first.orders["bo3:us"], rows: {} } } }, 2, ["sunset"], "bind");
  assert.deepEqual(shown(answered).orders["bo3:us"].rows["1:"], ["ascent"]);
  // A row the coach chose stays in front of a suggested one: Ascent is chosen, then suggested ones come after it.
  const chosen = pressed(first, pool, counts, (s) => chooseRow(s, 1, [], "bind"));
  assert.deepEqual(chosen.orders["bo3:us"].rows["1:"], ["bind", "sunset"]);
  // The chosen row's map becomes our own ban: the next row of the list takes its place, and it comes back when free.
  const taken = pressed(chosen, pool, counts, (s) => setAnswer(s, 0, [], "bind"));
  assert.equal(line(taken)[1], "sunset");
  const back = pressed(taken, pool, counts, (s) => setAnswer(s, 0, [], "corrode"));
  assert.equal(line(back)[1], "bind");
});

test("a press that changes nothing saves nothing, and their last turn is never suggested", () => {
  const s = banned();
  assert.equal(pressed(s, pool, counts, (x) => setAnswer(x, 0, [], "corrode")), s);
  let full = card(s, 2, "bind").sheet;
  full = pressed(full, pool, counts, (x) => chooseRow(x, 1, [], "sunset"));
  full = pressed(full, pool, counts, (x) => chooseRow(x, 3, ["sunset"], "lotus"));
  full = pressed(full, pool, counts, (x) => setAnswer(x, 4, ["sunset", "lotus"], "icebox"));
  assert.equal(line(shown(full)).length, 5);
  assert.equal(lastPart(shown(full), pool, counts)!.chosen, undefined);
  assert.equal(shown(full), full);
});

test("what is asked on opening: the first open turn of ours on the shown line, else our last turn on it", () => {
  assert.equal(defaultAsked(shown(freshSheet())), 0);
  const s = banned();
  assert.equal(defaultAsked(shown(s)), 2);
  assert.ok(canAsk(shown(s), 2) && !canAsk(shown(s), 4) && !canAsk(shown(s), 1));
  let full = setAnswer(s, 2, ["sunset"], "bind");
  full = shown(chooseRow(full, 3, ["sunset"], "lotus"));
  full = setAnswer(full, 4, ["sunset", "lotus"], "icebox");
  assert.equal(defaultAsked(shown(full)), 4);
});

test("a card is the answer at once, then the next open row of the column right before that turn", () => {
  // Our first ban, then the first column.
  const ban = card(freshSheet(), 0, "corrode");
  assert.equal(ban.asked, 2);
  assert.equal(line(ban.sheet)[1], "sunset");
  // Sunset answered with Bind: the next open row from the top is Ascent.
  const one = card(ban.sheet, 2, "bind");
  assert.deepEqual([one.asked, line(one.sheet)[1]], [2, "ascent"]);
  // The answer belongs to their Sunset, not to the row now asked.
  assert.equal(one.sheet.orders["bo3:us"].answers["2:sunset"], "bind");
  // When none is open the question stays.
  let s = one.sheet, asked = 2;
  for (let i = 0; i < 5; i++) ({ sheet: s, asked } = card(s, asked, line(s)[1] === "haven" ? "bind" : "haven"));
  const last = card(s, asked, line(s)[1] === "haven" ? "bind" : "haven");
  assert.equal(last.asked, 2);
  assert.equal(line(last.sheet)[1], line(s)[1]);
});

test("changing our first ban keeps a chosen row ahead of open siblings and restores the line", () => {
  // Ban Corrode, choose their Bind -> Haven while other rows of column 1 remain open.
  let s = banned();
  s = pressed(s, pool, counts, (x) => pressRow(x, shown(x), 1, "bind").sheet);
  const answered = card(s, 2, "haven");
  // Point 11: answering Bind moves the next open row (Sunset) to the front.
  assert.deepEqual([answered.asked, line(answered.sheet)[1]], [2, "sunset"]);
  // Put Bind back on the active line, then change our first ban: Corrode -> Bind -> Haven -> Corrode.
  s = pressed(answered.sheet, pool, counts, (x) => pressRow(x, shown(x), 1, "bind").sheet);
  assert.deepEqual(line(s).slice(0, 3), ["corrode", "bind", "haven"]);

  const toBind = card(s, 0, "bind");
  s = pressed(s, pool, counts, () => toBind.sheet);
  assert.equal(toBind.asked, 2);
  assert.equal(s.orders["bo3:us"].rows["1:"][0], "bind");
  assert.deepEqual(line(s), ["bind", "sunset"]);

  const toHaven = card(s, 0, "haven");
  s = pressed(s, pool, counts, () => toHaven.sheet);
  assert.equal(toHaven.asked, 2);
  assert.equal(s.orders["bo3:us"].rows["1:"][0], "bind");
  assert.deepEqual(line(s), ["haven", "bind"]);
  assert.deepEqual(rows(s).find((r) => r.map === "bind")?.answer, { map: "haven", state: "taken" });

  const back = card(s, 0, "corrode");
  s = pressed(s, pool, counts, () => back.sheet);
  assert.equal(back.asked, 2);
  assert.equal(s.orders["bo3:us"].rows["1:"][0], "bind");
  assert.deepEqual(line(s).slice(0, 3), ["corrode", "bind", "haven"]);
  assert.equal(setsOf(shown(s), pool)[0].map, "haven");

  // Also when rows["1:"] only has ["bind"] (no fallback saved yet): the suggestion goes at the END.
  let onlyBind = setAnswer(freshSheet(), 0, [], "corrode");
  onlyBind = chooseRow(onlyBind, 1, [], "bind");
  onlyBind = setAnswer(onlyBind, 2, ["bind"], "haven");
  const moved = card(onlyBind, 0, "bind");
  assert.deepEqual(moved.sheet.orders["bo3:us"].rows["1:"], ["bind", "sunset"]);
  const returned = card(card(moved.sheet, 0, "haven").sheet, 0, "corrode");
  assert.deepEqual(line(returned.sheet).slice(0, 3), ["corrode", "bind", "haven"]);
  // Pressing the same first ban changes nothing on the sheet.
  assert.equal(card(returned.sheet, 0, "corrode").sheet, returned.sheet);
});

test("our own first turns are asked one after the other, then the first column", () => {
  const upper = settle(freshSheet(), { format: "upper-bo5", upper: "us" });
  assert.deepEqual(firstTurns(shapeOf(upper)), [0, 1, 2]);
  const a = card(upper, 0, "sunset");
  assert.equal(a.asked, 1);
  const b = card(a.sheet, 1, "corrode");
  assert.equal(b.asked, 2);
  const c = card(b.sheet, 2, "bind");
  assert.equal(c.asked, 4);
  // Their turn 3 is a pick: Lotus is the top row of that column.
  assert.equal(line(c.sheet)[3], "lotus");
});

test("a press on a row asks our next turn; after a column without answers our next turn after them", () => {
  const s = banned();
  const row = pressRow(s, shown(s), 1, "lotus");
  assert.deepEqual([row.asked, line(shown(row.sheet))[1]], [2, "lotus"]);
  // Upper bracket them, we are Team A: their two opening bans, the first column has no answers.
  const upper = settle(freshSheet(), { format: "upper-bo5", upper: "them" });
  const blind = pressRow(upper, shown(upper), 0, "icebox");
  assert.equal(blind.asked, 2);
  assert.equal(walk(shown(blind.sheet)).line[0].map, "icebox");
});

test("fill takes only rows without a saved answer where the map is free and is not the row itself", () => {
  // Ascent is answered with Haven, Bind struck through (its answer is our first ban).
  let s = banned();
  s = setAnswer(s, 2, ["ascent"], "haven");
  s = setAnswer(s, 2, ["bind"], "corrode");
  const targets = fillTargets(shown(s), pool, 2, "bind");
  assert.deepEqual(targets, ["haven", "icebox", "lotus", "sunset"]);
  const filled = fill(s, shown(s), pool, 2, "bind");
  assert.equal(filled.orders["bo3:us"].answers["2:ascent"], "haven");
  assert.equal(filled.orders["bo3:us"].answers["2:bind"], "corrode", "struck-through answers stay");
  assert.equal(filled.orders["bo3:us"].answers["2:lotus"], "bind");
  assert.deepEqual(fillTargets(shown(filled), pool, 2, "bind"), []);
  // The first ban's turn has no column before it, and a map used before the column fills nothing.
  assert.deepEqual(fillTargets(shown(s), pool, 0, "bind"), []);
  assert.deepEqual(fillTargets(shown(s), pool, 2, "corrode"), []);
});

test("the bar names the first thing missing: maps in the order of the turns, then sides in that of the sets", () => {
  assert.equal(stillOpen(shown(freshSheet()), pool), "our first ban");
  let s = banned();
  assert.equal(stillOpen(shown(s), pool), "our pick");
  s = card(s, 2, "bind").sheet;
  s = pressed(s, pool, counts, (x) => chooseRow(x, 1, [], "sunset"));
  s = pressed(s, pool, counts, (x) => chooseRow(x, 3, ["sunset"], "lotus"));
  assert.equal(stillOpen(shown(s), pool), "our ban");
  s = card(s, 4, "icebox").sheet;
  s = pressed(s, pool, counts, (x) => chooseRow(x, 3, ["sunset"], "lotus"));
  assert.equal(stillOpen(shown(s), pool), "their last ban");
  s = pressed(s, pool, counts, (x) => chooseRow(x, 5, ["sunset", "lotus"], "ascent"));
  assert.equal(stillOpen(shown(s), pool), "set 1 side");
  s = pressed(s, pool, counts, (x) => setSide(x, 1, "lotus", "Attack"));
  assert.equal(stillOpen(shown(s), pool), "set 1 side");
  s = pressed(s, pool, counts, (x) => setSide(x, 0, "bind", "Defense"));
  assert.equal(stillOpen(shown(s), pool), "set 3 side");
  s = pressed(s, pool, counts, (x) => setSide(x, 2, "haven", "Attack"));
  assert.equal(stillOpen(shown(s), pool), null);
  assert.equal(planOf(s, pool).moves.length, 9);
  // A side of the first set can also be chosen last: the saved line is the same either way.
  const bo3them = settle(freshSheet(), { first: "them" });
  assert.equal(stillOpen(shown(bo3them), pool), "our ban");
  const upper = settle(freshSheet(), { format: "upper-bo5", upper: "us" });
  assert.equal(stillOpen(shown(card(upper, 0, "sunset").sheet), pool), "our second ban");
});

test("the title asks and answers in plain words", () => {
  assert.equal(titleText(shown(freshSheet()), 0, "NRG"), "Which map do we ban first?");
  const s = banned();
  assert.equal(titleText(shown(s), 0, "NRG"), "We ban Corrode first");
  assert.equal(titleText(shown(s), 2, "NRG"), "If NRG bans Sunset, we pick…");
  const t = card(s, 2, "bind").sheet;
  const u = pressed(t, pool, counts, (x) => chooseRow(x, 1, [], "sunset"));
  assert.equal(titleText(shown(u), 2, "NRG"), "If NRG bans Sunset, we pick Bind");
  assert.equal(titleText(shown(u), 4, "NRG"), "If NRG bans Sunset, then picks Lotus, we ban…");
  const upper = settle(freshSheet(), { format: "upper-bo5", upper: "us" });
  assert.equal(titleText(shown(upper), 0, "NRG"), "Which map do we ban first?");
  const a = card(upper, 0, "sunset");
  assert.equal(titleText(shown(a.sheet), 1, "NRG"), "Which map do we ban second?");
  const b = card(a.sheet, 1, "corrode");
  assert.equal(titleText(shown(b.sheet), 2, "NRG"), "Which map do we pick first?");
  assert.equal(titleText(shown(b.sheet), 1, "NRG"), "We ban Corrode second");
  // Their two opening bans are said together.
  const them = settle(freshSheet(), { format: "upper-bo5", upper: "them" });
  let v = shown(them);
  v = pressRow(v, v, 0, "sunset").sheet;
  v = pressRow(v, shown(v), 1, "ascent").sheet;
  assert.equal(titleText(shown(v), 2, "NRG"), "If NRG bans Sunset and Ascent, we pick…");
});

test("the answered count is that of the first column with answers", () => {
  assert.equal(answeredText(shown(freshSheet()), columnsOf(shown(freshSheet()), pool, counts)), null);
  const s = card(banned(), 2, "bind").sheet;
  assert.equal(answeredText(shown(s), columnsOf(shown(s), pool, counts)), "1 of 6 first bans answered");
  const bo5 = card(settle(freshSheet(), { format: "bo5" }), 0, "sunset").sheet;
  assert.equal(answeredText(shown(bo5), columnsOf(shown(bo5), pool, counts)), "0 of 6 first bans answered");
  const upper = settle(freshSheet(), { format: "upper-bo5", upper: "them" });
  assert.equal(answeredText(shown(upper), columnsOf(shown(upper), pool, counts)), "0 of 6 second bans answered");
});

test("the open part: their last ban first, then the first set with a map and no side", () => {
  const s0 = shown(freshSheet());
  assert.equal(openPart(s0, pool, counts, null), null);
  let s = banned();
  s = card(s, 2, "bind").sheet;
  s = pressed(s, pool, counts, (x) => chooseRow(x, 1, [], "sunset"));
  // Set 1 has its map and no side.
  assert.equal(openPart(shown(s), pool, counts, null), 0);
  s = pressed(s, pool, counts, (x) => chooseRow(x, 3, ["sunset"], "lotus"));
  s = card(s, 4, "icebox").sheet;
  s = pressed(s, pool, counts, (x) => chooseRow(x, 3, ["sunset"], "lotus"));
  assert.equal(openPart(shown(s), pool, counts, null), "last");
  assert.equal(openPart(shown(s), pool, counts, 1), 1, "the line the coach pressed");
  assert.equal(openPart(shown(s), pool, counts, 2), "last", "a part without its map gives way");
  const last = lastPart(shown(s), pool, counts)!;
  assert.deepEqual([last.action, last.decides, last.other, last.maps.length], ["Ban", 2, 3, 2]);
  s = pressed(s, pool, counts, (x) => chooseRow(x, 5, ["sunset", "lotus"], "ascent"));
  assert.equal(openPart(shown(s), pool, counts, null), 0);
  for (const [i, map] of [[0, "bind"], [1, "lotus"], [2, "haven"]] as const) s = pressed(s, pool, counts, (x) => setSide(x, i, map, "Attack"));
  assert.equal(openPart(shown(s), pool, counts, null), null);
  assert.deepEqual(setsOf(shown(s), pool).map((x) => x.map), ["bind", "lotus", "haven"]);
});

test("the counts are explained once, with their own numbers", () => {
  assert.equal(countsText(pool, counts, "Ban", "NRG"), "4 of 5 = banned or picked in 4 of their 5 observed vetoes this stage");
  const mixed: CountOf = (m) => m === "sunset" ? { n: 3, of: 8 } : m === "bind" ? { n: 1, of: 5 } : null;
  assert.equal(countsText(pool, mixed, "Ban", "NRG"), "3 of 8 = banned or picked in 3 of the 8 observed vetoes with that map");
  assert.equal(countsText(pool, () => null, "Ban", "NRG"), "No vetoes of NRG on record this stage");
});

test("opponent names longer than 13 characters after shortTeam become they in heads and right column, full in title", () => {
  const thirteen = shortTeam("Alpha Bravo X Esports"); // 13 chars
  const fourteen = shortTeam("Alpha Bravo XY Esports"); // 14 chars
  assert.equal(thirteen.length, 13);
  assert.equal(fourteen.length, 14);
  const s = pressed(card(banned(), 2, "bind").sheet, pool, counts, (x) => chooseRow(x, 1, [], "sunset"));
  const cols = columnsOf(shown(s), pool, counts);
  assert.equal(columnHead(cols[0], 0, thirteen), "If Alpha Bravo X bans…");
  assert.equal(columnHead(cols[1], 1, thirteen), "Then if Alpha Bravo X picks…");
  assert.equal(columnHead({ ...cols[1], reached: false }, 1, thirteen), "Then…");
  assert.equal(lastHead("Ban", thirteen), "Alpha Bravo X bans last");
  assert.equal(lastHead("Pick", thirteen), "Alpha Bravo X picks last");

  assert.equal(columnHead(cols[0], 0, fourteen), "If they ban…");
  assert.equal(columnHead(cols[1], 1, fourteen), "Then if they pick…");
  assert.equal(columnHead({ ...cols[1], reached: false }, 1, fourteen), "Then…");
  assert.equal(lastHead("Ban", fourteen), "They ban last");
  assert.equal(lastHead("Pick", fourteen), "They pick last");

  assert.equal(titleText(shown(s), 2, fourteen), "If Alpha Bravo XY bans Sunset, we pick Bind");
});
