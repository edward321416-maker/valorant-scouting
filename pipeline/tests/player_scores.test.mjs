import assert from "node:assert/strict";
import { test } from "node:test";
import { addTrackerScore, combatScore, isKast, percentiles, roundFacts, vlrEstimate } from "../player_scores.mjs";

const PLAYERS = ["a1", "a2", "a3", "a4", "a5"].map((id) => ({ id, team: "A" })).concat(["b1", "b2", "b3", "b4", "b5"].map((id) => ({ id, team: "B" })));
const kill = (t, a, v, assists = []) => ({ k: "kill", t, a, v, assists });
const dmg = (a, v, d, src = "vandal", part = "body") => ({ k: "damage", t: 0, a, v, dmg: d, src, part });

test("an ace scores 150+130+110+90+70, four multikill bonuses and the damage", () => {
  const log = ["b1", "b2", "b3", "b4", "b5"].flatMap((v, i) => [dmg("a1", v, 100), kill(i * 10000, "a1", v)]);
  const r = roundFacts(PLAYERS, log, "A").get("a1");
  assert.equal(r.kill_points, 550);
  assert.equal(r.multikill_points, 200);
  assert.equal(combatScore(r), 1250);
  assert.equal(r.fk, 1);
});

test("only an assist without damage gives 25 points", () => {
  const f = roundFacts(PLAYERS, [dmg("a2", "b1", 30), kill(1, "a1", "b1", ["a2", "a3"])], "A");
  assert.equal(combatScore(f.get("a2")), 30);
  assert.equal(combatScore(f.get("a3")), 25);
});

test("a death is traded when the killer dies within 5 s, not later", () => {
  const facts = (gap) => roundFacts(PLAYERS, [kill(0, "b1", "a1"), kill(gap, "a2", "b1")], "B");
  assert.equal(facts(5000).get("a1").traded, 1);
  assert.equal(facts(5000).get("a2").trade_kills, 1);
  assert.equal(facts(5001).get("a1").traded, 0);
  assert.equal(isKast(facts(5001).get("a1")), 0);
});

test("a clutch keeps the size it started with and is won with the round", () => {
  const log = [kill(1, "b1", "a2"), kill(2, "b1", "a3"), kill(3, "b1", "a4"), kill(4, "a1", "b2"), kill(5, "b1", "a5"), kill(6, "a1", "b1")];
  const r = roundFacts(PLAYERS, log, "A").get("a1");
  assert.deepEqual([r.clutch_vs, r.clutch_won], [4, 1]);
  assert.equal(roundFacts(PLAYERS, log, "B").get("a1").clutch_won, 0);
});

test("a revived player counts as alive again; team kills and team damage give nothing", () => {
  const f = roundFacts(PLAYERS, [kill(1, "b1", "a1"), { k: "revive", t: 2, a: "a2", v: "a1" }, dmg("a3", "a4", 50), { k: "teamkill", t: 3, a: "a3", v: "a4" }], "A");
  assert.equal(f.get("a1").survived, 1);
  assert.equal(f.get("a3").kills, 0);
  assert.equal(f.get("a3").dmg, 0);
  assert.equal(f.get("a4").deaths, 1);
});

test("percentiles count ties half and the score stays in 0-1000", () => {
  assert.deepEqual(percentiles([1, 2, 2, 3]), [0.125, 0.5, 0.5, 0.875]);
  const rows = Array.from({ length: 101 }, (_, i) => ({ round_win_pct: i, kast: i, acs: i, dd_per_round: i }));
  addTrackerScore(rows);
  assert.equal(rows[50].trs_est, 500);
  assert.ok(rows[0].trs_est >= 0 && rows[100].trs_est <= 1000);
  assert.equal(rows[100].trs_est_acs, 248.8);
});

test("the VLR approximation gives about 1 for an average player", () => {
  const r = vlrEstimate({ kpr: 0.7, dpr: 0.7, apr: 0.27, adr: 135, kast: 0.72 });
  assert.ok(r > 0.9 && r < 1.05, String(r));
});
