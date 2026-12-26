// Pure helpers for coach lines (src/path/lineWords.ts and src/path/lines.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Habit } from "../src/prep/habit.ts";
import { habitId, draftFor } from "../src/prep/noteSync.ts";
import type { StorageLike } from "../src/prep/store.ts";
import type { Clip } from "../src/path/habits.ts";
import {
  NOT_SAVED,
  aboutLine,
  doubtWords,
  doubtsLine,
  fromCoach,
  goneLine,
  longLink,
  matchLabel,
  oneLine,
  problemWith,
  toDo,
  unreadLine,
  whatLine,
  whereLine,
  type About,
} from "../src/path/lineWords.ts";
import {
  aboutOf,
  clipFor,
  clipIdOf,
  exampleSeed,
  hasStarted,
  inPathOrder,
  inRows,
  keepStarted,
  readExampleLines,
  sceneOf,
} from "../src/path/lines.ts";
import type { MatchPath } from "../src/path/matchPath.ts";

function makeHabit(over: Partial<Habit> = {}): Habit {
  return {
    player: { id: "971", name: "Birch" },
    agent: "breach",
    map: "lotus",
    side: "attack",
    ability: { key: "flashpoint", slot: "ability2", name: "Flashpoint" },
    area: "C Lobby",
    window: { index: 0, from_s: 0, to_s: 20, label: "first 20s" },
    rounds_seen: 8,
    eligible_rounds: 10,
    rate: 0.8,
    games: 3,
    last_seen: "2031-08-25T18:00:00Z",
    kind: "own",
    league: { players: 5, rate: 0.2 },
    others: null,
    spot: { u: 0.4, v: 0.5 },
    evidence: [
      { series_id: "800001", game_number: 1, date: "2031-08-20T18:00:00Z", opponent: "Teal Otters", rounds: [1, 4], eligible_rounds: 5 },
      { series_id: "800002", game_number: 2, date: "2031-08-25T18:00:00Z", opponent: "Grey Owls", rounds: [2], eligible_rounds: 5 },
    ],
    ...over,
  };
}

function makeClip(over: Partial<Clip> = {}): Clip {
  return {
    id: "800002-2-2",
    video: "abcdefghijk",
    start: 120.5,
    end: 133.5,
    round: 2,
    opponent: "Grey Owls",
    team: null,
    ...over,
  };
}

// ---- lineWords.ts

test("aboutLine, whereLine, whatLine with known and unknown agent, place, and window", () => {
  const full: About = {
    map: "lotus",
    side: "attack",
    opponentPlayer: "Birch",
    agent: "breach",
    ability: "Flashpoint",
    area: "C Lobby",
    windowIndex: 0,
  };
  assert.equal(aboutLine(full), "Lotus, Birch's flash");
  assert.equal(whereLine(full, "Red Foxes Esports"), "Lotus, Red Foxes attack, first 20 seconds");
  assert.equal(whatLine(full), "Birch flashes from C Lobby");

  // Setup window (4) for Vyse Arc Rose: "sets Arc Rose" -> thing is "Arc Rose".
  const setup: About = { ...full, side: "defense", agent: "vyse", ability: "ARC ROSE", windowIndex: 4 };
  assert.equal(aboutLine(setup), "Lotus, Birch's Arc Rose");
  assert.equal(whereLine(setup, "Red Foxes (1)"), "Lotus, Red Foxes defend, before the round");
  assert.equal(whatLine(setup), "Birch sets Arc Rose from C Lobby");

  // Later windows 1, 2, 3.
  assert.equal(whereLine({ ...full, windowIndex: 1 }, "Red Foxes"), "Lotus, Red Foxes attack, 20 to 40 seconds in");
  assert.equal(whereLine({ ...full, windowIndex: 2 }, "Red Foxes"), "Lotus, Red Foxes attack, 40 to 60 seconds in");
  assert.equal(whereLine({ ...full, windowIndex: 3 }, "Red Foxes"), "Lotus, Red Foxes attack, after a minute");

  // Unknown agent, place and window (e.g. from an older player link).
  const sparse: About = {
    map: "pearl",
    side: "defense",
    opponentPlayer: "ash",
    agent: null,
    ability: "SNAKE BITE",
    area: null,
    windowIndex: null,
  };
  assert.equal(aboutLine(sparse), "Pearl, ash's Snake Bite");
  assert.equal(whereLine(sparse, "Red Foxes"), "Pearl, Red Foxes defend");
  assert.equal(whatLine(sparse), "ash uses Snake Bite");
});

