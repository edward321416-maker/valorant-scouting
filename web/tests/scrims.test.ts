
import { test } from "node:test";
import assert from "node:assert/strict";
import { KNOWN_MAPS } from "../src/prep/link.ts";
import { SCRIM_AGENTS } from "../src/path/scrims/agents.ts";
import { countAll, countMaps, countRecord, listScrims, outsideWantedFive, sameFive } from "../src/path/scrims/counts.ts";
import { EXAMPLE_SCRIMS } from "../src/path/scrims/example.ts";
import { SCRIM_MAPS, validateScrim, validateScrimInput, type Field, type Five, type Scrim } from "../src/path/scrims/model.ts";
import { expectedExampleCounts } from "./scrims.expected.ts";

const five: Five = ["omen", "cypher", "sova", "breach", "neon"];
const reversed: Five = ["neon", "breach", "sova", "cypher", "omen"];
const other: Five = ["omen", "cypher", "sova", "breach", "jett"];
const base: Scrim = {
  id: "one", changedAt: "2026-12-28T00:00:00.000Z", date: "2026-12-27", opponent: "Night Cats", map: "haven",
  ours: 13, theirs: 11, five,
};
const typed = (input: unknown) => validateScrimInput(input, new Date(2026, 11, 28, 12));

test("app map keys and every playable agent are usable when offline", () => {
  assert.equal(SCRIM_MAPS, KNOWN_MAPS);
  // These persisted keys must keep working even when the live game pool changes.
  for (const map of "abyss ascent bind breeze corrode fracture haven icebox lotus pearl split summit sunset".split(" ")) {
    assert.ok(SCRIM_MAPS.some((key) => key === map), map);
  }
  for (const agent of ("astra breach brimstone chamber clove cypher deadlock fade gekko harbor hush iso jett kay/o killjoy " +
    "miks neon omen phoenix raze reyna sage skye sova tejo veto viper vyse waylay yoru").split(" ")) {
    assert.ok(SCRIM_AGENTS.some(({ key }) => key === agent), agent);
  }
  assert.equal(new Set(SCRIM_AGENTS.map(({ id }) => id)).size, SCRIM_AGENTS.length);
  assert.equal(new Set(SCRIM_AGENTS.map(({ key }) => key)).size, SCRIM_AGENTS.length);
  for (const { key, name, role } of SCRIM_AGENTS) {
    assert.equal(key, name.toLowerCase());
    assert.ok(["Duelist", "Controller", "Initiator", "Sentinel"].includes(role));
  }
  assert.equal(SCRIM_AGENTS.find((a) => a.key === "kay/o")?.name, "KAY/O");
});

test("accept ties, played-out regulation and an overtime remainder", () => {
  assert.ok(typed({ ...base, ours: 12, theirs: 12 }).ok);
  assert.ok(typed({ ...base, ours: 15, theirs: 9, attack: { won: 7, lost: 5 }, defense: { won: 8, lost: 4 } }).ok);
  assert.ok(typed({ ...base, ours: 15, theirs: 13, attack: { won: 6, lost: 6 }, defense: { won: 6, lost: 6 } }).ok);
  assert.ok(typed({ ...base, ours: 13, theirs: 0 }).ok);
  assert.ok(typed({ ...base, ours: 0, theirs: 1 }).ok);
});

test("independent sides can be absent, zero or partial", () => {
  for (const side of ["attack", "defense"]) {
    assert.ok(typed({ ...base, [side]: { won: 2, lost: 0 } }).ok);
    assert.ok(typed({ ...base, [side]: { won: 0, lost: 0 } }).ok);
  }
  const checked = validateScrim({ ...base, date: "2024-02-29", opponent: "  " + "🐈".repeat(40) + "  ", attack: null });
  assert.ok(checked.ok);
  assert.equal(checked.value.opponent, "🐈".repeat(40));
  assert.equal(checked.value.attack, null);
  assert.equal(checked.value.defense, null);
});

