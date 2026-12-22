// The "setup" window: casts before the barrier drops. Run: node --test pipeline/reminders/setup_window.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateGame } from "./backtest_setups.mjs";
import * as rules from "./setup_rules.mjs";
import { MOVEMENT_KEYS, SETUP_WINDOW, SINGLE_DEVICE_KEYS } from "./setup_rules.mjs";

const game = { game_id: "g1" };
const rounds = [1, 2, 3].map((n) => ({ g: "g1", n, sides: { A: "attacker", B: "defender" }, w: "A" }));
const roster = [{ team_id: "A", player_id: "pa", character_name: "Viper" }, { team_id: "B", player_id: "pb", character_name: "Omen" }];
// callout positions: "Left" at x=0, "Right" at x=1000
const callouts = [{ name: "Left", x: 0, y: 0 }, { name: "Right", x: 1000, y: 0 }];
// [game, round, player, ability, slot, x, y, rel]
const c = (n, key, x, rel, slot = "ABILITY_1", p = "pa") => ["g1", n, p, key, slot, x, 0, rel];
const agg = (casts, setup = [], extra = {}) => aggregateGame(game, rounds, casts, roster, callouts, { setupCasts: setup, ...extra });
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
  assert.ok(SINGLE_DEVICE_KEYS.has("turret") && SINGLE_DEVICE_KEYS.has("toxic-screen"));
  const out = agg([], [c(1, "turret", 0, -25), c(1, "turret", 1000, -4), c(2, "turret", 0, -9)]);
  assert.deepEqual(of(out, "pa").combos, { [`turret|ABILITY_1|Right|${SETUP_WINDOW}`]: 1, [`turret|ABILITY_1|Left|${SETUP_WINDOW}`]: 1 });
});

test("movement abilities are left out of the setup window", () => {
  assert.ok(MOVEMENT_KEYS.has("updraft") && MOVEMENT_KEYS.has("blast-pack"));
  const out = agg([], [c(1, "updraft", 0, -5), c(1, "poison-cloud", 0, -5)]);
  assert.deepEqual(Object.keys(of(out, "pa").combos), [`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`]);
});

test("a setup cast in a round without a verified side or winner is not counted", () => {
  const out = aggregateGame(game, [{ g: "g1", n: 1, sides: { A: "attacker", B: "defender" }, w: null }], [], [], [], { setupCasts: [] });
  assert.deepEqual(out, []);
  const out2 = aggregateGame(game, rounds, [], roster, callouts, { setupCasts: [c(9, "poison-cloud", 0, -5)] }); // round 9 does not exist
  assert.deepEqual(of(out2, "pa").combos, {});
});

test("detail keeps the caster positions of setup casts too", () => {
  const out = agg([], [c(1, "poison-cloud", 0, -20)], { detail: true });
  assert.deepEqual(of(out, "pa").detail[`poison-cloud|ABILITY_1|Left|${SETUP_WINDOW}`], { rounds: [1], casts: [[0, 0]] });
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
