import { test } from "node:test";
import assert from "node:assert/strict";
import { countMaps, sameWantedFive, type MapCount } from "../src/path/scrims/counts.ts";
import { EXAMPLE_SCRIMS } from "../src/path/scrims/example.ts";
import {
  buildScrimInput, chooseFormMap, createFivePicker, defaultFiveForMap, emptyScrimForm, nextVersionConflict,
  pickFiveAgent, pickFormAgent, resetFormForAnother, scrimFormFromScrim, selectFiveSlot,
  selectFormSlot, toFive,
} from "../src/path/scrims/form.ts";
import type { Five, Scrim, ScrimBook, ScrimMap } from "../src/path/scrims/model.ts";
import type { SaveProblem } from "../src/path/scrims/store.ts";
import { knownOpponents, partitionMaps, scrimListRows } from "../src/path/scrims/view.ts";
import {
  allMapsHeadline, deletedLine, emptyMapsLine, exampleCountLine, exportUnreadableLine, fiveSourceLine, formatFormDate, formatScrimDate,
  importSummaryLine, loadUnreadableLine, mapHeadline, mapSummaryLine, REASON_TEXT, reasonText, reasonTextFor,
  recordedLine, recordLabel, recordText, scrimCount, wantedFiveHeading,
} from "../src/path/scrims/words.ts";
import { hrefOf, readPlace } from "../src/path/route.ts";
import { settleScrimPlace, type ScrimPlace } from "../src/path/scrims/route.ts";
import { expectedExampleCounts } from "./scrims.expected.ts";

const five: Five = ["omen", "cypher", "sova", "breach", "neon"];
const other: Five = ["omen", "cypher", "sova", "breach", "jett"];
const now = new Date(2026, 11, 28, 12);

const makeScrim = (id: string, patch: Partial<Scrim> = {}): Scrim => ({
  id,
  changedAt: "2026-12-28T00:00:00.000Z",
  date: "2026-12-27",
  opponent: "Night Cats",
  map: "haven",
  ours: 13,
  theirs: 10,
  five,
  ...patch,
});

const series = (map: ScrimMap, won: number, lost: number, drawn = 0): Scrim[] =>
  Array.from({ length: won + lost + drawn }, (_, i) => makeScrim(`${map}-${i}`, {
    map,
    ours: i < won ? 13 : i < won + lost ? 10 : 12,
    theirs: i < won ? 10 : i < won + lost ? 13 : 12,
  }));

test("record, date, count and heading formatting follow the wording rules", () => {
  assert.equal(scrimCount(0), "0 scrims");
  assert.equal(scrimCount(1), "1 scrim");
  assert.equal(scrimCount(46), "46 scrims");
  assert.equal(recordedLine(1), "1 scrim recorded in this browser");
  assert.equal(recordedLine(46), "46 scrims recorded in this browser");
  assert.equal(exampleCountLine(1), "1 example scrim");
  assert.equal(exampleCountLine(46), "46 example scrims");
  assert.equal(wantedFiveHeading("haven"), "The five we want on Haven");
  assert.equal(recordText({ won: 7, lost: 3, drawn: 0 }), "7W\u20133L");
  assert.equal(recordText({ won: 7, lost: 3, drawn: 1 }), "7W\u20133L\u20131D");
  assert.equal(recordLabel({ won: 7, lost: 3, drawn: 0 }), "7 won, 3 lost");
  assert.equal(recordLabel({ won: 7, lost: 3, drawn: 1 }), "7 won, 3 lost, 1 drawn");
  assert.equal(formatScrimDate("2026-12-27", now), "Dec 27");
  assert.equal(formatScrimDate("2025-12-27", now), "Dec 27, 2025");
  assert.equal(formatFormDate("2026-12-28"), "Dec 28, 2026");
  assert.equal(deletedLine({ date: "2026-12-27", opponent: "Night Cats" }, now), "Deleted: Dec 27 vs Night Cats.");
  assert.equal(emptyMapsLine([]), null);
  assert.equal(emptyMapsLine(["abyss", "breeze"]), "No scrims yet: Abyss, Breeze");
});