test("typed names are cleaned and round and date limits apply at their boundaries", () => {
  const checked = typed({ ...base, opponent: "  \u202ECat\u0000s \u00A0 \u200B Club\u2028\u2029\u2069 " });
  assert.ok(checked.ok);
  assert.equal(checked.value.opponent, "Cats Club");
  assert.ok(!typed({ ...base, opponent: "\u2066\u0007\u200B\u2029" }).ok);
  assert.ok(typed({ ...base, ours: 99, theirs: 99, attack: { won: 99, lost: 99 } }).ok);
  assert.ok(!typed({ ...base, ours: 100 }).ok);
  assert.ok(!typed({ ...base, theirs: 100 }).ok);
  assert.ok(!typed({ ...base, date: "2019-12-31" }).ok);
  assert.ok(typed({ ...base, date: "2020-01-01" }).ok);
  assert.ok(typed({ ...base, date: "2026-12-29" }).ok);
  assert.ok(!typed({ ...base, date: "2026-12-30" }).ok);
  assert.ok(validateScrim({ ...base, date: "2099-12-31" }).ok);
  assert.ok(!validateScrim({ ...base, date: "2100-01-01" }).ok);
});

test("return the offending field and a reason for each invalid input", () => {
  const bad: [Field, object][] = [
    ["date", { date: "2026-02-29" }], ["date", { date: "2026-2-02" }], ["date", { date: "2026-04-31" }],
    ["opponent", { opponent: "   " }], ["opponent", { opponent: "a".repeat(41) }], ["opponent", { opponent: 2 }],
    ["map", { map: "elsewhere" }], ["ours", { ours: 0, theirs: 0 }], ["ours", { ours: 2.5 }],
    ["theirs", { theirs: -1 }], ["theirs", { theirs: Infinity }], ["theirs", { theirs: "11" }],
    ["attack", { attack: { won: 1, lost: -1 } }], ["defense", { defense: { won: 1 } }],
    ["attack", { attack: { won: 14, lost: 0 } }], ["defense", { defense: { won: 0, lost: 12 } }],
    ["sides", { attack: { won: 7, lost: 5 }, defense: { won: 6, lost: 5 } }],
    ["sides", { ours: 14, attack: { won: 8, lost: 4 }, defense: { won: 7, lost: 8 } }],
    ["five", { five: five.slice(1) }], ["five", { five: [...five, "jett"] }],
    ["five", { five: [five[0], ...five.slice(0, 4)] }], ["five", { five: ["unknown", ...five.slice(1)] }],
    ["id", { id: "" }], ["changedAt", { changedAt: "2026-12-32T00:00:00.000Z" }],
  ];
  for (const [field, patch] of bad) {
    const result = validateScrim({ ...base, ...patch });
    assert.ok(!result.ok, JSON.stringify(patch));
    assert.equal(result.problem.field, field, JSON.stringify(patch));
    assert.ok(result.problem.message.length > 0);
  }
});

const match = (count: number, won: number, map: Scrim["map"] = "haven", drawn = 0) =>
  Array.from({ length: count }, (_, i): Scrim => ({
    ...base, id: map + "-" + i, map, ours: i < won ? 13 : 12, theirs: i < won ? 11 : i < won + drawn ? 12 : 13,
  }));

test("use all games including draws for half-up whole percent and grade the rounded number", () => {
  assert.deepEqual(countRecord(match(8, 5, "haven", 1)), { games: 8, won: 5, lost: 2, drawn: 1, winRate: 63 });
  const rows = countMaps({ wanted: {}, scrims: [
    ...match(47, 28, "haven"), ...match(47, 19, "lotus"), ...match(3, 1, "bind"),
    ...match(5, 2, "pearl"), ...match(3, 2, "split"), ...match(3, 2, "ascent"),
    ...match(4, 2, "fracture"), ...match(2, 2, "breeze"),
  ] });
  assert.deepEqual(rows.filter((row) => row.games).map((row) => [row.map, row.winRate, row.level]), [
    ["ascent", 67, "strong"], ["split", 67, "strong"], ["haven", 60, "strong"], ["fracture", 50, "even"],
    ["lotus", 40, "weak"], ["pearl", 40, "weak"], ["bind", 33, "weak"], ["breeze", 100, "few"],
  ]);
  assert.ok(rows.slice(8).every((row) => row.games === 0 && row.level === "few" && row.winRate === null));
  const tie = countMaps({ wanted: {}, scrims: [...match(4, 2, "haven"), ...match(6, 3, "lotus")] });
  assert.deepEqual(tie.slice(0, 2).map((row) => row.map), ["lotus", "haven"]);
});