test("toDo, matchLabel, and fromCoach cover zero, one, several, and old match labels", () => {
  assert.equal(toDo("OXY", 0), "OXY, nothing to do yet");
  assert.equal(toDo("OXY", 1), "OXY, one thing to do");
  assert.equal(toDo("OXY", 3), "OXY, three things to do");
  assert.equal(toDo("OXY", 12), "OXY, twelve things to do");
  assert.equal(toDo("OXY", 13), "OXY, 13 things to do");

  const label = matchLabel("Cloud9", "Red Foxes Esports", "2031-08-29T19:00:00Z");
  assert.equal(label, "Cloud9 vs Red Foxes · Aug 29");
  assert.equal(fromCoach("Red Foxes Esports", label), "From your coach, for Red Foxes on Aug\u00a029");
  assert.equal(fromCoach("Red Foxes", "Cloud9 vs Red Foxes"), "From your coach, for Red Foxes");
});

test("oneLine, problemWith, doubtWords, and sheet notices cover singular and plural", () => {
  assert.equal(oneLine("  Hold\n\tthe   angle \r\n "), "Hold the angle");
  assert.equal(oneLine("a".repeat(200)).length, 160);
  assert.equal(oneLine("   \n\t "), "");

  assert.equal(problemWith(null, "Hold A", 0, "lotus"), "Choose a player first.");
  assert.equal(problemWith("OXY", "   \n ", 0, "lotus"), "Write what they should do.");
  assert.equal(problemWith("OXY", "Hold A", 3, "lotus"), "OXY already has three lines on Lotus. Change one of those first.");
  assert.equal(problemWith("OXY", "Hold A", 2, "lotus"), null);

  assert.equal(doubtWords("numbers"), "Not on the sheet: the numbers changed since you wrote it.");
  assert.equal(doubtWords("video"), "Not on the sheet: the video changed since you wrote it.");

  assert.equal(doubtsLine(1), "One line is off the sheet until you check it:");
  assert.equal(doubtsLine(3), "3 lines are off the sheet until you check them:");

  assert.equal(goneLine(1), "One saved line is about a habit that is no longer here, so it is not sent.");
  assert.equal(goneLine(2), "2 saved lines are about habits that are no longer here, so they are not sent.");

  assert.equal(NOT_SAVED, "This browser does not save your lines: they are gone after a reload.");
  assert.equal(unreadLine(0, false), null);
  assert.equal(unreadLine(1, false), "One saved line could not be read.");
  assert.equal(unreadLine(4, false), "4 saved lines could not be read.");
  assert.equal(unreadLine(0, true), "Your saved lines could not be read.");
  assert.equal(unreadLine(2, true), "Your saved lines could not be read.");

  assert.equal(longLink(2104), "This link has 2,104 characters, so it may not fit into one Discord message.");
});

// ---- lines.ts

