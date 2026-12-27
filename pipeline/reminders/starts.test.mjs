// Run: node --test pipeline/reminders/starts.test.mjs   (invented events and numbers only)
import { test } from "node:test";
import assert from "node:assert/strict";
import { nearestArea } from "./areas.mjs";
import { RoundStartReader, areaLetter, buildStarts, freezeEndTeams, siteOf } from "./starts.mjs";
import { habitKey } from "./scenes.mjs";

// An invented map: A on the left, B in the middle, C on the right; the minimap is game units / 1000.
const callouts = {
  lotus: [
    { name: "A Lobby", x: 0, y: 0 },
    { name: "A Site", x: 0, y: 300 },
    { name: "Mid Top", x: 500, y: 0 },
    { name: "B Site", x: 500, y: 300 },
    { name: "C Lobby", x: 1000, y: 0 },
    { name: "C Site", x: 1000, y: 300 },
  ],
};
const toUV = (map, x, y) => (map === "lotus" ? [y / 1000, x / 1000] : null);

const player = (id, x, y) => ({ id, position: x === null ? undefined : { x, y } });
const team = (id, side, players) => ({ id, side, players });
const gameState = (id, teams) => ({ id, teams });
const freezeEnd = (n, games, { delta = null, full = true } = {}) => ({
  id: `e${n}`,
  type: "round-ended-freezetime",
  includesFullState: full,
  actor: { type: "round", id: `round-${n}`, state: { sequenceNumber: n } },
  seriesState: games ? { games } : undefined,
  seriesStateDelta: delta ? { games: delta } : undefined,
});
const started = (g) => ({ type: "game-started-round", actor: { type: "game", id: g } });
const plant = (x, y) => ({ type: "player-completed-plantBomb", actor: { type: "player", id: "p9", state: { teamId: "T1", game: x === null ? {} : { position: { x, y } } } } });
const won = (g, n) => ({ type: "team-won-round", actor: { id: "T1" }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: g }] } });
const undoRound = (n) => ({ type: "round-!ended-freezetime", actor: { type: "round", id: `round-${n}`, state: { sequenceNumber: n } } });
const undoPlant = () => ({ type: "player-!completed-plantBomb", actor: { type: "player", id: "p9", state: { teamId: "T1" } } });
const nextRound = () => ({ type: "round-started-freezetime", actor: { type: "round", id: "r" } });
const env = (...events) => ({ events });

// NRG = T1 (p1 is the habit player). Everyone in A except p4 and p5.
const nrgAtA = [player("p1", 0, 0), player("p2", 10, 0), player("p3", 0, 290), player("p4", 990, 10), player("p5", 510, 0)];
const other = [player("q1", 500, 500), player("q2", 500, 500), player("q3", 500, 500), player("q4", 500, 500), player("q5", 500, 500)];

test("the area letter is A, B or C; an area without one has none", () => {
  assert.equal(areaLetter("A Lobby"), "A");
  assert.equal(areaLetter("C Site"), "C");
  assert.equal(areaLetter("Mid Bottom"), null);
  assert.equal(areaLetter("Attacker Cave"), null);
  assert.equal(areaLetter("Attacker Spawn"), null);
  assert.equal(areaLetter("Defender Side Spawn"), null);
});

const areaAt = { lotus: nearestArea(callouts.lotus) };

test("a plant is at the nearest of the map's site callouts, and only sites count", () => {
  assert.equal(siteOf(callouts.lotus, 20, 280), "A");
  assert.equal(siteOf(callouts.lotus, 980, 10), "C"); // nearest callout is C Lobby, nearest SITE is C Site
  assert.equal(siteOf(callouts.lotus, 520, 250), "B");
  assert.equal(siteOf([{ name: "A Lobby", x: 0, y: 0 }], 0, 0), null);
});

