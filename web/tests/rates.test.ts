import { test } from "node:test";
import assert from "node:assert/strict";
import { pctOf, ratesWords, shownGap } from "../src/prep/rates.ts";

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
