import { pickAgent, roleOrder } from "../src/path/coachPicker.ts";
import { hrefOf, readPlace } from "../src/path/route.ts";
import { emptyFive, blankNotes } from "../src/path/coachPlan.ts";
import { applyPractice, practiceLineup, practiceOptions, removeExamples } from "../src/path/coachPractice.ts";
import { wantedLineup } from "../src/path/scrims/counts.ts";
import { EXAMPLE_SCRIMS } from "../src/path/scrims/example.ts";
import { SCRIM_MAPS } from "../src/path/scrims/model.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, configure, copyToOther, editNotes, formatOf, fresh, noteKey, reset, simulate, startBook, undo, type Plan } from "../src/path/coachPlan.ts";
import { createDraft, fixtureKey } from "../src/path/coachDraft.ts";
import { SCRIM_AGENTS, countRoles } from "../src/path/scrims/agents.ts";

const pool = ["ascent", "bind", "haven", "lotus", "pearl", "icebox", "split"];
const fixture = { series: "42", us: "10", them: "11", cutoff: 100, pool };
function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { values.set(key, raw); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
function complete(plan: Plan) {
  for (const map of pool.slice(0, 6)) {
    plan = advance(plan, pool, { map });
    while (simulate(plan, pool).waiting >= 0) plan = advance(plan, pool, { side: "Attack" });
  }
  return plan;
}

test("all veto orders, independent upper and first, locked settings and persistent set notes", () => {
  for (const format of ["bo3", "bo5", "upper-bo5"] as const)
  for (const first of ["us", "them"] as const)
  for (const upper of ["us", "them"] as const) {
    const b = first === "us" ? "them" : "us";
    const bo3 = format === "bo3";
    const book = configure(startBook(), { format, first, upper });
    assert.equal(book.B.format, format);
    assert.equal(book.A.upper, format === "upper-bo5" ? upper : undefined);
    assert.equal(advance(book.A, pool.slice(1), { map: "bind" }), book.A);
    let plan = complete(book.A);
    const v = simulate(plan, pool);
    assert.ok(v.done);
    assert.deepEqual(v.turns.map(t => t.action), ["Ban", "Ban", "Pick", "Pick", bo3 ? "Ban" : "Pick", bo3 ? "Ban" : "Pick", "Decider"]);
    assert.deepEqual(v.turns.map(t => t.team), [...(format === "upper-bo5" ? [upper, upper] : [first, b]), first, b, first, b, bo3 ? first : b]);
    assert.deepEqual(v.sets.map(s => s.picker), bo3 ? [first, b, null] : [first, b, first, b, null]);
    assert.deepEqual(v.sets.map(s => s.chooser), bo3 ? [b, first, first] : [b, first, b, first, b]);
    assert.deepEqual(v.sets.map(s => s.map), bo3 ? ["haven", "lotus", "split"] : pool.slice(2));
    for (const [set, choice] of v.sets.entries()) {
      assert.equal(choice.number, set + 1);
      plan = editNotes({ ...plan, set }, pool, choice.map!, {
        Main: SCRIM_AGENTS.slice(set, set + 5).map(a => a.key), attack: "go" + set, defense: "hold" + set,
      });
    }
    assert.deepEqual(reset(plan), book.A);
    const locked = { ...book, A: plan };
    assert.equal(configure(locked, { first: b, format: "bo3", upper: b }), locked);
    assert.equal(configure({ ...locked, active: "B" }, { format: "bo3" }).A, plan);
    const copy = copyToOther(locked);
    const storage = memory();
    const tab = createDraft(fixture, storage);
    tab.save(copy);
    assert.deepEqual(createDraft(fixture, storage).snapshot().book, copy);
    assert.equal(simulate(undo(plan), pool).waiting, v.sets.length - 1);
    while (plan.moves.length) plan = undo(plan);
    const switched = configure({ ...book, A: plan }, { format: "bo3" });
    tab.save(switched);
    assert.deepEqual(createDraft(fixture, storage).snapshot().book, switched);
    const restored = complete(plan);
    for (const [i, s] of v.sets.entries()) {
      const notes = restored.notes[noteKey(i, s.map!)];
      assert.equal(notes.attack, "go" + i);
      assert.equal(notes.defense, "hold" + i);
      assert.equal(notes.Main[0], SCRIM_AGENTS[i].key);
    }
    tab.save({ ...copy, B: fresh() });
    assert.deepEqual(createDraft(fixture, storage).snapshot().book.A, copy.A);
    tab.save(startBook());
    assert.equal(storage.getItem(tab.key), null);
  }
});

test("literal v1, old and new writers under one lock, invalid versions and fields", () => {
  const storage = memory(), key = fixtureKey(fixture);
  assert.equal(key, 'coach-plan:v1:["42","10","11",100,["ascent","bind","haven","icebox","lotus","pearl","split"]]');
  const notes = { Main: ["omen","sage","viper","jett","sova"], Sub: [null,"fade",null,null,null],
    opponent: ["raze",null,null,null,null], attack: "go", defense: "stay", tier: "Sub" };
  const book = { active: "A", A: { first: "them", moves: [{ map: "bind" }], notes: { "0:haven": notes }, set: 0 },
    B: { first: "us", moves: [], notes: {}, set: 0 } };
  const old = JSON.stringify({ version: 1, fixture: key, book });
  storage.setItem(key, old);
  const tab = createDraft(fixture, storage);
  assert.equal(formatOf(tab.snapshot().book.A), "bo3");
  assert.deepEqual(tab.snapshot().book, book);
  const next = configure({ ...tab.snapshot().book, active: "B" }, { format: "upper-bo5" });
  storage.setItem(key, JSON.stringify({ version: 1, fixture: key, book: { ...book, active: "B" } }));
  tab.save(next);
  assert.ok(tab.snapshot().status.includes("Edit not saved"));
  tab.save(next);
  const current = storage.getItem(key)!;
  assert.equal(JSON.parse(current).version, 2);
  // Old tab compares previous raw bytes before writing and rejects a non-v1 on refresh.
  assert.notEqual(current, old);
  for (const patch of [{ format: "bad" }, { upper: null }, { format: "bo5" }, { set: 5 }, { moves: [{ side: "Attack" }] }]) {
    const raw = JSON.stringify({ version: 2, fixture: key, book: { ...next, B: { ...next.B, ...patch } } });
    storage.setItem(key, raw);
    const invalid = createDraft(fixture, storage);
    invalid.save(next);
    assert.equal(storage.getItem(key), raw);
    assert.ok(invalid.snapshot().status.includes("Not saved"));
  }
});

test("the saved role catalog covers every selection, including unknown agents", () => {
  const expected = {
    astra: "Controller", breach: "Initiator", brimstone: "Controller", chamber: "Sentinel", clove: "Controller",
    cypher: "Sentinel", deadlock: "Sentinel", fade: "Initiator", gekko: "Initiator", harbor: "Controller",
    hush: "Duelist", iso: "Duelist", jett: "Duelist", "kay/o": "Initiator", killjoy: "Sentinel",
    miks: "Controller", neon: "Duelist", omen: "Controller", phoenix: "Duelist", raze: "Duelist",
    reyna: "Duelist", sage: "Sentinel", skye: "Initiator", sova: "Initiator", tejo: "Initiator",
    veto: "Sentinel", viper: "Controller", vyse: "Sentinel", waylay: "Duelist", yoru: "Duelist",
  };
  assert.deepEqual(Object.fromEntries(SCRIM_AGENTS.map(a => [a.key, a.role])), expected);
  const keys = SCRIM_AGENTS.map(a => a.key);
  const counts = countRoles([...keys, null, "", "unlisted"]);
  assert.equal(counts.unknown, 1);
  assert.equal(Object.values(counts).reduce((a, b) => a + b), keys.length + 1);
  for (const a of SCRIM_AGENTS) assert.equal(countRoles([a.key])[a.role], 1);
});

test("sample records reconcile with all 64 games, flags persist independently per tier", () => {
  const own = { started: false, scrims: [], wanted: {} };
  const rows = EXAMPLE_SCRIMS.scrims;
  assert.equal(rows.length, 64);
  assert.equal(new Set(rows.map(row => row.map)).size, 11);
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].date >= r.date));
  const statuses = new Set<string>();
  for (const map of SCRIM_MAPS) for (const tier of ["Main", "Sub"] as const) {
    const choice = practiceLineup(own, map, tier);
    const here = rows.filter(row => row.map === map);
    if (!here.length) {
      assert.equal(choice, null);
      continue;
    }
    assert.ok(choice?.example);
    const main = wantedLineup(EXAMPLE_SCRIMS, map, "Main")!;
    if (main.status) statuses.add(main.status);
    assert.ok(main.five.every(agent => main.players?.[agent]));
    if (tier === "Sub") {
      const newest = here.find(row => row.five.some(agent => !main.five.includes(agent)));
      assert.deepEqual(choice.five, newest?.five);
    }
    const exact = here.filter(row => [...row.five].sort().join() === [...choice.five].sort().join());
    const { games, won, otherMap, otherFive } = choice.record;
    assert.equal(games, exact.length);
    assert.equal(won, exact.filter(row => row.ours > row.theirs).length);
    assert.equal(otherFive, here.length - games);
    assert.equal(games + otherMap + otherFive, rows.length);
  }
  assert.deepEqual([...statuses].sort(), ["planning", "ready", "testing"]);
  const storage = memory();
  const tab = createDraft(fixture, storage);
  let p = complete(fresh());
  for (const tier of ["Main", "Sub"] as const) p = applyPractice(p, pool, practiceLineup(own, "haven", tier)!);
  tab.save({ ...startBook(), A: p });
  const restored = createDraft(fixture, storage).snapshot().book.A;
  const key = "0:haven";
  assert.deepEqual(restored.notes[key].example, { Main: true, Sub: true });
  const changed = editNotes(restored, pool, "haven", { Main: ["astra", ...restored.notes[key].Main.slice(1)] });
  assert.deepEqual(changed.notes[key].example, { Sub: true });
  const cleared = editNotes(changed, pool, "haven", { Sub: [null, null, null, null, null] });
  assert.equal(cleared.notes[key].example, undefined);
  assert.equal(applyPractice(p, pool, practiceLineup(own, "bind", "Main")!), p);
});