test("positions come from seriesState, then from seriesStateDelta; a game that is not there gives nothing", () => {
  const e = freezeEnd(1, [gameState("g1", [team("T1", "attacker", nrgAtA), team("T2", "defender", other)])]);
  const t = freezeEndTeams(e, "g1");
  assert.equal(t.length, 2);
  assert.deepEqual(t[0].players[1], { id: "p2", x: 10, y: 0 });
  assert.equal(freezeEndTeams(e, "g2"), null);
  const d = freezeEnd(1, null, { delta: [gameState("g1", [team("T1", "attacker", nrgAtA)])], full: false });
  assert.deepEqual(freezeEndTeams(d, "g1")[0].players[0], { id: "p1", x: 0, y: 0 });
  // seriesState without positions: the delta is used
  const noPos = freezeEnd(1, [gameState("g1", [team("T1", "attacker", nrgAtA.map((p) => ({ id: p.id })))])], { delta: [gameState("g1", [team("T1", "attacker", nrgAtA)])] });
  assert.deepEqual(freezeEndTeams(noPos, "g1")[0].players[2], { id: "p3", x: 0, y: 290 });
  // a player without a position stays, with null
  const one = freezeEnd(1, [gameState("g1", [team("T1", "attacker", [player("p1", 0, 0), player("p2", null)])])]);
  assert.deepEqual(freezeEndTeams(one, "g1")[0].players[1], { id: "p2", x: null, y: null });
});

test("the reader keeps only the wanted rounds, the last attempt of a round and its first completed plant", () => {
  const r = new RoundStartReader(new Set(["g1:1", "g1:2", "g1:3"]));
  const st = (n) => freezeEnd(n, [gameState("g1", [team("T1", "attacker", nrgAtA), team("T2", "defender", other)])]);
  r.push(env(started("g1")));
  r.push(env(st(1)));
  r.push(env(plant(990, 290)));
  r.push(env(plant(0, 300))); // a second plant in the same round does not count
  r.push(env(won("g1", 1)));
  r.push(env(st(2)));
  r.push(env(plant(0, 300))); // an attempt of round 2 that was restarted
  r.push(env(st(2)));
  r.push(env(won("g1", 2)));
  r.push(env(st(3)));
  r.push(env(plant(null)));
  r.push(env(won("g1", 3)));
  r.push(env(st(4))); // not wanted
  r.push(env(plant(0, 300)));
  r.push(env(started("g2")));
  r.push(env(freezeEnd(1, [gameState("g2", [team("T1", "attacker", nrgAtA)])])));
  const out = r.result();
  assert.deepEqual([...out.keys()], ["g1:1", "g1:2", "g1:3"]);
  assert.deepEqual(out.get("g1:1").plant, { x: 990, y: 290 });
  assert.equal(out.get("g1:2").plant, null);
  assert.deepEqual(out.get("g1:3").plant, { x: null, y: null });
  assert.equal(out.get("g1:1").teams[0].players.length, 5);
  // a plant after the round was won (the defenders all dead) still counts; one after the next round started does not
  const late = new RoundStartReader(new Set(["g1:1", "g1:2"]));
  late.push(env(started("g1"), st(1), won("g1", 1), plant(0, 300), nextRound(), plant(990, 290), st(2), won("g1", 2), nextRound(), plant(0, 300)));
  assert.deepEqual(late.result().get("g1:1").plant, { x: 0, y: 300 });
  assert.equal(late.result().get("g1:2").plant, null);
});

const habit = (over = {}) => ({
  player: { id: "p1", name: "x" }, map: "lotus", side: "attack", ability: { key: "snake-bite", slot: "GRENADE", name: "Snake Bite" }, area: "A Lobby",
  window: { index: 0 }, evidence: [{ series_id: "s1", game_id: "g1", game_number: 1, rounds: [1, 2, 3] }, { series_id: "s2", game_id: "g9", game_number: 2, rounds: [5] }],
  ...over,
});
const round = (players, plantAt) => ({ teams: [{ id: "T1", side: "attacker", players }, { id: "T2", side: "defender", players: other.map((p) => ({ id: p.id, x: 500, y: 500 })) }], plant: plantAt });
const flat = (ps) => ps.map((p) => ({ id: p.id, x: p.position?.x ?? null, y: p.position?.y ?? null }));

test("per habit: the other four, how many stood at the area's letter, and where the spike went; gaps are counted, not guessed", () => {
  const rounds = {
    s1: new Map([
      ["g1:1", round(flat(nrgAtA), { x: 990, y: 290 })], // p2, p3 at A; p4 nearest C Lobby; p5 nearest Mid Top
      ["g1:2", round(flat(nrgAtA).map((p) => (p.id === "p4" ? { ...p, x: null, y: null } : p)), null)], // one mate without a position
      ["g1:3", round(flat(nrgAtA), { x: null, y: null })], // a plant without a position
    ]),
    // s2 was not read at all
  };
  const { starts, stats } = buildStarts({ candidates: [habit()], rounds, callouts, areaAt, toUV, targetSeriesId: "T" });
  assert.equal(starts.kind, "match_starts");
  assert.equal(starts.schema_version, 1);
  assert.equal(starts.target_series_id, "T");
  const list = starts.habits[habitKey(habit())];
  assert.deepEqual(list, [
    { series: "s1", game: 1, round: 1, mates: [[0, 0.01], [0.29, 0], [0.01, 0.99], [0, 0.51]], near: 2, spike: "C" },
    { series: "s1", game: 1, round: 3, mates: [[0, 0.01], [0.29, 0], [0.01, 0.99], [0, 0.51]], near: 2, spike: "?" },
  ]);
  assert.deepEqual(stats, { rounds: 4, entries: 2, noRound: 1, noPositions: 1, noTeam: 0, plants: 1, plantNoPosition: 1, noPlant: 0 });
});