test("preferred fives are sets and current choices apply to all old scrims", () => {
  const scrims = [{ ...base, five: reversed }, { ...base, id: "two", ours: 11, theirs: 13, five: other }];
  const current = (wanted: Five | null) => countMaps({ scrims, wanted: { haven: wanted } })[0];
  assert.ok(sameFive(five, reversed));
  assert.deepEqual(outsideWantedFive(reversed, five), []);
  assert.deepEqual(outsideWantedFive(other, five), ["jett"]);
  assert.equal(outsideWantedFive(other, null), null);
  assert.equal(current(five).withWantedFive?.won, 1);
  assert.equal(current(five).withAnotherFive?.lost, 1);
  assert.equal(current(other).withWantedFive?.lost, 1);
  assert.equal(current(other).withAnotherFive?.won, 1);
  assert.equal(current(null).withWantedFive, null);
  assert.equal(current(null).withAnotherFive, null);
});

test("side totals and coverage count each side independently, including known zeroes", () => {
  const scrims = [
    { ...base, attack: { won: 2, lost: 3 } },
    { ...base, defense: { won: 3, lost: 2 } },
    { ...base, attack: { won: 0, lost: 0 } },
    { ...base, attack: null },
  ];
  const row = countMaps({ scrims, wanted: {} })[0];
  assert.deepEqual(row.attack, { games: 2, won: 2, lost: 3 });
  assert.deepEqual(row.defense, { games: 1, won: 3, lost: 2 });
});

test("give the earliest date and show the newest entries first overall and by map", () => {
  const scrims: Scrim[] = [
    { ...base, id: "middle", date: "2026-10-02" },
    { ...base, id: "old", date: "2026-10-01" },
    { ...base, id: "new", map: "lotus", date: "2026-10-03" },
    { ...base, id: "same-day", date: "2026-10-02", changedAt: "2026-12-28T00:00:01.000Z" },
  ];
  assert.deepEqual(listScrims(scrims).map((s) => s.id), ["new", "same-day", "middle", "old"]);
  assert.deepEqual(listScrims(scrims, "haven").map((s) => s.id), ["same-day", "middle", "old"]);
  assert.deepEqual(listScrims(scrims, "split"), []);
  assert.deepEqual(countAll(scrims), { firstDate: "2026-10-01", games: 4, won: 4, lost: 0, drawn: 0, winRate: 100 });
  assert.deepEqual(countAll([]), { firstDate: null, games: 0, won: 0, lost: 0, drawn: 0, winRate: null });
});

test("the 64 fictional scrims validate and match every supplied expected total", () => {
  const book = EXAMPLE_SCRIMS;
  const rows = countMaps(book);
  const record = (row: ReturnType<typeof countRecord> | null) => row && [row.won, row.lost];
  assert.equal(book.scrims.length, 64);
  assert.equal(new Set(book.scrims.map((s) => s.id)).size, 64);
  assert.ok(book.scrims.every((s) => validateScrim(s).ok));
  assert.deepEqual(countAll(book.scrims), { firstDate: "2026-12-01", games: 64, won: 33, lost: 31, drawn: 0, winRate: 52 });
  assert.equal(rows.reduce((sum, row) => sum + row.games, 0), 64);
  for (const [map, expected] of Object.entries(expectedExampleCounts)) {
    const row = rows.find((s) => s.map === map);
    assert.ok(row);
    assert.deepEqual({
      record: record(row), withWantedFive: record(row.withWantedFive), withAnotherFive: record(row.withAnotherFive),
      attack: [row.attack.won, row.attack.lost], defense: [row.defense.won, row.defense.lost],
    }, expected, map);
    assert.equal(row.attack.games, row.games);
    assert.equal(row.defense.games, row.games);
  }
});
