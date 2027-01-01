import assert from "node:assert/strict";
import { test } from "node:test";
import { TrackReader } from "../position_tracks.mjs";
import { POSITION_WEIGHTS, WEIGHTS, buildGraph, buildStates, control, dot, fightRows, findSites, fitPosition, formation, gapRow, groupMeans, lbfgs, objective, playerRows, positionAt, reader, walk, weightName } from "../position_value.mjs";
import { calibrate, correlation, partsOf } from "../build_position_scores.mjs";

const line = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// A straight corridor along x, walked in both directions.
const corridor = Array.from({ length: 5 }, () => Array.from({ length: 41 }, (_, i) => [i * 10, i * 50 + 25, 25]).flat());
const graph = buildGraph(corridor);

test("a track keeps the last known position and never looks ahead", () => {
  const t = [0, 1, 1, 20, 5, 5];
  assert.deepEqual(positionAt(t, 19), [1, 1]);
  assert.deepEqual(positionAt(t, 20), [5, 5]);
  assert.equal(positionAt(t, -1), null);
});

test("the track reader ignores earlier maps, repeated positions and everything after the round", () => {
  const r = new TrackReader();
  const state = (x, g = "g2") => ({ games: [{ id: "g1", teams: [{ players: [{ id: "a", position: { x: 9e3, y: 9e3 } }] }] }, { id: g, teams: [{ players: [{ id: "a", position: { x, y: 0 } }] }] }] });
  const at = (s, ...events) => r.add({ occurredAt: new Date(s * 1000).toISOString(), events });
  at(0, { type: "grid-started-feed" }, { type: "game-started-round", actor: { id: "g2" }, target: { id: "round-1", state: { sequenceNumber: 1 } } });
  at(1, { type: "player-used-ability", seriesState: state(50) }); // buy phase
  at(2, { type: "round-ended-freezetime", seriesState: state(100) });
  at(3, { type: "player-used-ability", seriesState: state(100) });
  at(4, { type: "team-won-round", seriesState: state(300) });
  at(5, { type: "player-used-ability", seriesState: state(900) });
  assert.deepEqual([...r.rounds.values()][0].tracks, [[0, 10, 0, 20, 30, 0]]);
});

test("sites are the big clusters of plants", () => {
  const plants = [...Array(30).fill([0, 0]), ...Array(20).fill([1000, 0]), [5000, 5000]];
  assert.deepEqual(findSites(plants), [[0, 0], [1000, 0]]);
});

test("walking distance goes around a wall", () => {
  // A U shape: up, across, down. The two ends are 10 m apart in a straight line.
  const u = [[25, 25], [25, 75], [25, 125], [25, 175], [75, 175], [125, 175], [125, 125], [125, 75], [125, 25]];
  const g = buildGraph(Array.from({ length: 4 }, () => u.flatMap(([x, y], i) => [i * 10, x, y])));
  assert.equal(line([25, 25], [125, 25]), 100);
  assert.equal(walk(g, [25, 25], [125, 25]), 400);
});

test("teleports do not become a path", () => {
  const g = buildGraph(Array.from({ length: 9 }, () => [0, 25, 25, 10, 25, 75, 11, 925, 925, 21, 925, 975]));
  assert.equal(walk(g, [25, 25], [925, 925]), 1.5 * line([25, 25], [925, 925]));
});

test("control splits the map between the living players", () => {
  const c = control(graph, [[25, 25], null, [2025, 25]]);
  assert.equal(c[1], 0);
  assert.ok(Math.abs(c[0] - 0.5) < 0.06 && Math.abs(c[0] + c[2] - 1) < 1e-9);
});

test("formation: alone or crossfire, and who is closer to the target", () => {
  const [mate, enemy, , , cross, flank, lead] = formation([0, 0], [[200, 200]], [[200, 0]], [0, 0], line, 0.1);
  assert.deepEqual([mate, enemy, cross, flank, lead], [4 - 0, 2, 3, 0, 6]);
  assert.equal(formation([0, 0], [], [[200, 0]], [0, 0], line, 0.1)[0], 7);
  assert.equal(formation([0, 0], [], [[200, 0], [-200, 0]], [0, 0], line, 0.1)[5], 2);
});

// Rounds in the corridor: the attackers win when they hold the spot at x = 1000 (site) before the defenders.
function makeRounds(n) {
  let s = 5;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: n }, (_, k) => {
    const good = rnd() < 0.5;
    const attackWon = rnd() < (good ? 0.8 : 0.2) ? 1 : 0;
    const players = Array.from({ length: 10 }, (_, i) => [`p${i}`, i < 5 ? "A" : "B", i < 5 ? "attacker" : "defender", 3000]);
    const x = (i) => (i < 5 ? (good ? 900 : 100) : good ? 1900 : 1200) + 10 * i;
    return { fe: 0, game: k, players, map: "m", attackWon, winner: attackWon ? "A" : "B", tracks: new Map(players.map(([id], i) => [id, [0, x(i), 25]])), log: [{ k: "kill", t: 9000, a: "p0", v: "p9" }, { k: "won", t: 12000 }] };
  });
}
const rounds = makeRounds(400);
const S = buildStates(rounds, { m: [[1000, 25]] }, { m: graph });
const all = Array.from({ length: S.n }, (_, n) => n);
const mu = groupMeans(S, all);
const zero = { w: new Float64Array(WEIGHTS), base: new Float64Array(135), mu };

