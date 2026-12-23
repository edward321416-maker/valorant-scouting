import { test } from "node:test";
import assert from "node:assert/strict";
import { compareWords, pctOf, ratesWords, shownGap } from "../src/prep/rates.ts";

const shown = (s: string) => [...s.matchAll(/(\d+)%/g)].map((x) => Number(x[1]));

test("the gap in words is the difference of the two percentages shown", () => {
  // Cases where rounding the exact gap would say another number: 47/32 (14.4 exact), 63/39, 39/59, 57/50.
  for (const [a, b] of [[0.4706, 0.3243], [0.6286, 0.3949], [0.3949, 0.5898], [0.5696, 0.5033]]) {
    const [x, y] = shown(ratesWords("Cloud9", a, "Them", b));
    assert.equal(shownGap(a, b, a - b), Math.abs(x - y));
  }
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    const a = rnd();
    const b = rnd();
    const [x, y] = shown(ratesWords("Cloud9", a, "Them", b));
    assert.equal(shownGap(a, b, a - b), Math.abs(x - y), `${a} ${b}`);
  }
});

test("without a rate: a dash, and the exact gap", () => {
  assert.equal(pctOf(null), "–");
  assert.equal(shownGap(null, 0.5, 0.123), 12);
});

test("a rate that is not known is said in words, never as a dash in a sentence", () => {
  assert.equal(compareWords("Cloud9", null, "NRG", 0.47, "ahead"), "Cloud9 has not played this map before this match; NRG won 47% of rounds here.");
  assert.equal(compareWords("Cloud9", 0.52, "NRG", null, "behind"), "NRG has not played this map before this match; Cloud9 won 52% of rounds here.");
  assert.equal(compareWords("Cloud9", null, "NRG", null, "close"), "Neither Cloud9 nor NRG has played this map before this match.");
  for (const lean of ["ahead", "behind", "close", "none"] as const) {
    for (const [a, b] of [[null, 0.4], [0.4, null], [null, null]] as const) assert.ok(!compareWords("Cloud9", a, "NRG", b, lean).includes("–"));
  }
});

test("equal shown rates: less than a point on a pick or ban map, close elsewhere; never 0 points", () => {
  assert.equal(compareWords("Cloud9", 0.504, "NRG", 0.497, "ahead", { firm: true }), "Cloud9 won 50% of rounds here, NRG 50%: Cloud9 is less than a point ahead.");
  assert.equal(compareWords("Cloud9", 0.497, "NRG", 0.504, "behind", { firm: true }), "Cloud9 won 50% of rounds here, NRG 50%: Cloud9 is less than a point behind.");
  assert.equal(compareWords("Cloud9", 0.497, "NRG", 0.504, "behind"), "Cloud9 won 50% of rounds here, NRG 50%: the two teams are close.");
  assert.equal(compareWords("Cloud9", 0.5, "NRG", 0.51, "close", { then: ", so it is worth practicing" }), "Cloud9 won 50% of rounds here, NRG 51%: the two teams are close, so it is worth practicing.");
  assert.equal(compareWords("Cloud9", 0.51, "NRG", 0.5, "ahead", { firm: true }), "Cloud9 won 51% of rounds here, NRG 50%: Cloud9 is ahead by 1 point.");
  assert.equal(compareWords("Cloud9", 0.4706, "MIBR", 0.3243, "ahead", { firm: true }), "Cloud9 won 47% of rounds here, MIBR 32%: Cloud9 is ahead by 15 points.");
  assert.equal(compareWords("Cloud9", 0.46, "NRG", 0.47, "none"), "Cloud9 won 46% of rounds here, NRG 47%.");
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    for (const lean of ["ahead", "behind"] as const) for (const firm of [true, false]) assert.ok(!/ 0 points/.test(compareWords("A", rnd(), "B", rnd(), lean, { firm })));
  }
});
