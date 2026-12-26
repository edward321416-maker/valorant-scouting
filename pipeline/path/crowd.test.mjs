// Teammate grouping, spike site counts and medoid example round (pipeline/path/crowd.mjs). Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crowdOf, groupOf } from "./crowd.mjs";

const entry = (series, game, round, near, mates, spike) => {
  const e = { series, game, round, mates, near };
  if (spike !== undefined) e.spike = spike;
  return e;
};

const sq = (x) => [
  [x, 0.1],
  [x, 0.2],
  [x, 0.3],
  [x, 0.4],
];

test("groupOf covers 0 to 4 on attack and defense, and null", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((n) => groupOf("attack", n)),
    ["alone", "one_or_two", "one_or_two", "most", "most"],
  );
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((n) => groupOf("defense", n)),
    ["alone", "one", "two_or_more", "two_or_more", "two_or_more"],
  );
  assert.equal(groupOf("attack", null), null);
  assert.equal(groupOf("defense", null), null);
});

test("crowdOf breaks ties toward fewer teammates and counts spike sites on attack only", () => {
  const atk = [
    entry("800001", 1, 1, 3, sq(0.8), "A"),
    entry("800001", 1, 2, 4, sq(0.9), "B"),
    entry("800001", 1, 3, 0, sq(0.2), "A"),
    entry("800001", 1, 4, 0, sq(0.25), null),
  ];
  // 2 in "alone", 2 in "most" -> tie goes to "alone"
  const cAtk = crowdOf("attack", atk);
  assert.equal(cAtk.rounds, 4);
  assert.equal(cAtk.group, "alone");
  assert.equal(cAtk.n, 2);
  assert.equal(cAtk.any, 2);
  assert.deepEqual(cAtk.spike, { A: 1, B: 0, C: 0, none: 1, unknown: 0 });
  assert.equal(cAtk.example.series_id, "800001");
  assert.equal(cAtk.example.game_number, 1);

  const def = [
    entry("800002", 2, 5, 1, sq(0.3)),
    entry("800002", 2, 6, 2, sq(0.5)),
    entry("800002", 2, 7, 1, sq(0.4)),
    entry("800002", 2, 8, 3, sq(0.6)),
  ];
  // 2 in "one", 2 in "two_or_more" -> tie goes to "one"
  const cDef = crowdOf("defense", def);
  assert.equal(cDef.group, "one");
  assert.equal(cDef.n, 2);
  assert.equal(cDef.any, 4);
  assert.equal("spike" in cDef, false);
});

test("crowdOf handles places without a site letter (near === null) and empty rounds", () => {
  const noLetter = [
    entry("800003", 1, 1, null, sq(0.1), "A"),
    entry("800003", 1, 2, null, sq(0.5), "C"),
    entry("800003", 1, 3, null, sq(0.9), "?"),
  ];
  const c = crowdOf("attack", noLetter);
  assert.equal(c.rounds, 3);
  assert.equal(c.group, null);
  assert.equal(c.n, null);
  assert.equal(c.any, null);
  assert.deepEqual(c.spike, { A: 1, B: 0, C: 1, none: 0, unknown: 1 });
  assert.equal(c.example.round, 2);

  const emptyAtk = crowdOf("attack", []);
  assert.deepEqual(emptyAtk, {
    rounds: 0,
    group: null,
    n: null,
    any: null,
    spike: { A: 0, B: 0, C: 0, none: 0, unknown: 0 },
    example: null,
  });

  const emptyDef = crowdOf("defense", []);
  assert.deepEqual(emptyDef, {
    rounds: 0,
    group: null,
    n: null,
    any: null,
    example: null,
  });
});

test("example picks the middle round of three, invariant to mate permutation", () => {
  const left = [
    [0.1, 0.1],
    [0.1, 0.2],
    [0.1, 0.3],
    [0.1, 0.4],
  ];
  const mid = [
    [0.5, 0.1],
    [0.5, 0.2],
    [0.5, 0.3],
    [0.5, 0.4],
  ];
  const right = [
    [0.9, 0.1],
    [0.9, 0.2],
    [0.9, 0.3],
    [0.9, 0.4],
  ];
  const midPermuted = [mid[3], mid[1], mid[0], mid[2]];

  const a = crowdOf("defense", [
    entry("S1", 1, 1, 0, left),
    entry("S1", 1, 2, 0, mid),
    entry("S1", 1, 3, 0, right),
  ]);
  assert.deepEqual(a.example, { series_id: "S1", game_number: 1, round: 2, mates: mid });

  const b = crowdOf("defense", [
    entry("S1", 1, 1, 0, left),
    entry("S1", 1, 2, 0, midPermuted),
    entry("S1", 1, 3, 0, right),
  ]);
  assert.deepEqual(b.example, { series_id: "S1", game_number: 1, round: 2, mates: midPermuted });
});

test("example with two tied rounds in the winning group picks the first of them, ignoring an earlier round in another group", () => {
  const c = crowdOf("attack", [
    entry("S1", 1, 1, 3, sq(0.5), "A"), // different group ("most"), appears first in file
    entry("S1", 1, 2, 0, sq(0.1), "B"), // winning group ("alone"), first of the two tied rounds
    entry("S1", 1, 3, 0, sq(0.9), "C"), // winning group ("alone"), second of the two tied rounds
  ]);
  assert.equal(c.group, "alone");
  assert.equal(c.n, 2);
  assert.deepEqual(c.example, { series_id: "S1", game_number: 1, round: 2, mates: sq(0.1) });
});
