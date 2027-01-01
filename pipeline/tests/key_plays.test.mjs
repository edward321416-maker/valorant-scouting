import assert from "node:assert/strict";
import { test } from "node:test";
import { attackWinProb, decided, describe, features, fitRoundModel, grade, mapWinProb, pickPlays, playType, replay, roundPlays, roundWeight } from "../key_plays.mjs";

const players = [..."ABCDE"].map((id) => [id, "t1", "attacker", 3900]).concat([..."VWXYZ"].map((id) => [id, "t2", "defender", 3900]));
const round = (log, winner = "t1") => ({ fe: 0, players, winner, attackWon: winner === "t1" ? 1 : 0, log: log.map(([k, s, a, v]) => ({ k, t: s * 1000, a, v })) });
// A small world in which the side with more players wins, so the model learns that kills matter.
const world = ["t1", "t2"].flatMap((w) => Array.from({ length: 20 }, (_, i) => round((w === "t1" ? [..."VWXYZ"] : [..."ABCDE"]).map((v, j) => ["kill", 5 + i + 8 * j, w === "t1" ? "A" : "V", v]).concat([["won", 60]]), w)));
const w = fitRoundModel(world, 3);

test("map win probability: symmetric, decided at the end, overtime by two", () => {
  assert.equal(mapWinProb(0, 0), 0.5);
  assert.equal(mapWinProb(13, 5), 1);
  assert.equal(mapWinProb(12, 13), 0.25);
  assert.equal(mapWinProb(12, 14), 0);
  assert.ok(Math.abs(mapWinProb(7, 4) + mapWinProb(4, 7) - 1) < 1e-12);
});
test("a round weighs more in a close game", () => {
  assert.equal(roundWeight(12, 12), 0.5);
  assert.ok(roundWeight(12, 11) > 0.4 && roundWeight(12, 3) < 0.01);
});
test("rules decide the round where they can", () => {
  const s = { att: 0, def: 2, planted: false, done: null };
  assert.equal(decided(s), 0);
  assert.equal(decided({ ...s, planted: true }), null); // the spike still ticks
  assert.equal(decided({ ...s, att: 1, def: 0 }), 1);
});
test("replay: a second death does not count, a revive does, nothing after the round was won", () => {
  const seen = [];
  replay(round([["kill", 10, "A", "V"], ["kill", 11, "A", "V"], ["revive", 12, "W", "V"], ["won", 20], ["kill", 21, "A", "W"]]), { onEvent: (e, _b, after) => seen.push(`${e.k}${after.att}v${after.def}`) });
  assert.deepEqual(seen, ["kill5v4", "revive5v5"]);
});
test("the model learns the player advantage; features stay in range", () => {
  const s = { att: 5, def: 3, attLoadout: 0, defLoadout: 0, planted: false, plantedAt: 0, done: null };
  assert.ok(attackWinProb(w, s, 25) > 0.7);
  assert.ok(features({ ...s, planted: true }, 999).concat(features(s, 999)).every(([j, v]) => j < w.length && Number.isFinite(v)));
});
test("plays: gains per player, clutch size when left alone, one type and one sentence", () => {
  const log = [["kill", 5, "V", "B"], ["kill", 6, "V", "C"], ["kill", 7, "V", "D"], ["kill", 8, "V", "E"], ["plant", 20, "A"], ...[..."VWXYZ"].map((v, i) => ["kill", 25 + i, "A", v]), ["won", 31]];
  const plays = roundPlays(w, round(log), 0.5);
  const a = plays.find((p) => p.player === "A");
  assert.equal(a.clutch, 5);
  assert.equal(playType(a), "클러치");
  assert.equal(describe(a), "1대5 클러치 (설치 → 5킬)");
  assert.equal(a.impact, a.value * 0.5);
  const v = plays.find((p) => p.player === "V");
  assert.equal(v.won, false);
  assert.equal(describe(v), "첫 킬 포함 4킬");
  assert.equal(playType(v), "멀티킬");
});
test("defuse: taps earn nothing, killing the defuser takes the defuse away, and too late is known", () => {
  const log = [["plant", 10, "A"], ["begin", 20, "V"], ["stop", 21, "V"], ["begin", 30, "V"], ["defuse", 37, "V"], ["won", 37]];
  const [v] = roundPlays(w, round(log, "t2"), 1).filter((p) => p.player === "V");
  const steps = [];
  replay(round(log, "t2"), { onEvent: (e, b, a, t) => steps.push([e.k, attackWinProb(w, b, t) - attackWinProb(w, a, t)]) });
  assert.deepEqual(steps.map((x) => x[0]), ["plant", "begin", "stop", "begin", "defuse"]);
  assert.ok(Math.abs(v.value - Math.max(0, steps[3][1] + steps[4][1])) < 1e-12);
  const seen = [];
  replay(round([["plant", 10, "A"], ["begin", 20, "V"], ["stop", 22, "V"], ["kill", 22, "A", "V"], ["won", 30]]), { onEvent: (e, b, a) => seen.push([e.k, b.defuser, a.defuser]) });
  assert.deepEqual(seen.at(-1), ["kill", "V", null]);
  const s = { att: 0, def: 1, attLoadout: 0, defLoadout: 0, planted: true, plantedAt: 0, defuser: "V", defuseFrom: 40, defuseDone: 0, done: null };
  assert.ok(features(s, 40).some(([j]) => j === 132) && !features({ ...s, defuseDone: 3.5 }, 40).some(([j]) => j === 132));
});
test("the short list splits what won the game from the rest and shares add up over all plays", () => {
  const p = (team, won, impact) => ({ team, won, impact });
  const { won_it, rest } = pickPlays([p("t1", true, 3), p("t1", false, 4), p("t2", true, 2), p("t1", true, 1)], "t1", { main: 1, rest: 1 });
  assert.deepEqual([won_it.map((x) => x.share), rest.map((x) => x.share)], [[30], [40]]);
});
test("grades", () => assert.deepEqual([0.9, 0.5, 0.1].map(grade), ["결정적", "큼", "보통"]));
