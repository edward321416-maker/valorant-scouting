import assert from "node:assert/strict";
import { test } from "node:test";
import { auc, fitWeights, forwardGaps, split, winRateTable } from "../optimize_score.mjs";

test("auc: perfect, reversed and tied scores", () => {
  assert.equal(auc([1, 2, 3, 4], [0, 0, 1, 1]), 1);
  assert.equal(auc([4, 3, 2, 1], [0, 0, 1, 1]), 0);
  assert.equal(auc([1, 1, 1, 1], [0, 1, 0, 1]), 0.5);
});
test("the fit moves the weight to the input that decides the result and never below zero", () => {
  let s = 5;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const X = Array.from({ length: 4000 }, () => [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
  const y = X.map((x) => (rnd() < 1 / (1 + Math.exp(-(5 * x[0] - 2 * x[2]))) ? 1 : 0));
  const id = X.map((_, i) => i);
  const { theta } = fitWeights(X, y, id.filter((i) => i % 2), id.filter((i) => i % 2 === 0));
  assert.ok(theta[0] > 4 && theta[0] < 6, String(theta));
  assert.ok(theta[1] < 0.5);
  assert.equal(theta[2], 0);
});
test("a series is in one part only, the same one every time", () => {
  const ids = Array.from({ length: 100 }, (_, i) => `s${i}`);
  const a = split([...ids, ...ids], 1);
  assert.deepEqual([...a].sort(), [...split(ids, 1)].sort());
  assert.deepEqual(["train", "val", "test"].map((p) => [...a.values()].filter((x) => x === p).length), [60, 20, 20]);
});
test("win rate table", () => {
  assert.deepEqual(winRateTable([710, 750, 1000], [1, 0, 1]), [{ from: 700, to: 800, n: 2, mean_score: 730, win_rate: 50 }, { from: 900, to: 1000, n: 1, mean_score: 1000, win_rate: 100 }]);
});
test("the next-game check uses only earlier dates", () => {
  const rows = ["01", "02", "03"].flatMap((d) => ["A", "B"].map((t) => ({ series_id: d, game_id: d, team_id: t, player_id: t, date: `2025-01-${d}`, won_game: t === "A" ? "1" : "0" })));
  assert.deepEqual(forwardGaps(rows, [1, 0, 3, 0, 99, 0], 2), [{ series: "03", gap: 2, won: 1 }]);
});
