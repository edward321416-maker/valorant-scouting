// Run: node --test pipeline/reminders/outcome.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOutcome } from "./outcome.mjs";

const cand = (over = {}) => ({ player: { id: "p1", name: "x" }, agent: "omen", map: "haven", side: "defense", ability: { key: "smoke", slot: "ABILITY_2", name: "S" }, area: "A Main", window: { index: 0 }, rate: 0.5, games: 3, ...over });
const file = { team_id: "T", as_of: { target_series_id: "tgt" }, candidates: [cand(), cand({ map: "bind" }), cand({ player: { id: "p2", name: "y" } })], near_misses: [cand({ agent: "viper" })] };
const K = "smoke|ABILITY_2|A Main|0";
const games = [{ map: "haven", players: [{ player_id: "p1", agent: "omen", side: "defense", elig: 10, combos: { [K]: 4 } }, { player_id: "p2", agent: "omen", side: "defense", elig: 5, combos: {} }] }];

test("appeared, map not played, no chance, and near misses are judged separately", () => {
  const o = buildOutcome(file, games);
  assert.equal(o.OUTCOME, true);
  assert.deepEqual(o.rows.map((r) => r.result), ["appeared", "map not played", "no chance (5 eligible rounds)", "no chance (other agent or side)"]);
  assert.equal(o.rows[0].new_rate, 0.4);
  assert.equal(o.rows[0].in_25pct, true);
  assert.equal(o.rows[3].list, "near_misses");
});

test("a setup with 8+ eligible rounds and no cast is 'did not appear'", () => {
  const g = [{ map: "haven", players: [{ player_id: "p1", agent: "omen", side: "defense", elig: 9, combos: {} }] }];
  assert.equal(buildOutcome({ ...file, candidates: [cand()], near_misses: [] }, g).rows[0].result, "did not appear");
});