test("readExampleLines rejects wrong metadata and drops bad lines while keeping valid ones", () => {
  const validLine = { habit: "971|lotus|attack|flashpoint|C Lobby|0", player: "OXY", text: "Look away, then swing." };
  const file = (over: Record<string, unknown> = {}) => ({
    kind: "example_lines",
    schema_version: 1,
    series: "900001",
    lines: [validLine],
    ...over,
  });

  assert.deepEqual(readExampleLines(null, "900001"), []);
  assert.deepEqual(readExampleLines(file({ kind: "other" }), "900001"), []);
  assert.deepEqual(readExampleLines(file({ schema_version: 2 }), "900001"), []);
  assert.deepEqual(readExampleLines(file({ series: "900002" }), "900001"), []);
  assert.deepEqual(readExampleLines(file({ lines: "nope" }), "900001"), []);

  const mixed = readExampleLines(
    file({
      lines: [
        validLine,
        { ...validLine, player: "Birch" }, // not a Cloud9 player
        { ...validLine, text: "   " }, // blank
        { ...validLine, text: "x".repeat(161) }, // too long
        { ...validLine, drill: "   " }, // blank drill
        { ...validLine, drill: "d".repeat(161) }, // too long drill
        { ...validLine, clip: 123 }, // non-string clip
        { habit: "h2", player: "v1c", text: "Shoot the eye.", drill: "Ten rounds.", clip: "800002-2-2" },
      ],
    }),
    "900001",
  );
  assert.deepEqual(mixed, [
    { habit: validLine.habit, player: "OXY", text: "Look away, then swing.", drill: null, clip: null },
    { habit: "h2", player: "v1c", text: "Shoot the eye.", drill: "Ten rounds.", clip: "800002-2-2" },
  ]);
});

test("exampleSeed skips unknown habits, duplicates, a fourth on a map, and habits that cannot carry a line", () => {
  const h1 = makeHabit({ player: { id: "1", name: "Birch" } });
  const h2 = makeHabit({ player: { id: "2", name: "ash" } });
  const h3 = makeHabit({ player: { id: "3", name: "cedar" } });
  const h4 = makeHabit({ player: { id: "4", name: "pine" } });
  const badHabit = makeHabit({ player: { id: "5", name: "elm" }, rounds_seen: 12, eligible_rounds: 10 }); // rounds_seen > eligible_rounds
  const habits = [h1, h2, h3, h4, badHabit];

  const c1 = makeClip({ id: "800002-2-2", round: 2 });
  const c2 = makeClip({ id: "800001-1-4", round: 4, opponent: "Teal Otters" });

  const seed = exampleSeed(
    [
      { habit: "missing", player: "OXY", text: "Unknown habit", drill: null, clip: null },
      { habit: habitId(badHabit), player: "OXY", text: "Bad numbers", drill: null, clip: null },
      { habit: habitId(h1), player: "OXY", text: "First", drill: null, clip: "800001-1-4" },
      { habit: habitId(h1), player: "v1c", text: "Duplicate habit", drill: null, clip: null },
      { habit: habitId(h2), player: "OXY", text: "Second", drill: "Drill 2", clip: null },
      { habit: habitId(h3), player: "OXY", text: "Third", drill: null, clip: null },
      { habit: habitId(h4), player: "OXY", text: "Fourth on same map", drill: null, clip: null },
      { habit: habitId(h4), player: "v1c", text: "Another player on same map", drill: null, clip: null },
    ],
    habits,
    () => [c1, c2],
  );

  assert.deepEqual(
    seed.map((s) => [habitId(s.habit), s.player, s.text, s.scene?.round ?? null]),
    [
      [habitId(h1), "OXY", "First", 4],
      [habitId(h2), "OXY", "Second", 2],
      [habitId(h3), "OXY", "Third", 2],
      [habitId(h4), "v1c", "Another player on same map", 2],
    ],
  );
});

