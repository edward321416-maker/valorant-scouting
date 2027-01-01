import assert from "node:assert/strict";
import { test } from "node:test";
import { fitRoles, pickSimplest } from "../optimize_score.mjs";
import { groupBias, groupPercentiles, roleOf, rolePercentiles } from "../role_scores.mjs";

test("roles: known agents, and an error instead of a guess for an unknown one", () => {
  assert.equal(roleOf("kay/o"), "Initiator");
  assert.equal(roleOf("Miks"), "Controller");
  assert.throws(() => roleOf("nobody"), /Unknown agent/);
});
test("percentiles are ranked inside the group only", () => {
  assert.deepEqual(groupPercentiles([1, 100, 2, 200], ["a", "b", "a", "b"]), [0.25, 0.25, 0.75, 0.75]);
});
test("agent ranking counts n / (n + k)", () => {
  const v = [1, 2, 3, 4];
  const roles = ["r", "r", "r", "r"];
  const agents = ["x", "x", "y", "y"];
  assert.deepEqual(rolePercentiles(v, roles, agents), [0.125, 0.375, 0.625, 0.875]);
  assert.deepEqual(rolePercentiles(v, roles, agents, 0), [0.25, 0.75, 0.25, 0.75]);
  assert.deepEqual(rolePercentiles(v, roles, agents, 2), [0.1875, 0.5625, 0.4375, 0.8125]);
});
test("bias is mean score minus win rate", () => {
  assert.deepEqual(groupBias([600, 500, 400], [1, 0, 1], ["a", "a", "b"], 2), { a: { n: 2, mean_score: 550, win_rate: 50, bias: 50 } });
});
test("the weaker adjustment wins a tie", () => {
  assert.equal(pickSimplest([{ id: 1, loss: 0.50005 }, { id: 2, loss: 0.5 }]).id, 1);
  assert.equal(pickSimplest([{ id: 1, loss: 0.51 }, { id: 2, loss: 0.5 }]).id, 2);
});
test("roles get their own weights when the pull is weak and the shared ones when it is infinite", () => {
  let s = 5;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const X = Array.from({ length: 6000 }, () => [rnd() - 0.5, rnd() - 0.5]);
  const roles = X.map((_, i) => (i % 4 < 2 ? "Duelist" : "Sentinel"));
  const y = X.map((x, i) => (rnd() < 1 / (1 + Math.exp(-5 * x[roles[i] === "Duelist" ? 0 : 1])) ? 1 : 0));
  const id = X.map((_, i) => i);
  const [train, val] = [id.filter((i) => i % 2), id.filter((i) => i % 2 === 0)];
  const free = fitRoles(X, y, roles, train, val, 0.001).fits;
  assert.ok(free.Duelist.theta[0] > 3 * free.Duelist.theta[1], String(free.Duelist.theta));
  assert.ok(free.Sentinel.theta[1] > 3 * free.Sentinel.theta[0], String(free.Sentinel.theta));
  const { shared, fits } = fitRoles(X, y, roles, train, val, Infinity);
  assert.equal(fits.Duelist, shared);
});