test("all-maps headline covers empty, too few, strong, best above 50%, ties and unclear cases", () => {
  assert.equal(allMapsHeadline(countMaps({ scrims: [], wanted: {} })), "Write down your first scrim.");
  assert.equal(allMapsHeadline(countMaps({ scrims: series("haven", 2, 0), wanted: {} })), "Too few scrims to say yet.");
  assert.equal(allMapsHeadline(countMaps({ scrims: [...series("haven", 2, 1), ...series("breeze", 2, 0)], wanted: {} })), "We win most on Haven.");
  assert.equal(allMapsHeadline(countMaps({ scrims: [...series("haven", 7, 3), ...series("lotus", 5, 3), ...series("split", 3, 1)], wanted: {} })), "We win most on Split and Haven.");
  assert.equal(allMapsHeadline(countMaps({ scrims: [...series("split", 4, 3), ...series("bind", 3, 3)], wanted: {} })), "We win most on Split.");
  assert.equal(allMapsHeadline(countMaps({ scrims: [...series("split", 4, 3), ...series("lotus", 4, 3), ...series("bind", 3, 3)], wanted: {} })), "We win most on Lotus and Split.");
  assert.equal(allMapsHeadline(countMaps({ scrims: [...series("bind", 3, 3), ...series("pearl", 1, 3)], wanted: {} })), "No map is clearly ours yet.");
});

test("one-map headline and summary line cover played, unplayed wanted five, no wanted five, empty and draws", () => {
  const rowOf = (book: ScrimBook, map: ScrimMap): MapCount => countMaps(book).find((r) => r.map === map)!;
  assert.equal(mapHeadline(rowOf(EXAMPLE_SCRIMS, "haven")), "On Haven, we won 5 of 6 with the five we want.");
  assert.equal(mapSummaryLine(rowOf(EXAMPLE_SCRIMS, "haven")), "7 won, 3 lost in 10 scrims on Haven · Attack 48% · 116 R · Defense 61% · 103 R");
  assert.equal(mapHeadline(rowOf({ scrims: [makeScrim("a", { five: other })], wanted: { haven: five } }, "haven")), "On Haven, we have not played the five we want yet.");
  assert.equal(mapHeadline(rowOf(EXAMPLE_SCRIMS, "icebox")), "On Icebox, we won 1 of 2 with the five we want.");
  assert.equal(mapSummaryLine(rowOf(EXAMPLE_SCRIMS, "icebox")), "2 won, 2 lost in 4 scrims on Icebox · Attack 53% · 45 R · Defense 48% · 46 R");
  assert.equal(mapHeadline(rowOf({ scrims: [], wanted: { abyss: five } }, "abyss")), "No scrims on Abyss yet.");
  assert.equal(mapSummaryLine(rowOf({ scrims: [], wanted: { abyss: five } }, "abyss")), null);
  assert.equal(mapSummaryLine(rowOf({ scrims: series("haven", 7, 3, 1), wanted: {} }, "haven")), "7 won, 3 lost, 1 drawn in 11 scrims on Haven.");
});

test("import summary and unreadable notices omit zero parts and handle singular and plural", () => {
  assert.equal(importSummaryLine({ added: 12, changed: 3, removed: 1, leftAlone: 40, wantedChanged: 2, keptDeleted: 1 }),
    "Added 12 scrims, changed 3, removed 1. 40 were already here. The five we want changed on 2 maps. 1 stays deleted.");
  assert.equal(importSummaryLine({ added: 0, changed: 0, removed: 0, leftAlone: 0, wantedChanged: 0, keptDeleted: 0 }),
    "Nothing new in this file.");
  assert.equal(importSummaryLine({ added: 0, changed: 1, removed: 2, leftAlone: 1, wantedChanged: 1, keptDeleted: 2 }),
    "Changed 1 scrim, removed 2. 1 was already here. The five we want changed on 1 map. 2 stay deleted.");
  assert.equal(importSummaryLine({ added: 0, changed: 0, removed: 1, leftAlone: 0, wantedChanged: 0, keptDeleted: 0 }),
    "Removed 1 scrim.");
  assert.equal(exportUnreadableLine({ broken: 0, newer: 0 }), null);
  assert.equal(exportUnreadableLine({ broken: 1, newer: 0 }), "1 record that cannot be read is not in the file.");
  assert.equal(exportUnreadableLine({ broken: 1, newer: 1 }), "2 records that cannot be read are not in the file.");
  assert.equal(loadUnreadableLine({ broken: 0, newer: 0 }), null);
  assert.equal(loadUnreadableLine({ broken: 2, newer: 0 }), "2 records cannot be read and are not counted. They are kept.");
  assert.equal(loadUnreadableLine({ broken: 1, newer: 1 }), "2 records cannot be read and are not counted. They are kept. A newer version of Opponent Scout may read them.");
  assert.equal(loadUnreadableLine({ broken: 0, newer: 1 }), "1 record cannot be read and is not counted. It is kept. A newer version of Opponent Scout may read it.");
});