test("clipFor, sceneOf, and clipIdOf pick the requested or newest clip and round-trip its id", () => {
  const h = makeHabit();
  const cNew = makeClip({ id: "800002-2-2", round: 2, opponent: "Grey Owls" });
  const cOld = makeClip({ id: "800001-1-4", round: 4, opponent: "Teal Otters" });

  assert.equal(clipFor([cNew, cOld], "800001-1-4"), cOld);
  assert.equal(clipFor([cNew, cOld], "missing"), cNew);
  assert.equal(clipFor([cNew, cOld], null), cNew);
  assert.equal(clipFor([], "800001-1-4"), null);

  const sc = sceneOf(h, cOld);
  assert.deepEqual(sc, {
    series: "800001",
    game: 1,
    round: 4,
    opponent: "Teal Otters",
    date: "2031-08-20T18:00:00Z",
    video: "abcdefghijk",
    start: 120.5,
  });
  assert.equal(clipIdOf(sc!), "800001-1-4");
  assert.equal(sceneOf(h, makeClip({ id: "999999-1-1" })), null);
});

test("inPathOrder orders by map plan, then habit screen order, keeping unlisted maps/habits after and ties stable", () => {
  const path: MatchPath = {
    schema_version: 1,
    kind: "match_path",
    target_series_id: "900001",
    team_id: "99",
    as_of: {},
    lineup: { date: null, players: [] },
    maps: {
      ascent: { games: 2, in_a_row: 2, recent: [], gone: [], habits: ["a2", "a1"] },
      lotus: { games: 1, in_a_row: 1, recent: [], gone: [], habits: ["l1"] },
    },
    crowd: {},
  };
  const items = [
    { id: "x1", map: "pearl" },
    { id: "l-extra-1", map: "lotus" },
    { id: "a1", map: "ascent" },
    { id: "l-extra-2", map: "lotus" },
    { id: "a2", map: "ascent" },
    { id: "l1", map: "lotus" },
    { id: "x2", map: "bind" },
  ];
  const ordered = inPathOrder(items, ["lotus", "ascent"], path);
  assert.deepEqual(
    ordered.map((x) => x.id),
    ["l1", "l-extra-1", "l-extra-2", "a2", "a1", "x1", "x2"],
  );
});

test("inRows splits into rows of three, with one empty row for zero cards", () => {
  assert.deepEqual(inRows([]), [[]]);
  assert.deepEqual(inRows([1, 2, 3]), [[1, 2, 3]]);
  assert.deepEqual(inRows([1, 2, 3, 4]), [[1, 2, 3], [4]]);
  assert.deepEqual(inRows([1, 2, 3, 4, 5, 6, 7]), [[1, 2, 3], [4, 5, 6], [7]]);
});

test("aboutOf reads a CoachNote with and without evidence", () => {
  const h = makeHabit();
  const note = draftFor(h, "99", { text: "Hold A", forPlayer: "OXY", drill: null });
  assert.deepEqual(aboutOf(note), {
    map: "lotus",
    side: "attack",
    opponentPlayer: "Birch",
    agent: "breach",
    ability: "Flashpoint",
    area: "C Lobby",
    windowIndex: 0,
  });
  const withoutEv = { ...note, evidence: null };
  assert.deepEqual(aboutOf(withoutEv), {
    map: "lotus",
    side: "attack",
    opponentPlayer: "Birch",
    agent: null,
    ability: "Flashpoint",
    area: null,
    windowIndex: null,
  });
});

test("hasStarted and keepStarted persist the flag and never throw when storage throws", () => {
  const mem = new Map<string, string>();
  const okStorage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };
  assert.equal(hasStarted(okStorage, "900001"), false);
  keepStarted(okStorage, "900001", true);
  assert.equal(hasStarted(okStorage, "900001"), true);
  assert.equal(hasStarted(okStorage, "900002"), false);
  keepStarted(okStorage, "900001", false);
  assert.equal(hasStarted(okStorage, "900001"), false);

  const throwing: StorageLike = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("full");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(hasStarted(null, "900001"), false);
  assert.equal(hasStarted(throwing, "900001"), false);
  keepStarted(null, "900001", true);
  keepStarted(throwing, "900001", true);
  keepStarted(throwing, "900001", false);
});