test("both literal v1 Bo3 plans restore all set fives, calls and selection through a save", () => {
  const storage = memory(), key = fixtureKey(fixture);
  function plan(first: string) {
    const moves = [{ map: "ascent" }, { map: "bind" }, { map: "haven" }, { side: "Defense" },
      { map: "lotus" }, { side: "Attack" }, { map: "pearl" }, { map: "icebox" }, { side: "Attack" }];
    const notes = Object.fromEntries(["haven", "lotus", "split"].map((map, i) => [i + ":" + map, {
      Main: ["omen", "sage", "neon", "sova", "fade"], Sub: ["jett", "sova", "viper", "sage", "omen"],
      opponent: ["astra", "neon", "breach", "sage", "sova"], tier: i === 1 ? "Sub" : "Main",
      attack: first + map, defense: map + first,
    }]));
    return { first, moves, notes, set: 2 };
  }
  const book = { active: "B", A: plan("us"), B: plan("them") };
  storage.setItem(key, JSON.stringify({ version: 1, fixture: key, book }));
  const tab = createDraft(fixture, storage);
  assert.deepEqual(tab.snapshot().book, book);
  const edited = editNotes(tab.snapshot().book.B, pool, "split", { defense: "hold" });
  tab.save({ ...tab.snapshot().book, B: edited });
  book.B.notes["2:split"].defense = "hold";
  assert.deepEqual(JSON.parse(storage.getItem(key)!), { version: 1, fixture: key, book });
});

