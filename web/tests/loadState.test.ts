import { test } from "node:test";
import assert from "node:assert/strict";
import { DEV_HINT, LoadError, keepAnswer, loadView, type Attempts } from "../src/prep/loadState.ts";

test("while loading: a quiet status first, then a way out after the wait", () => {
  assert.deepEqual(loadView({ error: null, slow: false, dev: false }), { text: "Loading…", detail: null, retry: false, role: "status" });
  assert.deepEqual(loadView({ error: null, slow: true, dev: false }), { text: "Still loading the match data…", detail: null, retry: true, role: "status" });
});

test("an error says so in plain words, with the reason small and the PREP_DATA_DIR hint only on the dev server", () => {
  const msg = new LoadError("match_prep.json", 403, "status").message;
  assert.equal(msg, "403: match_prep.json");
  const pub = loadView({ error: msg, slow: true, dev: false });
  assert.deepEqual(pub, { text: "Could not load the match data.", detail: "403: match_prep.json", retry: true, role: "alert" });
  assert.ok(!pub.detail!.includes("PREP_DATA_DIR"));
  assert.equal(loadView({ error: msg, slow: false, dev: true }).detail, `403: match_prep.json. ${DEV_HINT}`);
  assert.equal(loadView({ error: " ", slow: false, dev: false }).detail, "Unknown error");
});

test("the reason names the file for every kind of failure", () => {
  assert.equal(new LoadError("match_outcome.json", null, "network").message, "No answer: match_outcome.json");
  assert.equal(new LoadError("reminder_outcome.json", 200, "unreadable").message, "Not readable: reminder_outcome.json");
  const e = new LoadError("match_prep.json", 404, "status");
  assert.ok(e instanceof Error);
  assert.equal(e.file, "match_prep.json");
  assert.equal(e.status, 404);
});

test("the first attempt's answer is used", () => {
  const a: Attempts = { current: 1, shown: 0, hasData: false };
  assert.equal(keepAnswer(a, 1, true), true);
  assert.equal(keepAnswer(a, 1, false), true);
});

test("late data of the first attempt is used while the newer attempt has not answered", () => {
  assert.equal(keepAnswer({ current: 2, shown: 0, hasData: false }, 1, true), true);
  // Attempt 2 failed and is shown; attempt 3 is loading; attempt 2 cannot answer again, attempt 3's data is used.
  assert.equal(keepAnswer({ current: 3, shown: 2, hasData: false }, 3, true), true);
});

test("a late error of an older attempt does not cover the newer attempt that is still loading", () => {
  assert.equal(keepAnswer({ current: 2, shown: 0, hasData: false }, 1, false), false);
  assert.equal(keepAnswer({ current: 2, shown: 1, hasData: false }, 2, false), true);
});

test("an older answer never overwrites a newer one that is on the page", () => {
  // Attempt 2 answered with an error; attempt 1's data arrives after it.
  assert.equal(keepAnswer({ current: 2, shown: 2, hasData: false }, 1, true), false);
  // Data is on the page: nothing replaces it, newer or older, data or error.
  assert.equal(keepAnswer({ current: 2, shown: 1, hasData: true }, 2, true), false);
  assert.equal(keepAnswer({ current: 2, shown: 1, hasData: true }, 2, false), false);
  assert.equal(keepAnswer({ current: 2, shown: 2, hasData: true }, 1, true), false);
});
