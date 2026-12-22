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
