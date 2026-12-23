// Set-up utility rows and games per pattern for the scouting snapshots. Invented input only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_PATTERN_GAMES,
  TENDENCY_CAP,
  capTendencies,
  compGames,
  eligibleRounds,
  gamesOf,
  plantGames,
  setupUtilityRows,
  utilityGames,
} from "../snapshot_patterns.mjs";
import { keptSetupCasts } from "../reminders/setup_rules.mjs";

// "Left" callout at x < 500, "Right" at x >= 500; grid cell = x / 100 (0..9), -1 off the grid.
const place = (x) => (x < 500 ? "Left" : "Right");
const cell = (x) => (x >= 0 && x < 1000 ? Math.floor(x / 100) : -1);
const abilityName = (agent, slot, key) => `${agent}:${key}`;
const who = new Map([
  ["g1|pa", { agent: "viper", team: "A", name: "Ann" }],
  ["g2|pa", { agent: "viper", team: "A", name: "Ann" }],
  ["g1|pb", { agent: "omen", team: "B", name: "Bob" }],
]);
const sideOf = new Map();
for (const g of ["g1", "g2"]) for (let n = 1; n <= 12; n++) sideOf.set(`${g}:${n}`, "defense");
// [game, round, player, ability, slot, x, y, rel]
const c = (g, n, key, x, rel, p = "pa") => [g, n, p, key, "ABILITY_2", x, 0, rel];
const rows = (casts, ofRounds = new Map([["pa|viper|defense", 24]])) =>
  setupUtilityRows({ casts, team: "A", who, sideOf, ofRounds, place, cell, abilityName, gridSize: 10 });

test("a single device counts only where it stood last before the barrier dropped, per round", () => {
  const casts = [c("g1", 1, "toxic-screen", 100, -30), c("g1", 1, "toxic-screen", 700, -5), c("g1", 1, "toxic-screen", 200, -12)];
  assert.deepEqual(keptSetupCasts(casts), [casts[1]]);
  // same player and round number in another game is another device
  assert.equal(keptSetupCasts([...casts, c("g2", 1, "toxic-screen", 100, -9)]).length, 2);
});

test("abilities outside the set-up table are dropped; 2-entries keep every cast, 1-entries the last", () => {
  const casts = [c("g1", 1, "updraft", 0, -3), c("g1", 1, "stars", 0, -3), c("g1", 1, "headhunter", 0, -3), c("g1", 1, "trapwire", 100, -20), c("g1", 1, "razorvine", 600, -10), c("g1", 1, "razorvine", 100, -8)];
  assert.deepEqual(keptSetupCasts(casts), casts.slice(3));
  const shear = [c("g1", 1, "shear", 100, -20), c("g1", 1, "shear", 600, -10), c("g1", 1, "toxic-screen", 0, -9)];
  assert.deepEqual(keptSetupCasts(shear), [shear[1], shear[2]]);
});

test("a row needs at least 5 kept casts; a device repeated in one round counts once", () => {
  const four = [1, 2, 3, 4].map((n) => c("g1", n, "toxic-screen", 100, -5));
  assert.deepEqual(rows(four), []);
  assert.deepEqual(rows([...four, c("g1", 4, "toxic-screen", 100, -2)]), [], "a second device cast in round 4 is not a fifth cast");
  const out = rows([...four, c("g1", 5, "toxic-screen", 150, -5)]);
  assert.equal(out.length, 1);
  assert.deepEqual(
    { ...out[0], grid: undefined },
    { player_id: "pa", player_name: "Ann", agent: "viper", ability: "viper:toxic-screen", slot: "ABILITY_2", side: "defense", n_casts: 5, n_rounds: 5, of_rounds: 24, top_area: "Left", areas: [["Left", 5]], grid: undefined },
  );
  assert.deepEqual(out[0].grid, { size: 10, cells: [[1, 5]] });
});

