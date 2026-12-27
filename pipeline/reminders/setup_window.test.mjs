// The "setup" window: casts before the barrier drops. Run: node --test pipeline/reminders/setup_window.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateGame } from "./backtest_setups.mjs";
import * as rules from "./setup_rules.mjs";
import { SETUP_MAX_OUT, SETUP_SHARE_EXCEPTIONS, SETUP_WINDOW, setupShareProblems, setupTableProblems } from "./setup_rules.mjs";

const game = { game_id: "g1" };
const rounds = [1, 2, 3].map((n) => ({ g: "g1", n, sides: { A: "attacker", B: "defender" }, w: "A" }));
const roster = [{ team_id: "A", player_id: "pa", character_name: "Viper" }, { team_id: "B", player_id: "pb", character_name: "Omen" }];
const areaAt = (x) => x < 500 ? "Left" : "Right";
// [game, round, player, ability, slot, x, y, rel]
const c = (n, key, x, rel, slot = "ABILITY_1", p = "pa") => ["g1", n, p, key, slot, x, 0, rel];
const agg = (casts, setup = [], extra = {}) => aggregateGame(game, rounds, casts, roster, areaAt, { setupCasts: setup, ...extra });
const of = (out, pid) => out.find((p) => p.player_id === pid);

test("the setup window is its own index, after the four timed windows", () => {
  assert.equal(SETUP_WINDOW, 4);
});

test("the existing windows and their numbers do not change when setup casts are added", () => {
  const timed = [c(1, "poison-cloud", 0, 5), c(2, "poison-cloud", 0, 5), c(3, "snake-bite", 1000, 45, "GRENADE")];
  const before = agg(timed);
  const after = agg(timed, [c(1, "toxic-screen", 0, -10, "ABILITY_2"), c(2, "poison-cloud", 1000, -3)]);
  const old = (out) => out.map((p) => ({ ...p, combos: Object.fromEntries(Object.entries(p.combos).filter(([k]) => !k.endsWith(`|${SETUP_WINDOW}`))) }));
  assert.deepEqual(old(after), before);
  assert.deepEqual(before.find((p) => p.player_id === "pa").combos, { "poison-cloud|ABILITY_1|Left|0": 2, "snake-bite|GRENADE|Right|2": 1 });
});

test("a setup cast counts once per round in the setup window, with its area", () => {
  const out = agg([], [c(1, "poison-cloud", 0, -20), c(1, "poison-cloud", 0, -10), c(2, "poison-cloud", 1000, -8)]);
  assert.deepEqual(of(out, "pa").combos, { [`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`]: 1, [`poison-cloud|ABILITY_1|Right|${SETUP_WINDOW}`]: 1 });
});

test("an ability with several charges counts each area once per round", () => {
  const out = agg([], [c(1, "trapwire", 0, -20), c(1, "trapwire", 1000, -15), c(1, "trapwire", 0, -5)]);
  assert.deepEqual(of(out, "pa").combos, { [`trapwire|ABILITY_1|Left|${SETUP_WINDOW}`]: 1, [`trapwire|ABILITY_1|Right|${SETUP_WINDOW}`]: 1 });
});

test("a device that exists once counts only where it stood last before the barrier dropped", () => {
  assert.ok(SETUP_MAX_OUT.get("turret") === 1 && SETUP_MAX_OUT.get("toxic-screen") === 1);
  const out = agg([], [c(1, "turret", 0, -25), c(1, "turret", 1000, -4), c(2, "turret", 0, -9)]);
  assert.deepEqual(of(out, "pa").combos, { [`turret|ABILITY_1|Right|${SETUP_WINDOW}`]: 1, [`turret|ABILITY_1|Left|${SETUP_WINDOW}`]: 1 });
});

test("abilities that are not a set-up (movement, guns, throws) are left out of the setup window", () => {
  assert.ok(!SETUP_MAX_OUT.has("updraft") && !SETUP_MAX_OUT.has("headhunter") && !SETUP_MAX_OUT.has("shock-bolt"));
  const out = agg([], [c(1, "updraft", 0, -5), c(1, "headhunter", 0, -5), c(1, "shock-bolt", 0, -5), c(1, "poison-cloud", 0, -5)]);
  assert.deepEqual(Object.keys(of(out, "pa").combos), [`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`]);
});