test("the average value of every situation group is 0, so a numbers advantage cannot leak in", () => {
  const w = Float64Array.from({ length: WEIGHTS }, (_, j) => Math.sin(j));
  const rd = reader(S, { ...zero, w });
  const sums = new Map();
  for (const n of all) for (let i = 0; i < 10; i++) {
    const g = S.group[n * 10 + i];
    if (g >= 0) sums.set(g, (sums.get(g) ?? 0) + rd.value(n, i));
  }
  for (const v of sums.values()) assert.ok(Math.abs(v) < 1e-6);
});

test("dead players hold no position", () => {
  const late = all.filter((n) => S.time[n] >= 9);
  assert.ok(late.length > 0);
  assert.ok(late.every((n) => S.group.slice(n * 10, n * 10 + 10).filter((g) => g < 0).length === 1));
});

test("the fit finds a planted position effect, and only position weights move when only rounds are fitted", () => {
  const m = fitPosition(S, { states: all, mu, start: zero, round: 1, ridge: 1e-4, maxSteps: 30 });
  const rd = reader(S, m);
  const p = (good) => { const l = all.filter((n) => (rounds[S.roundOf[n]].tracks.get("p0")[1] === 900) === good); return l.reduce((s, n) => s + rd.prob(n), 0) / l.length; };
  assert.ok(p(true) > 0.7 && p(false) < 0.3, `${p(true)} ${p(false)}`);
  assert.ok(m.w.slice(POSITION_WEIGHTS).every((x) => x === 0));
});

test("fights are filed by where people stood; the name of the killer is never read", () => {
  const situation = new Float64Array(135);
  situation[34] = 1; // 5 against 4 is good for the attackers
  const rows = fightRows(rounds, { m: graph }, situation, (i) => rounds[i].game);
  const swapped = rounds.map((r) => ({ ...r, log: r.log.map((e) => (e.k === "kill" ? { ...e, a: "p3" } : e)) }));
  const again = fightRows(swapped, { m: graph }, situation, (i) => rounds[i].game);
  assert.deepEqual([...again.get("0|p0").x], [...rows.get("0|p0").x]);
  const used = (id) => [...rows.get(`0|${id}`).x].flatMap((v, j) => (v ? [weightName(j).family] : []));
  assert.deepEqual([used("p9"), used("p4"), used("p0"), used("p8")], [["self_down"], ["enemy_down_closest"], ["enemy_down"], ["mate_down"]]);
});

test("gradient of the joint objective matches finite differences", () => {
  const rows = playerRows(S, zero.base, mu, (i) => rounds[i].game);
  const players = [...rows.values()].slice(0, 40).map((r, i) => ({ x: r.x, target: (i % 5) / 5 }));
  const games = players.slice(0, 20).map((p, i) => ({ x: gapRow([p], [players[i + 20]]), target: i % 2 }));
  const w = Float64Array.from({ length: WEIGHTS }, (_, j) => 0.1 * Math.cos(j));
  const { f, x0 } = objective(S, { states: all.slice(0, 500), players, games, mu, start: { ...zero, w, scale: 2, gameScale: 3 }, round: 1, agree: 1, game: 1, ridge: 0.01 });
  for (let j = 0; j < x0.length; j++) x0[j] += 0.05 * Math.sin(3 * j);
  const g = new Float64Array(x0.length);
  f(x0, g);
  const noise = () => new Float64Array(x0.length);
  const used = [...g.keys()].filter((j) => Math.abs(g[j]) > 1e-4);
  assert.ok(used.length > 50);
  for (const j of [...used.filter((_, i) => i % 9 === 0), ...[1, 2, 3].map((k) => x0.length - k)]) {
    const [up, down] = [1e-5, -1e-5].map((h) => f(x0.map((v, k) => (k === j ? v + h : v)), noise()));
    assert.ok(Math.abs((up - down) / 2e-5 - g[j]) < 1e-5 + 1e-4 * Math.abs(g[j]), `weight ${j}: ${(up - down) / 2e-5} against ${g[j]}`);
  }
});

test("lbfgs solves a badly scaled quadratic", () => {
  const x = lbfgs((v, g) => { g[0] = 200 * (v[0] - 3); g[1] = 2 * (v[1] + 1); return 100 * (v[0] - 3) ** 2 + (v[1] + 1) ** 2; }, [0, 0], { tol: 1e-14 });
  assert.ok(Math.abs(x[0] - 3) < 1e-4 && Math.abs(x[1] + 1) < 1e-4);
});

test("calibrate, correlation and partsOf", () => {
  const v = [-1, -1, -1, -1, 1, 1, 1, 1];
  const c = calibrate(v, [0, 0, 0, 1, 1, 1, 1, 0]);
  assert.ok(Math.abs(1 / (1 + Math.exp(-c.a - c.b)) - 0.75) < 1e-6);
  assert.ok(Math.abs(correlation([1, 2, 3], [2, 4, 6]) - 1) < 1e-12);
  const x = Float64Array.from({ length: WEIGHTS }, (_, j) => j % 7);
  const w = Float64Array.from({ length: WEIGHTS }, (_, j) => (j % 5) - 2);
  assert.ok(Math.abs(partsOf(x, w).reduce((a, b) => a + b, 0) - dot(x, w)) < 1e-6);
});