test("every SaveProblem reason has the exact expected text", () => {
  const expected: Record<SaveProblem, string> = {
    storage: "This browser has no room left, so nothing was saved. Save a copy to a file, then delete old scrims.",
    unavailable: "This browser does not allow saving here. Try a window that is not private.",
    "rollback-failed": "Saving stopped halfway. Check the list, then try again.",
    id: "Nothing was saved. Load the page again and try once more.",
    missing: "This scrim is already gone.",
    "undo-expired": "It can no longer be brought back. Write it down again.",
    "changed-elsewhere": "This scrim was changed in another tab.",
    "deleted-elsewhere": "This scrim was deleted in another tab.",
    "stored-unreadable": "A stored record cannot be read, so nothing was changed. It is kept as it is.",
    format: "This is not a file of scrims.",
    broken: "This file is damaged. Nothing was loaded.",
    newer: "This file comes from a newer version of Opponent Scout. Nothing was loaded.",
    "too-large": "This file is too large. Nothing was loaded.",
    "future-change": "This file has changes dated in the future. Check the clock of the device it comes from. Nothing was loaded.",
  };
  assert.deepEqual(REASON_TEXT, expected);
  for (const reason of Object.keys(expected) as SaveProblem[]) {
    assert.equal(reasonText(reason), expected[reason]);
    assert.ok(!reasonText(reason).toLowerCase().includes("wanted five"));
  }
  assert.equal(reasonTextFor("broken", "export"), "Could not make the backup file.");
  assert.equal(reasonTextFor("broken", "undo"), expected["undo-expired"]);
  assert.equal(reasonTextFor("changed-elsewhere", "wanted"), "Something changed in another tab. Try again.");
  assert.equal(reasonTextFor("changed-elsewhere", "start"), "Something changed in another tab. Try again.");
  assert.equal(reasonTextFor("changed-elsewhere", "add"), "Something changed in another tab. Try again.");
  assert.equal(reasonTextFor("changed-elsewhere", "import"), "Something changed in another tab. Try again.");
  assert.equal(reasonTextFor("changed-elsewhere", "update"), expected["changed-elsewhere"]);
});

test("example scrims partition into 11 lines totaling 64 scrims (none left out) and match expected counts", () => {
  const rows = countMaps(EXAMPLE_SCRIMS);
  const { lines, empty } = partitionMaps(rows);
  assert.equal(allMapsHeadline(rows), "We win most on Haven and Lotus.");
  assert.deepEqual(lines.map((r) => r.map), ["haven", "lotus", "split", "bind", "abyss", "corrode", "icebox", "sunset", "ascent", "pearl", "fracture"]);
  assert.deepEqual(empty, ["breeze", "summit"]);
  assert.equal(lines.reduce((sum, r) => sum + r.games, 0), 64);
  for (const [map, exp] of Object.entries(expectedExampleCounts)) {
    const row = lines.find((r) => r.map === map);
    assert.ok(row, map);
    assert.deepEqual([row.won, row.lost], exp.record, map);
    assert.deepEqual(row.withWantedFive && [row.withWantedFive.won, row.withWantedFive.lost], exp.withWantedFive, map);
    assert.deepEqual(row.withAnotherFive && [row.withAnotherFive.won, row.withAnotherFive.lost], exp.withAnotherFive, map);
    assert.deepEqual([row.attack.won, row.attack.lost], exp.attack, map);
    assert.deepEqual([row.defense.won, row.defense.lost], exp.defense, map);
  }
  // A map with a chosen wanted five but 0 scrims is a line, not in empty.
  const withWantedOnly = partitionMaps(countMaps({ scrims: [], wanted: { abyss: five } }));
  assert.deepEqual(withWantedOnly.lines.map((r) => r.map), ["abyss"]);
  assert.ok(!withWantedOnly.empty.includes("abyss"));
});