test("prep exposes only available sources, preferring wanted over the newest game on the map", () => {
  const own = { started: true, showing: "example" as const, wanted: {}, scrims: [] };
  assert.equal(practiceOptions(own, "bind", "Main")?.example, true);
  const five = EXAMPLE_SCRIMS.wanted.bind!;
  const recent = EXAMPLE_SCRIMS.choices!.bind!.sub!.five;
  assert.equal(practiceOptions({ ...own, wanted: { bind: five } }, "lotus", "Main"), null);
  const row = { ...EXAMPLE_SCRIMS.scrims[0], map: "bind" as const, five };
  const played = { ...own, scrims: [{ ...row, date: "2026-12-01" }, { ...row, date: "2026-12-02", five: recent }] };
  assert.equal(practiceOptions(played, "lotus", "Main"), null);
  assert.deepEqual(practiceOptions(played, "bind", "Main"), { example: false, five: recent });
  assert.deepEqual(practiceOptions({ ...played, wanted: { bind: five } }, "bind", "Main"), { example: false, five });
});

test("leaving example clears marked tiers in both plans, including undone picks, without touching calls", () => {
  const five = EXAMPLE_SCRIMS.wanted.bind!;
  const notes = { ...blankNotes(), Main: five, Sub: five, attack: "push", defense: "hold", opponent: five };
  const A = { ...fresh(), notes: { "0:bind": { ...notes, example: { Main: true as const } } } };
  const B = { ...fresh(), notes: { "2:bind": { ...notes, example: { Sub: true as const } } } };
  const book = { active: "B" as const, A, B };
  const clean = removeExamples(book);
  assert.deepEqual(clean.A.notes["0:bind"], { ...notes, Main: emptyFive() });
  assert.deepEqual(clean.B.notes["2:bind"], { ...notes, Sub: emptyFive() });
  assert.equal(clean.active, "B");
  assert.equal(book.B.notes["2:bind"].Sub, five);
  assert.deepEqual(removeExamples(clean), clean);
});

test("preview toggles only additions, fills holes and preserves the original order until confirmed", () => {
  const initial = ["sage", null, "jett", null, "neon"] as const;
  const preview = pickAgent(initial, initial, 3, "omen");
  assert.deepEqual(preview, ["sage", null, "jett", "omen", "neon"]);
  const full = pickAgent(initial, preview, 3, "fade");
  assert.equal(pickAgent(initial, full, 3, "viper"), full);
  assert.equal(pickAgent(initial, full, 3, "jett"), full);
  assert.deepEqual(pickAgent(initial, full, 3, "fade"), preview);
  assert.deepEqual(pickAgent(initial, preview, 3, "omen"), initial);
  assert.deepEqual(roleOrder(full), ["jett", "neon", "fade", "omen", "sage"]);
  assert.deepEqual(pickAgent(full, full, 2, "sova"), ["sage", "fade", "sova", "omen", "neon"]);
  assert.deepEqual(initial, ["sage", null, "jett", null, "neon"]);
});

test("only prep slot addresses can reopen the picker", () => {
  for (const slot of ["our-1", "their-5"]) {
    const href = hrefOf({ match: "42", coach: "prep", slot });
    assert.equal(readPlace(href).slot, slot);
    assert.equal(hrefOf(readPlace(href)), href);
  }
  for (const suffix of ["prep&slot=our-0", "prep&slot=their-6", "prep&slot=invalid", "brief&slot=our-1"]) {
    assert.equal(readPlace("?match=42&coach=" + suffix).slot, undefined);
  }
});