test("defence habits have no spike; an area without a letter has near null; the player's own team is the one they are in", () => {
  const rounds = { s1: new Map([["g1:1", round(flat(nrgAtA), { x: 0, y: 300 })]]) };
  const one = { evidence: [{ series_id: "s1", game_id: "g1", game_number: 1, rounds: [1] }] };
  const d = buildStarts({ candidates: [habit({ side: "defense", ...one })], rounds, callouts, areaAt, toUV, targetSeriesId: "T" }).starts;
  assert.deepEqual(Object.keys(Object.values(d.habits)[0][0]).sort(), ["game", "mates", "near", "round", "series"]);
  const mid = buildStarts({ candidates: [habit({ area: "Mid Bottom", ...one })], rounds, callouts, areaAt, toUV, targetSeriesId: "T" }).starts;
  assert.equal(Object.values(mid.habits)[0][0].near, null);
  assert.equal(Object.values(mid.habits)[0][0].spike, "A");
  const c = buildStarts({ candidates: [habit({ area: "C Lobby", ...one })], rounds, callouts, areaAt, toUV, targetSeriesId: "T" }).starts;
  assert.equal(Object.values(c.habits)[0][0].near, 1);
  // a habit player who is in neither team: no entry, counted
  const lost = buildStarts({ candidates: [habit({ player: { id: "zz", name: "z" }, ...one })], rounds, callouts, areaAt, toUV, targetSeriesId: "T" });
  assert.deepEqual(Object.values(lost.starts.habits)[0], []);
  assert.equal(lost.stats.noTeam, 1);
  // a map without a minimap transform gives no entry either
  const nomap = buildStarts({ candidates: [habit({ map: "nowhere", ...one })], rounds, callouts, areaAt, toUV, targetSeriesId: "T" });
  assert.deepEqual(Object.values(nomap.starts.habits)[0], []);
  assert.equal(nomap.stats.noPositions, 1);
});

test("take-backs: a cancelled round goes (a replayed one counts), a cancelled plant goes (a later real one counts)", () => {
  const st = (n, x = 0) => freezeEnd(n, [gameState("g1", [team("T1", "attacker", nrgAtA.map((p) => ({ ...p, position: { x: p.position.x + x, y: p.position.y } }))), team("T2", "defender", other)])]);
  const r = new RoundStartReader(new Set(["g1:1", "g1:2", "g1:3", "g1:4"]));
  r.push(env(started("g1"), st(1), plant(0, 300), undoRound(1))); // round 1 cancelled, never played again
  r.push(env(st(2), plant(990, 290), undoRound(2), nextRound(), st(2, 5), plant(0, 300))); // round 2 played again
  r.push(env(nextRound(), st(3), plant(0, 300), undoPlant(), plant(990, 290))); // cancelled plant at A, real one at C
  r.push(env(nextRound(), st(4), plant(0, 300), undoPlant()));
  const out = r.result();
  assert.equal(out.has("g1:1"), false);
  assert.deepEqual(out.get("g1:2").plant, { x: 0, y: 300 });
  assert.equal(out.get("g1:2").teams[0].players[1].x, 15); // the second attempt's positions
  assert.deepEqual(out.get("g1:3").plant, { x: 990, y: 290 });
  assert.equal(out.get("g1:4").plant, null);
  // a take-back of a round that is not open does not touch the open one
  const o = new RoundStartReader(new Set(["g1:5", "g1:6"]));
  o.push(env(started("g1"), st(5), nextRound(), st(6), undoRound(5), plant(0, 300)));
  assert.equal(o.result().has("g1:5"), false);
  assert.equal(o.result().get("g1:6").plant, null); // the round take-back closed the open round
});