test("scrim list rows ring only agents outside the five we want and list known opponents newest first", () => {
  const havenRows = scrimListRows(EXAMPLE_SCRIMS, { map: "haven", now });
  assert.equal(havenRows.length, 10);
  assert.equal(havenRows[0].dateText, "Dec 27");
  assert.equal(havenRows[0].outcome, "win");
  assert.equal(havenRows[0].scoreText, "13\u20138");
  assert.equal(havenRows[0].attackText, "7\u20135");
  assert.equal(havenRows[0].defenseText, "6\u20133");
  assert.equal(havenRows[0].differentFive, false);
  assert.ok(havenRows[0].agents.every((a) => !a.ringed));
  const diffRows = havenRows.filter((r) => r.differentFive);
  assert.equal(diffRows.length, 4);
  const dec16 = havenRows.find((r) => r.scrim.id === "example-16-1")!;
  assert.deepEqual(dec16.agents.filter((a) => a.ringed).map((a) => a.agent), ["jett"]);
  const dec9 = havenRows.find((r) => r.scrim.id === "example-09-1")!;
  assert.deepEqual(dec9.agents.filter((a) => a.ringed).map((a) => a.agent), ["killjoy", "fade", "jett"]);

  const iceboxRows = scrimListRows(EXAMPLE_SCRIMS, { map: "icebox", now });
  assert.equal(iceboxRows.filter(r => r.differentFive).length, 2);
  assert.ok(iceboxRows.every(r => r.differentFive === r.agents.some(a => a.ringed)));

  const allRows = scrimListRows(EXAMPLE_SCRIMS, { now });
  assert.equal(allRows.length, 64);
  assert.equal(allRows[0].mapName, "Haven");

  const noSides = scrimListRows({ scrims: [makeScrim("draw", { ours: 12, theirs: 12, attack: null, defense: null })], wanted: {} }, { now })[0];
  assert.equal(noSides.outcome, "draw");
  assert.equal(noSides.attackText, "\u2014");
  assert.equal(noSides.defenseText, "\u2014");

  assert.deepEqual(knownOpponents([
    makeScrim("a", { date: "2026-12-20", opponent: "Grey Owls" }),
    makeScrim("b", { date: "2026-12-27", opponent: "Night Cats" }),
    makeScrim("c", { date: "2026-12-25", opponent: "night cats" }),
    makeScrim("d", { date: "2026-12-26", opponent: "Teal Otters" }),
  ]), ["Night Cats", "Teal Otters", "Grey Owls"]);
});

test("five-agent picker marks slots, advances to next empty, and marks existing agents instead of duplicating", () => {
  let picker = createFivePicker(null);
  assert.equal(picker.active, 0);
  assert.equal(toFive(picker.slots), null);
  picker = pickFiveAgent(picker, "omen");
  assert.deepEqual(picker.slots, ["omen", null, null, null, null]);
  assert.equal(picker.active, 1);
  picker = selectFiveSlot(picker, 3);
  picker = pickFiveAgent(picker, "sova");
  assert.deepEqual(picker.slots, ["omen", null, null, "sova", null]);
  assert.equal(picker.active, 4);
  picker = pickFiveAgent(picker, "neon");
  assert.deepEqual(picker.slots, ["omen", null, null, "sova", "neon"]);
  assert.equal(picker.active, 1);
  // Pressing an agent already in the five marks its place without changing slots.
  const beforeDup = picker.slots;
  picker = pickFiveAgent(picker, "sova");
  assert.equal(picker.slots, beforeDup);
  assert.equal(picker.active, 3);
  // Filling the last two slots leaves active on the last filled slot.
  picker = selectFiveSlot(picker, 1);
  picker = pickFiveAgent(picker, "cypher");
  assert.equal(picker.active, 2);
  picker = pickFiveAgent(picker, "breach");
  assert.deepEqual(toFive(picker.slots), ["omen", "cypher", "breach", "sova", "neon"]);
  assert.equal(picker.active, 2);
});