test("a setup cast in a round without a verified side or winner is not counted", () => {
  const out = aggregateGame(game, [{ g: "g1", n: 1, sides: { A: "attacker", B: "defender" }, w: null }], [], [], areaAt, { setupCasts: [] });
  assert.deepEqual(out, []);
  const out2 = aggregateGame(game, rounds, [], roster, areaAt, { setupCasts: [c(9, "poison-cloud", 0, -5)] }); // round 9 does not exist
  assert.deepEqual(of(out2, "pa").combos, {});
});

test("detail keeps the caster positions of setup casts too", () => {
  const setup = [c(1, "poison-cloud", 5, -20), c(1, "poison-cloud", 10, -5), c(1, "trapwire", 20, -5), c(1, "trapwire", 30, -20)];
  const out = agg([], setup, { detail: true });
  assert.deepEqual(of(out, "pa").detail, {
    [`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`]: { rounds: [1], at: [[10, 0]] },
    [`trapwire|ABILITY_1|Left|${SETUP_WINDOW}`]: { rounds: [1], at: [[20, 0]] },
  });
});

test("timed detail keeps the earliest cast per round, area and window in round order", () => {
  const timed = [
    c(2, "trapwire", 60, 19), c(1, "trapwire", 30, 10), c(1, "trapwire", 40, 5), c(1, "trapwire", 50, 5),
    c(1, "trapwire", 600, 5), c(1, "trapwire", 40, 25), c(1, "trapwire", 600, 25),
  ];
  const out = agg(timed, [], { detail: true });
  assert.deepEqual(of(out, "pa").detail, {
    "trapwire|ABILITY_1|Left|0": { rounds: [1, 2], at: [[40, 0], [60, 0]] },
    "trapwire|ABILITY_1|Right|0": { rounds: [1], at: [[600, 0]] },
    "trapwire|ABILITY_1|Left|1": { rounds: [1], at: [[40, 0]] },
    "trapwire|ABILITY_1|Right|1": { rounds: [1], at: [[600, 0]] },
  });
});

test("the setup window has no fixed length: a cast long before the barrier is kept", () => {
  assert.equal("SETUP_MAX_S" in rules, false);
  const out = agg([], [c(1, "poison-cloud", 0, -700)]);
  assert.deepEqual(of(out, "pa").combos, { [`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`]: 1 });
});

test("Astra's stars are left out of every window: she places them from anywhere, so the caster's spot says nothing", () => {
  assert.ok(rules.NO_PLACE_KEYS.has("stars"));
  const out = agg([c(1, "stars", 0, 5, "ABILITY_2"), c(2, "stars", 1000, 45, "ABILITY_2"), c(1, "poison-cloud", 0, 5)], [c(1, "stars", 0, -5, "ABILITY_2")]);
  assert.deepEqual(Object.keys(of(out, "pa").combos), ["poison-cloud|ABILITY_1|Left|0"]);
});

test("movement abilities still count in the timed windows (only the setup window leaves them out)", () => {
  const out = agg([c(1, "updraft", 0, 5)], [c(1, "updraft", 0, -5)]);
  assert.deepEqual(Object.keys(of(out, "pa").combos), ["updraft|ABILITY_1|Left|0"]);
});

test("the set-up table: 1 keeps the last cast of the round, 2 keeps every cast", () => {
  const out = agg([], [c(1, "shear", 0, -20), c(1, "shear", 1000, -6), c(1, "razorvine", 0, -20, "GRENADE"), c(1, "razorvine", 1000, -10, "GRENADE")]);
  assert.deepEqual(of(out, "pa").combos, {
    [`shear|ABILITY_1|Right|${SETUP_WINDOW}`]: 1,
    [`razorvine|GRENADE|Left|${SETUP_WINDOW}`]: 1,
    [`razorvine|GRENADE|Right|${SETUP_WINDOW}`]: 1,
  });
  assert.deepEqual([...SETUP_MAX_OUT.values()].filter((v) => v !== 1 && v !== 2), []);
});

