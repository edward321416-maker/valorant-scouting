import assert from "node:assert/strict";
import { test } from "node:test";
import { readCloseFiles } from "../src/path/closeFiles.ts";

const close = { low: 0, floor: "a65536" };
const areas = { maps: { sample: { metres: 100, names: ["A Lobby"], at: [[0.5, 0.5]], runs: [0, 65536] } } };

test("both model files are needed to load a close-up", () => {
  const map = readCloseFiles("sample", areas, close);
  assert.ok(map?.isFloor(0.5, 0.5));
  assert.equal(readCloseFiles("another", areas, close), null);
  for (const missing of [null, "<!doctype html><title>Not found</title>"]) {
    assert.equal(readCloseFiles("sample", missing, close), null);
    assert.equal(readCloseFiles("sample", areas, missing), null);
  }
});

test("an unreadable model is an unavailable close-up", () => {
  assert.equal(readCloseFiles("sample", areas, { floor: 1 }), null);
  assert.equal(readCloseFiles("sample", { maps: { sample: {} } }, close), null);
});