test("form handles defaults, map auto-fill without replacing manual picks, edit, add-another and typed validation", () => {
  const empty = emptyScrimForm(now);
  assert.equal(empty.date, "2026-12-28");
  assert.equal(empty.map, null);
  assert.equal(empty.fiveTouched, false);

  // Choosing Haven fills wanted five; switching to Icebox fills last scrim five; switching to Abyss clears.
  const havenPicked = chooseFormMap(empty, "haven", EXAMPLE_SCRIMS);
  assert.deepEqual(toFive(havenPicked.five.slots), EXAMPLE_SCRIMS.wanted.haven);
  assert.equal(havenPicked.fiveTouched, false);
  const withHistory = { wanted: {}, scrims: EXAMPLE_SCRIMS.scrims.filter(s => s.map === "icebox") };
  const iceboxPicked = chooseFormMap(havenPicked, "icebox", withHistory);
  assert.equal(iceboxPicked.fiveSource, "last");
  assert.deepEqual(toFive(iceboxPicked.five.slots), defaultFiveForMap("icebox", withHistory));
  const abyssPicked = chooseFormMap(iceboxPicked, "abyss", withHistory);
  assert.equal(toFive(abyssPicked.five.slots), null);

  // Once the coach picks an agent by hand, choosing another map never replaces their five.
  const manual = pickFormAgent(selectFormSlot(havenPicked, 4), "jett");
  assert.equal(manual.fiveTouched, true);
  assert.deepEqual(toFive(manual.five.slots), other);
  const switched = chooseFormMap(manual, "lotus", EXAMPLE_SCRIMS);
  assert.equal(switched.map, "lotus");
  assert.deepEqual(toFive(switched.five.slots), other);

  // Numbers typed as text stay as typed until saving, and invalid fields report in form order.
  const badTyped = {
    ...manual,
    date: "2026-12-30",
    opponent: "   ",
    ours: "13.5",
    theirs: "abc",
    attackWon: "7",
    attackLost: "",
    defenseWon: "100",
    defenseLost: "5",
  };
  const badResult = buildScrimInput(badTyped, now);
  assert.ok(!badResult.ok);
  assert.equal(badResult.firstField, "date");
  assert.equal(badResult.problems.date, "Enter a date no later than tomorrow.");
  assert.equal(badResult.problems.opponent, "Enter who we played.");
  assert.equal(badResult.problems.ours, "Enter a whole number from 0 to 99.");
  assert.equal(badResult.problems.theirs, "Enter a whole number from 0 to 99.");
  assert.equal(badResult.problems.attack, "Enter both attack rounds, or leave both empty.");
  assert.equal(badResult.problems.defense, "Enter whole numbers from 0 to 99 for defense.");

  // Empty form (today's date valid) reports missing opponent, map, score (single sentence), five; firstField is opponent.
  const emptyResult = buildScrimInput(empty, now);
  assert.ok(!emptyResult.ok);
  assert.equal(emptyResult.firstField, "opponent");
  assert.equal(emptyResult.problems.opponent, "Enter who we played.");
  assert.equal(emptyResult.problems.map, "Choose a map.");
  assert.equal(emptyResult.problems.ours, "Enter the score.");
  assert.equal(emptyResult.problems.theirs, undefined);
  assert.equal(emptyResult.problems.five, "Choose five agents.");

  // 0-0 score, long opponent, empty date, and side rounds exceeding score.
  const zeroAndLong = buildScrimInput({
    ...manual,
    date: "",
    opponent: "A".repeat(41),
    ours: "0",
    theirs: "0",
    attackWon: "1",
    attackLost: "0",
    defenseWon: "0",
    defenseLost: "1",
  }, now);
  assert.ok(!zeroAndLong.ok);
  assert.equal(zeroAndLong.problems.date, "Enter a date.");
  assert.equal(zeroAndLong.problems.opponent, "Use 40 characters or fewer.");
  assert.equal(zeroAndLong.problems.ours, "Enter at least one round.");
  assert.equal(zeroAndLong.problems.attack, "Attack rounds cannot be more than the score.");
  assert.equal(zeroAndLong.problems.defense, "Defense rounds cannot be more than the score.");

  // Regulation sides mismatch reports on sides.
  const sideMismatch = buildScrimInput({
    ...manual,
    opponent: "Night Cats",
    ours: "13",
    theirs: "10",
    attackWon: "6",
    attackLost: "5",
    defenseWon: "6",
    defenseLost: "5",
  }, now);
  assert.ok(!sideMismatch.ok);
  assert.equal(sideMismatch.firstField, "sides");
  assert.equal(sideMismatch.problems.sides, "Attack and defense do not add up to the score.");

  // Combined attack + defense exceeding score reports on sides.
  const sideExceed = buildScrimInput({
    ...manual,
    opponent: "Night Cats",
    ours: "13",
    theirs: "10",
    attackWon: "8",
    attackLost: "5",
    defenseWon: "7",
    defenseLost: "5",
  }, now);
  assert.ok(!sideExceed.ok);
  assert.equal(sideExceed.firstField, "sides");
  assert.equal(sideExceed.problems.sides, "Attack and defense cannot be more than the score.");

  // Valid form builds ScrimInput; "Save and add another" keeps date and opponent and clears the rest.
  const goodForm = {
    ...manual,
    opponent: "  Night Cats  ",
    ours: "13",
    theirs: "11",
    attackWon: "",
    attackLost: "",
    defenseWon: "",
    defenseLost: "",
  };
  const built = buildScrimInput(goodForm, now);
  assert.ok(built.ok);
  assert.deepEqual(built.value, {
    date: "2026-12-28",
    opponent: "Night Cats",
    map: "haven",
    ours: 13,
    theirs: 11,
    attack: null,
    defense: null,
    five: other,
  });

  const another = resetFormForAnother(goodForm);
  assert.equal(another.date, "2026-12-28");
  assert.equal(another.opponent, "  Night Cats  ");
  assert.equal(another.map, null);
  assert.equal(another.ours, "");
  assert.equal(another.theirs, "");
  assert.equal(another.fiveTouched, false);
  assert.equal(toFive(another.five.slots), null);

  // Edit form loads an existing scrim and protects its five from map switches.
  const edit = scrimFormFromScrim(EXAMPLE_SCRIMS.scrims[0]);
  assert.equal(edit.date, "2026-12-27");
  assert.equal(edit.opponent, "Night Cats");
  assert.equal(edit.ours, "13");
  assert.equal(edit.attackWon, "7");
  assert.equal(edit.fiveTouched, true);
  assert.deepEqual(toFive(chooseFormMap(edit, "lotus", EXAMPLE_SCRIMS).five.slots), EXAMPLE_SCRIMS.scrims[0].five);

  // Preset map from one-map screen pre-selects map and auto-fills from own book, and source line matches.
  const preset = emptyScrimForm(now, "haven", EXAMPLE_SCRIMS);
  assert.equal(preset.map, "haven");
  assert.equal(preset.fiveSource, "wanted");
  assert.equal(fiveSourceLine("haven", "wanted", false), "The five we want on Haven. Press a face to swap.");
  assert.equal(fiveSourceLine("icebox", "last", false), "The five of our last scrim on Icebox. Press a face to swap.");
  assert.equal(fiveSourceLine("abyss", "empty", true), "Press a face to add an agent.");
  assert.equal(fiveSourceLine("haven", "manual", false), "Press a face to swap.");
});

