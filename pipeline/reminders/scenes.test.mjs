// Run: node --test pipeline/reminders/scenes.test.mjs   (invented events only)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScenes, evidenceCast, habitKey } from "./scenes.mjs";

const S = 1000;
const callouts = { lotus: [{ name: "A Lobby", x: 0, y: 0 }, { name: "A Main", x: 1000, y: 0 }] };
const habit = (over = {}) => ({
  player: { id: "p1", name: "x" }, map: "lotus", side: "attack", ability: { key: "snake-bite", slot: "ABILITY_1", name: "Snake Bite" }, area: "A Lobby",
  window: { index: 0 }, evidence: [{ series_id: "s1", game_id: "g1", game_number: 1, rounds: [1, 2] }, { series_id: "s1", game_id: "g2", game_number: 2, rounds: [1] }],
  ...over,
});
// Map 1: round 1 barrier at 1000 s, round 2 at 1100 s. Map 2: round 1 at 4000 s.
const series = {
  s1: {
    games: [{ game_id: "g2", game_number: 2, map: "Lotus" }, { game_id: "g1", game_number: 1, map: "Lotus" }],
    rounds: [{ g: "g1", n: 1, fe: 1000 * S }, { g: "g1", n: 2, fe: 1100 * S }, { g: "g1", n: 3, fe: 1200 * S }, { g: "g2", n: 1, fe: 4000 * S }],
    casts: [
      ["g1", 1, "p1", "snake-bite", "ABILITY_1", 900, 0, 3], // first cast, but at A Main: not the habit's area
      ["g1", 1, "p1", " Snake-Bite ", "ABILITY_1", 10, 0, 7.5], // the one that counted
      ["g1", 1, "p1", "snake-bite", "ABILITY_1", 10, 0, 12],
      ["g1", 2, "p1", "snake-bite", "ABILITY_1", 10, 0, 25], // outside 0-20 s
      ["g1", 2, "p1", "snake-bite", "ABILITY_1", 10, 0, 19.9],
      ["g1", 2, "p2", "snake-bite", "ABILITY_1", 10, 0, 1], // another player
      ["g2", 1, "p1", "snake-bite", "ABILITY_1", 10, 0, 4],
    ],
  },
};

test("the scene is the cast that counted as evidence: right area and window, not simply the first cast of that ability", () => {
  assert.equal(evidenceCast(habit(), "g1", 1, series.s1.casts, callouts.lotus)[7], 7.5);
  assert.equal(evidenceCast(habit(), "g1", 2, series.s1.casts, callouts.lotus)[7], 19.9);
  assert.equal(evidenceCast(habit({ ability: { key: "snake-bite", slot: "GRENADE" } }), "g1", 1, series.s1.casts, callouts.lotus), null);
  assert.equal(evidenceCast(habit({ window: { index: 1 } }), "g1", 2, series.s1.casts, callouts.lotus)[7], 25);
});

test("t counts from round 1 of the first map; maps list their rounds and their round 1", () => {
  const { scenes, stats } = buildScenes({ candidates: [habit()], series, callouts, targetSeriesId: "T" });
  assert.deepEqual(scenes.habits[habitKey(habit())], [
    { series: "s1", game: 1, round: 1, t: 7.5 },
    { series: "s1", game: 1, round: 2, t: 119.9 },
    { series: "s1", game: 2, round: 1, t: 3004 },
  ]);
  assert.deepEqual(scenes.series.s1.maps, [
    { game: 1, map: "lotus", rounds: 3, t: 0 },
    { game: 2, map: "lotus", rounds: 1, t: 3000 },
  ]);
  assert.equal(scenes.kind, "match_scenes");
  assert.deepEqual(stats, { rounds: 3, scenes: 3, noSeries: 0, noRound: 0, noCast: 0 });
});

test("a habit before the round gets the barrier drop of that round", () => {
  const h = habit({ window: { index: 4 }, evidence: [{ series_id: "s1", game_id: "g1", game_number: 1, rounds: [3] }] });
  assert.deepEqual(buildScenes({ candidates: [h], series, callouts, targetSeriesId: "T" }).scenes.habits[habitKey(h)], [{ series: "s1", game: 1, round: 3, t: 200 }]);
});

test("nothing is guessed: a missing series, round or cast leaves the round out and is counted", () => {
  const h = habit({ evidence: [{ series_id: "nope", game_id: "x", game_number: 1, rounds: [1] }, { series_id: "s1", game_id: "g1", game_number: 1, rounds: [9, 3] }] });
  const { scenes, stats } = buildScenes({ candidates: [h], series, callouts, targetSeriesId: "T" });
  assert.deepEqual(scenes.habits[habitKey(h)], []);
  assert.deepEqual(stats, { rounds: 3, scenes: 0, noSeries: 1, noRound: 1, noCast: 1 });
  assert.deepEqual(Object.keys(scenes.series), ["s1"]);
});

test("the file holds no absolute time, position or other player", () => {
  const json = JSON.stringify(buildScenes({ candidates: [habit()], series, callouts, targetSeriesId: "T" }).scenes);
  assert.ok(!/p2|"x"|fe|occurred|\d{4}-\d\d-\d\dT/.test(json));
});
