import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_IN_RECORDINGS } from "../src/prep/recordings.ts";
import { readRecording } from "../src/prep/scenes.ts";

test("every built-in recording passes the checks of a recording a coach saves", () => {
  const entries = Object.entries(BUILT_IN_RECORDINGS);
  assert.ok(entries.length >= 74, `${entries.length} recordings`);
  for (const [sid, r] of entries) {
    assert.ok(/^\d{1,12}$/.test(sid), sid);
    assert.deepEqual(readRecording(JSON.parse(JSON.stringify(r))), r, sid);
  }
});

test("each series is listed once in the file", () => {
  const ids = [...readFileSync(new URL("../src/prep/recordings.ts", import.meta.url), "utf8").matchAll(/^\s*"(\d+)":\s*\{/gm)].map((m) => m[1]);
  assert.equal(ids.length, Object.keys(BUILT_IN_RECORDINGS).length);
  assert.equal(new Set(ids).size, ids.length);
});

test("corrections are in the order of the match: by map, then by round, never two at the same round", () => {
  for (const [sid, r] of Object.entries(BUILT_IN_RECORDINGS)) {
    for (let i = 1; i < r.fixes.length; i++) {
      const a = r.fixes[i - 1];
      const b = r.fixes[i];
      assert.ok(a.game < b.game || (a.game === b.game && a.from_round < b.from_round), `${sid}: correction ${i}`);
    }
  }
});