test("scrim routes round-trip, drop bad params, and settle missing edits and example-only views", () => {
  const cases: [string, ScrimPlace][] = [
    ["?scrims=", { view: "maps" }],
    ["?scrims=all", { view: "all" }],
    ["?scrims=map&map=haven", { view: "map", map: "haven" }],
    ["?scrims=five&map=haven", { view: "five", map: "haven" }],
    ["?scrims=add", { view: "add", map: null }],
    ["?scrims=add&map=haven", { view: "add", map: "haven" }],
    ["?scrims=edit&id=abc123", { view: "edit", id: "abc123" }],
  ];
  for (const [href, scrims] of cases) {
    assert.deepEqual(readPlace(href).scrims, scrims, href);
    assert.equal(hrefOf({ scrims }), href, href);
  }
  assert.deepEqual(readPlace("?scrims=map&map=notamap").scrims, { view: "maps" });
  assert.deepEqual(readPlace("?scrims=edit&id=example-27-1").scrims, { view: "maps" });
  assert.deepEqual(readPlace("?scrims=unknown").scrims, { view: "maps" });
  assert.deepEqual(settleScrimPlace({ view: "edit", id: "gone" }, { example: false, hasScrim: () => false }), { place: { view: "maps" }, gone: true });
  assert.deepEqual(settleScrimPlace({ view: "edit", id: "ok" }, { example: false, hasScrim: (id) => id === "ok" }), { place: { view: "edit", id: "ok" }, gone: false });
  assert.deepEqual(settleScrimPlace({ view: "five", map: "haven" }, { example: true, hasScrim: () => false }), { place: { view: "map", map: "haven" }, gone: false });
});

