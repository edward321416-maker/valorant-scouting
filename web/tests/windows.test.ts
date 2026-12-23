import { test } from "node:test";
import assert from "node:assert/strict";
import { SETUP_LABEL, WINDOW_LABELS, WINDOW_SETUP, windowLabel } from "../src/prep/windows.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { WINDOWS } from "../../pipeline/reminders/aggregate.mjs";

test("window names agree with the pipeline's WINDOWS", () => {
  const ws = WINDOWS as [number, number][];
  assert.equal(WINDOW_LABELS.length, ws.length);
  assert.equal(WINDOW_SETUP, ws.length); // the setup window comes right after the timed ones
  ws.forEach(([from, to], i) => {
    const label = WINDOW_LABELS[i];
    const want = from === 0 ? `First ${to} seconds` : `${from} to ${to} seconds in`;
    assert.equal(label, want);
  });
});

test("window index to words", () => {
  assert.equal(windowLabel(0), "First 20 seconds");
  assert.equal(windowLabel(WINDOW_SETUP), SETUP_LABEL);
  assert.equal(windowLabel(null), null);
  assert.equal(windowLabel(7), null);
});

test("the time switch offers before the round and the first 20 seconds, and later windows only when the match has them", async () => {
  const { winsOf, winOf, winName, readWin, winIndex } = await import("../src/prep/windows.ts");
  const at = (index: number) => ({ window: { index } });
  assert.deepEqual(winsOf([at(4), at(0)]), ["setup", "early"]);
  assert.deepEqual(winsOf([]), ["setup", "early"]);
  // The 100 Thieves match: one habit 20 to 40 seconds in.
  assert.deepEqual(winsOf([at(4), at(0), at(1)]), ["setup", "early", "20-40"]);
  assert.equal(winName("20-40"), "20 to 40 seconds in");
  assert.equal(winName("setup"), "Before the round");
  assert.equal(winOf(at(1)), "20-40");
  assert.equal(winOf(at(9)), "early"); // outside the rule: as before
  assert.equal(readWin("early"), "early");
  assert.equal(readWin("later"), null);
  assert.equal(winIndex("early"), 0);
});
