import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_GAMES, gamesLabel, isThin, setupSpots, splitByGames, strongestReads, utilityVersion } from "../src/patterns.ts";
import type { SetupUtilityEntry, Tendency } from "../src/types.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { MIN_PATTERN_GAMES } from "../../pipeline/snapshot_patterns.mjs";

const t = (id: string, n: number, of: number, n_games?: number, of_games?: number): Tendency => ({ id, kind: "utility", side: "attack", text: id, n, of, n_games, of_games });

test("the games floor agrees with the pipeline", () => {
  assert.equal(MIN_GAMES, MIN_PATTERN_GAMES);
});

test("games label, and old snapshots without games", () => {
  assert.equal(gamesLabel(t("a", 4, 8, 4, 5)), "in 4 of 5 games");
  assert.equal(gamesLabel(t("a", 4, 8, 1, 1)), "in 1 of 1 game");
  assert.equal(gamesLabel(t("a", 4, 8)), null);
  assert.equal(isThin(t("a", 4, 8)), false);
});

test("patterns with 3 or more games come first, each group in its order", () => {
  const items = [t("a", 9, 10, 1, 1), t("b", 8, 10, 3, 4), t("c", 7, 10, 2, 3), t("d", 6, 10, 5, 5)];
  const { solid, thin } = splitByGames(items);
  assert.deepEqual(solid.map((x) => x.id), ["b", "d"]);
  assert.deepEqual(thin.map((x) => x.id), ["a", "c"]);
});

test("strongest reads: six, solid first, filled up with thin ones; at least 8 eligible", () => {
  const items = [t("s1", 5, 10, 3, 3), t("s2", 9, 10, 4, 4), t("x", 9, 9, 1, 1), t("small", 7, 7, 4, 4), t("x2", 8, 10, 2, 2)];
  assert.deepEqual(strongestReads(items).map((x) => x.id), ["s2", "s1", "x", "x2"]);
  const many = Array.from({ length: 8 }, (_, i) => t(`s${i}`, 8 - i / 10, 10, 3, 3));
  assert.deepEqual(strongestReads([t("thin", 10, 10, 1, 1), ...many]).map((x) => x.id), ["s0", "s1", "s2", "s3", "s4", "s5"]);
});

test("set-up spots: one line per place, most rounds first, at most 8", () => {
  const e = (player: string, ability: string, areas: [string, number][], of_rounds: number): SetupUtilityEntry => ({
    player_id: player, player_name: player, agent: "viper", ability, slot: "ABILITY_2", side: "defense", n_casts: 10, n_rounds: 10, of_rounds, top_area: areas[0][0], areas, grid: { size: 24, cells: [] },
  });
  const spots = setupSpots([e("p1", "Toxic Screen", [["B Main", 18], ["B Site", 2]], 24), e("p2", "Shear", [["C Site", 20]], 30)]);
  assert.deepEqual(spots.map((s) => [s.area, s.n, s.of]), [["C Site", 20, 30], ["B Main", 18, 24], ["B Site", 2, 24]]);
  const lots = Array.from({ length: 5 }, (_, i) => e(`p${i}`, "Trapwire", [["A", 9], ["B", 8]], 20));
  assert.equal(setupSpots(lots).length, 8);
});

test("utility version from the URL", () => {
  assert.equal(utilityVersion(""), "switch");
  assert.equal(utilityVersion("?utility=together"), "together");
  assert.equal(utilityVersion("?utility=nonsense"), "switch");
});