test("setupTableProblems: a 1-entry with pairs in 10% of its rounds, a 2-entry with none, only from 200 rounds", () => {
  // [game, round, player, ability, slot, x, y, rel] after the barrier drop
  const rounds = (key, n, pairEvery, gap = 5) =>
    Array.from({ length: n }, (_, i) => {
      const one = ["g", i, "p", key, "ABILITY_1", 0, 0, 10];
      return i % pairEvery === 0 ? [one, ["g", i, "p", key, "ABILITY_1", 0, 0, 10 + gap]] : [one];
    }).flat();
  const table = new Map([["one-ok", 1], ["one-bad", 1], ["two-ok", 2], ["two-bad", 2], ["few", 1]]);
  const casts = [
    ...rounds("one-ok", 200, 20), // pairs in 5% of rounds
    ...rounds("one-bad", 200, 10), // pairs in 10%: contradicted
    ...rounds("two-ok", 200, 100),
    ...rounds("two-bad", 300, 1, 13), // second casts 13 s later: no pair within 12 s
    ...rounds("few", 199, 1), // pairs everywhere but too few rounds
    ...rounds("not-in-table", 300, 1),
  ];
  const { problems, stats } = setupTableProblems(casts, table);
  assert.deepEqual(problems, ["one-bad", "two-bad"]);
  assert.deepEqual(stats["one-ok"], { max: 1, rounds: 200, pairs: 10 });
  assert.deepEqual(stats.few, { max: 1, rounds: 199, pairs: 199 });
  assert.equal(stats["not-in-table"], undefined);
  // another player in the same round is not a pair
  const twoPlayers = setupTableProblems([["g", 1, "a", "x", "", 0, 0, 1], ["g", 1, "b", "x", "", 0, 0, 2]], new Map([["x", 1]]));
  assert.deepEqual(twoPlayers.stats.x, { max: 1, rounds: 2, pairs: 0 });
});

test("setupShareProblems: table entries need a cast before the drop in a third of their rounds; others must stay below", () => {
  // n rounds of one ability, `before` of them with a cast before the barrier drop (and one after in every round)
  const make = (key, n, before) => {
    const setup = [];
    const after = [];
    for (let i = 0; i < n; i++) {
      after.push(["g", i, "p", key, "", 0, 0, 5]);
      if (i < before) setup.push(["g", i, "p", key, "", 0, 0, -5]);
    }
    return { setup, after };
  };
  const parts = [make("set-ok", 300, 100), make("set-low", 300, 99), make("free-ok", 300, 99), make("free-high", 300, 100), make("excused", 300, 300), make("few", 150, 150)];
  const table = new Map([["set-ok", 1], ["set-low", 2], ["never-seen", 1]]);
  const { problems, stats } = setupShareProblems(parts.flatMap((p) => p.setup), parts.flatMap((p) => p.after), table, new Map([["excused", "test"]]));
  assert.deepEqual(problems, ["free-high", "set-low"]);
  assert.deepEqual(stats["set-ok"], { rounds: 300, before: 100, share: 1 / 3, inTable: true });
  assert.equal(stats.few.share, 1, "under 200 rounds: not judged");
  assert.equal(stats["never-seen"].rounds, 0, "a table entry with no data is listed, not judged");
  // a round counts once, however many casts; a cast only before the drop still makes a round
  const once = setupShareProblems([["g", 1, "p", "x", "", 0, 0, -9], ["g", 1, "p", "x", "", 0, 0, -3]], [], new Map([["x", 1]]));
  assert.deepEqual(once.stats.x, { rounds: 1, before: 1, share: 1, inTable: true });
});

test("the set-up table leaves out abilities recorded when triggered or used in the round", () => {
  for (const k of ["rendezvous", "barrier-mesh", "barrier-orb", "arc-rose", "fakeout", "stars"]) assert.ok(!SETUP_MAX_OUT.has(k), k);
  assert.deepEqual([...SETUP_SHARE_EXCEPTIONS.keys()], ["stars", "high-gear"]);
});
