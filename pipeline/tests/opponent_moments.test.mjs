import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOf, example, habits, leagueRates, momentsOf } from "../opponent_moments.mjs";
import { buildGraph } from "../position_value.mjs";

const graph = buildGraph(Array.from({ length: 5 }, () => Array.from({ length: 41 }, (_, i) => [i * 10, i * 50 + 25, 25]).flat()));
const callouts = [{ name: "A Site", x: 0, y: 0 }, { name: "B Site", x: 20000, y: 0 }];
const player = (id, side, x) => ({ row: [id, side === "attacker" ? "T" : "U", side, 3000], track: [0, x, 25] });
const round = (list, log) => ({ fe: 0, players: list.map((p) => p.row), tracks: new Map(list.map((p) => [p.row[0], p.track])), log });

test("the nearest callout names the area", () => {
  assert.equal(areaOf(callouts, [100, 0]), "A Site");
  assert.equal(areaOf(callouts, [1900, 0]), "B Site");
  assert.equal(areaOf(undefined, [0, 0]), null);
});

test("alone means every living mate is far; the last player alive does not count", () => {
  const list = [player("a", "attacker", 25), player("b", "attacker", 1925), player("x", "defender", 125), player("y", "defender", 175)];
  const w = new Float64Array(135);
  const m = momentsOf(round(list, [{ k: "kill", t: 5000, a: "x", v: "a" }, { k: "kill", t: 6000, a: "x", v: "b" }]), graph, callouts, w);
  assert.deepEqual(m.map((e) => [e.kind, e.player, e.area]), [["kill", "x", "A Site"], ["alone", "a", "A Site"], ["kill", "x", "A Site"]]);
  const close = momentsOf(round(list, [{ k: "kill", t: 5000, a: "a", v: "x" }]), graph, callouts, w);
  assert.deepEqual(close.map((e) => e.kind), ["kill"]);
});

const half = (team, series, hits, id = `${team}1`) => ({ team, map: "m", side: "attacker", series, played: new Map([[id, 10]]), moments: Array.from({ length: hits }, (_, i) => ({ kind: "kill", player: id, area: "A Site", round: `${team}${series}${i}`, jump: 0.1 * (i + 1) })) });

test("the comparison leaves the team itself out", () => {
  const rate = leagueRates([half("T", 1, 5), half("U", 2, 1), half("U", 3, 0)]);
  assert.deepEqual(rate("m", "attacker", "kill", "A Site", "T"), { match: 0.5, round: 0.05 });
  assert.deepEqual(rate("m", "attacker", "kill", "A Site", "none"), { match: 2 / 3, round: 6 / 30 });
});

test("a moment is listed only when it came back in enough matches and is unusual", () => {
  const rare = () => ({ match: 0.1, round: 0.05 });
  assert.equal(habits([half("T", 1, 6)], rare).length, 0); // one match only
  const [h] = habits([half("T", 1, 2), half("T", 2, 2), half("T", 3, 1)], rare);
  assert.deepEqual([h.rounds, h.series, h.matches, h.played], [5, 3, 3, 30]);
  assert.ok(Math.abs(h.ratio - 5 / 30 / 0.05) < 1e-9);
  assert.equal(example(h).jump, 0.2);
  assert.equal(habits([half("T", 1, 2), half("T", 2, 2), half("T", 3, 1)], () => ({ match: 0.5, round: 0.1 })).length, 0); // everybody does it
  assert.equal(habits([half("T", 1, 2), half("T", 2, 2), half("T", 3, 1)], rare, { roster: new Set(["someone else"]) }).length, 0);
});