test("a place counts once per round in areas; most rounds first, at most five", () => {
  const casts = [
    c("g1", 1, "trapwire", 100, -20), c("g1", 1, "trapwire", 200, -15), c("g1", 1, "trapwire", 300, -10), // Left three times in round 1
    c("g1", 2, "trapwire", 600, -10), c("g1", 3, "trapwire", 700, -10), c("g2", 1, "trapwire", 100, -10),
  ];
  const [r] = rows(casts);
  assert.equal(r.n_casts, 6);
  assert.equal(r.n_rounds, 4);
  assert.deepEqual(r.areas, [["Left", 2], ["Right", 2]]);
  assert.equal(r.top_area, "Left");
});

test("other teams, rounds without a side and off-grid casts", () => {
  const casts = [1, 2, 3, 4, 5].map((n) => c("g1", n, "dark-cover", 100, -5, "pb"));
  assert.deepEqual(rows(casts), [], "team B is not team A");
  const mine = [1, 2, 3, 4, 5, 13].map((n) => c("g1", n, "poison-cloud", n === 5 ? 5000 : 100, -5));
  const [r] = rows(mine);
  assert.equal(r.n_casts, 5, "round 13 has no side");
  assert.deepEqual(r.grid.cells, [[1, 4]], "the cast off the grid still has a place, not a cell");
});

test("rounds whose start event is missing are left out of of_rounds and counted", () => {
  const rs = { g1: [{ n: 1, fs: 10 }, { n: 2, fs: null }, { n: 3, fs: 30 }, { n: 13, fs: null }] };
  const players = { g1: [{ player_id: "pa", character_name: "Viper" }, { player_id: "pc", character_name: "Sova" }] };
  const e = eligibleRounds([{ game_id: "g1" }], (g) => rs[g], (g) => players[g], sideOf);
  assert.equal(e.rounds.get("pa|viper|defense"), 3, "all rounds with a side, as before");
  assert.equal(e.ofRounds.get("pa|viper|defense"), 2);
  assert.equal(e.missingStart, 1, "round 13 has no side; round 2 counts once, not once per player");
  assert.deepEqual([...e.games.get("pc|sova|defense")], ["g1"]);
});

test("games counts: utility, site, pistol and comp", () => {
  assert.deepEqual([...gamesOf(["g1:3", "g1:4", "g2:1"])], ["g1", "g2"]);
  assert.deepEqual(utilityGames(new Set(["g1:3", "g1:4", "g2:1"]), new Set(["g1", "g2", "g3"])), { n_games: 2, of_games: 3 });
  assert.deepEqual(utilityGames(new Set(["g1:1"]), undefined), { n_games: 1, of_games: 0 });
  const plants = [{ game: "g1", site: "a" }, { game: "g1", site: "a" }, { game: "g2", site: "b" }, { game: "g3", site: "a" }];
  assert.deepEqual(plantGames(plants, "a"), { n_games: 2, of_games: 3 }, "site");
  assert.deepEqual(plantGames(plants.slice(0, 3), "a"), { n_games: 1, of_games: 2 }, "pistol plants are a subset");
  const lineups = [{ game: "g1", key: "x" }, { game: "g2", key: "y" }, { game: "g3", key: "x" }];
  assert.deepEqual(compGames(lineups, "x", 4), { n_games: 2, of_games: 4 }, "comp: of all games on the map");
});

test("the first 12 patterns stay; cut patterns seen in 3 or more games are appended with the next ids", () => {
  const t = (i, n_games) => ({ kind: "utility", text: `p${i}`, n: 10 - i / 100, of: 10, n_games, of_games: 5 });
  const sorted = Array.from({ length: 16 }, (_, i) => t(i, i === 13 ? 2 : i === 2 ? 1 : 3));
  const out = capTendencies(sorted, "lotus");
  assert.equal(TENDENCY_CAP, 12);
  assert.equal(MIN_PATTERN_GAMES, 3);
  assert.deepEqual(out.slice(0, 12).map((x) => [x.id, x.text]), sorted.slice(0, 12).map((x, i) => [`lotus-${i + 1}`, x.text]), "one-game pattern p2 stays in the first 12");
  assert.deepEqual(out.slice(12).map((x) => [x.id, x.text]), [["lotus-13", "p12"], ["lotus-14", "p14"], ["lotus-15", "p15"]]);
  assert.deepEqual(capTendencies(sorted.slice(0, 5), "x").length, 5);
});