test("nextVersionConflict keeps the headline on the same version and switches to once more only on a newer version", () => {
  const sameScrim = (a: Scrim, b: Scrim) => a.changedAt === b.changedAt;
  const v1 = makeScrim("s1", { changedAt: "2026-12-28T00:00:01.000Z" });
  const v2 = makeScrim("s1", { changedAt: "2026-12-28T00:00:02.000Z" });

  // Scrim: first conflict -> again: false; same version again -> stays false; another version -> true; same after once more -> stays true.
  const first = nextVersionConflict(null, v1, sameScrim);
  assert.deepEqual(first, { stored: v1, again: false });
  assert.equal(nextVersionConflict(first, { ...v1 }, sameScrim), first);
  const second = nextVersionConflict(first, v2, sameScrim);
  assert.deepEqual(second, { stored: v2, again: true });
  assert.equal(nextVersionConflict(second, { ...v2 }, sameScrim), second);

  // Wanted five: order-insensitive and includes "none chosen" (null).
  const reversed: Five = [five[4], five[3], five[2], five[1], five[0]];
  const f1 = nextVersionConflict<Five | null>(null, five, sameWantedFive);
  assert.deepEqual(f1, { stored: five, again: false });
  assert.equal(nextVersionConflict(f1, reversed, sameWantedFive), f1);
  const fCleared = nextVersionConflict(f1, null, sameWantedFive);
  assert.deepEqual(fCleared, { stored: null, again: true });
  assert.equal(nextVersionConflict(fCleared, null, sameWantedFive), fCleared);
  const fFromNone = nextVersionConflict<Five | null>(null, null, sameWantedFive);
  assert.deepEqual(fFromNone, { stored: null, again: false });
  assert.equal(nextVersionConflict(fFromNone, null, sameWantedFive), fFromNone);
  const fAfterNone = nextVersionConflict(fFromNone, other, sameWantedFive);
  assert.deepEqual(fAfterNone, { stored: other, again: true });
});

test("optional scrim fields focus their own error and clear after Save and add another", () => {
  const form = scrimFormFromScrim(makeScrim("edit", { memo: "a\nb", video: "https://example.org/" }));
  for (const patch of [{ video: "/relative" }, { memo: "x".repeat(1001) }]) {
    const result = buildScrimInput({ ...form, ...patch }, now);
    assert.ok(!result.ok);
    assert.equal(result.firstField, Object.keys(patch)[0]);
  }
  const next = resetFormForAnother(form);
  assert.equal(next.memo, undefined);
  assert.equal(next.video, undefined);
});

test("map summary counts only listed halves, independently, including one-sided entries and excluding overtime", () => {
  const summary = (...scrims: Scrim[]) => mapSummaryLine(countMaps({ scrims, wanted: {} }).find(r => r.map === "haven")!);
  const none = makeScrim("1");
  const zero = { won: 0, lost: 0 };
  assert.equal(summary(none), "1 won, 0 lost in 1 scrim on Haven.");
  assert.equal(summary(makeScrim("2", { attack: zero, defense: zero })), summary(none));
  // No full stop before a middle dot, also when only a count of scrims follows.
  assert.equal(summary(makeScrim("2", { attack: zero, defense: zero }), none), "2 won, 0 lost in 2 scrims on Haven · 1 without sides");
  const a = makeScrim("3", { attack: { won: 5, lost: 7 } });
  const d = makeScrim("4", { defense: { won: 6, lost: 5 } });
  assert.equal(summary(a, none), "2 won, 0 lost in 2 scrims on Haven · Attack 42% · 12 R · 1 without sides · 1 with one side only");
  const overtime = makeScrim("5", { ours: 15, theirs: 13, attack: { won: 8, lost: 4 }, defense: { won: 4, lost: 8 } });
  assert.equal(summary(a, d, none, overtime), "4 won, 0 lost in 4 scrims on Haven · Attack 54% · 24 R · Defense 43% · 23 R · 1 without sides · 2 with one side only");
  for (const row of countMaps(EXAMPLE_SCRIMS)) {
    for (const side of ["attack", "defense"] as const) {
      const rounds = EXAMPLE_SCRIMS.scrims.filter(s => s.map === row.map)
        .reduce((n, s) => n + (s[side]?.won ?? 0) + (s[side]?.lost ?? 0), 0);
      assert.equal(row[side].won + row[side].lost, rounds);
    }
  }
});
