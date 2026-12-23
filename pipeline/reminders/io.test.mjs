// Run: node --test pipeline/reminders/io.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstOfEachGame, locateCast, roundStart } from "./io.mjs";

const S = 1000;
// round 1: starts at 0, barrier drops at 30 s, won at 90 s; round 2: starts at 100, barrier drops at 130, won at 200; round 3 has no winner.
const rounds = [
  { n: 1, fs: 0, fe: 30 * S, we: 90 * S },
  { n: 2, fs: 100 * S, fe: 130 * S, we: 200 * S },
  { n: 3, fs: 210 * S, fe: 240 * S, we: null },
];

test("a cast after the barrier drops belongs to that round with a positive time, as before", () => {
  assert.deepEqual(locateCast(rounds, 40 * S), { n: 1, rel: 10, setup: false });
  assert.deepEqual(locateCast(rounds, 130 * S), { n: 2, rel: 0, setup: false });
});

test("a cast between the round's own start and its barrier drop is that round's setup, with a negative time", () => {
  assert.deepEqual(locateCast(rounds, 120 * S), { n: 2, rel: -10, setup: true });
  assert.deepEqual(locateCast(rounds, 100 * S), { n: 2, rel: -30, setup: true }); // exactly at the start event
  assert.deepEqual(locateCast(rounds, 5 * S), { n: 1, rel: -25, setup: true }); // round 1: from its start event
  assert.deepEqual(locateCast(rounds, 235 * S), { n: 3, rel: -5, setup: true }); // round 3 started at 210 s
});

test("there is no fixed length: a long buy phase (the first round of a half) is kept whole", () => {
  const long = [{ n: 1, fs: 0, fe: 700 * S, we: 800 * S }];
  assert.deepEqual(locateCast(long, 10 * S), { n: 1, rel: -690, setup: true });
});

test("a cast after a round was won and before the next round started belongs to neither round, and is reported as between", () => {
  assert.deepEqual(locateCast(rounds, 95 * S), { between: true, last: false });
  assert.deepEqual(locateCast(rounds, 90 * S + 1), { between: true, last: false });
  assert.deepEqual(locateCast(rounds, 99 * S), { between: true, last: false });
  assert.deepEqual(locateCast(rounds.slice(0, 2), 5000 * S), { between: true, last: true }); // after the last round was won: no next round
});

test("before the first round started, or with no start event recorded, nothing is guessed", () => {
  assert.equal(locateCast(rounds, -1), null);
  const noStart = [{ n: 1, fs: null, fe: 30 * S, we: 90 * S }];
  assert.equal(locateCast(noStart, 10 * S), null);
});

test("no winner recorded: in-round casts are kept up to 150 s as before, later ones are dropped, not guessed", () => {
  const open = [{ n: 1, fs: 0, fe: 30 * S, we: null }, { n: 2, fs: 300 * S, fe: 330 * S, we: 400 * S }];
  assert.deepEqual(locateCast(open, 120 * S), { n: 1, rel: 90, setup: false }); // as before
  assert.equal(locateCast(open, 250 * S), null); // 220 s into round 1, winner unknown
});

test("a repeated game_id row counts once and is reported", () => {
  const rows = [
    { game_id: "g1", map: "lotus" },
    { game_id: "g2", map: "haven" },
    { game_id: "g1", map: "lotus" },
    { game_id: "g1", map: "bind" },
  ];
  const r = firstOfEachGame(rows);
  assert.deepEqual(r.games.map((g) => g.game_id), ["g1", "g2"]);
  assert.equal(r.games[0].map, "lotus"); // the first row wins
  assert.equal(r.repeated, 2);
  assert.deepEqual(firstOfEachGame([]), { games: [], repeated: 0 });
});

test("a round without a winner: casts at or after the next round's start event belong to the next round's setup", () => {
  const open = [{ n: 1, fs: 0, fe: 30 * S, we: null }, { n: 2, fs: 100 * S, fe: 130 * S, we: 200 * S }];
  assert.deepEqual(locateCast(open, 99 * S), { n: 1, rel: 69, setup: false }); // before the next start: still round 1
  assert.deepEqual(locateCast(open, 100 * S), { n: 2, rel: -30, setup: true }); // exactly at the start event
  assert.deepEqual(locateCast(open, 120 * S), { n: 2, rel: -10, setup: true });
  assert.deepEqual(locateCast(open, 140 * S), { n: 2, rel: 10, setup: false });
});

test("a start event after the barrier drop (restarted round) counts as missing", () => {
  assert.equal(roundStart(50, 40), null);
  assert.equal(roundStart(40, 40), 40);
  assert.equal(roundStart(null, 40), null);
  const restarted = [{ n: 1, fs: 0, fe: 30 * S, we: 90 * S }, { n: 2, fs: 140 * S, fe: 130 * S, we: 200 * S }];
  assert.equal(locateCast(restarted, 120 * S), null, "no setup window without a valid start");
  assert.equal(locateCast(restarted, 95 * S), null, "nor a between-rounds cast");
});
