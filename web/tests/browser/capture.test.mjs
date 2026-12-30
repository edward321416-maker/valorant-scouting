import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { captureRun } from "./capture.mjs";

test("capture runs are isolated and collisions leave previous evidence intact", async () => {
  assert.throws(() => captureRun(dirname(tmpdir())), /configured temporary directory/);
  const save = captureRun(tmpdir());
  const page = { screenshot: async () => "before" };
  const original = await save(page, "same.png");
  await assert.rejects(save({ screenshot: async () => "after" }, "same.png"), { code: "EEXIST" });
  assert.equal(readFileSync(original, "utf8"), "before");
  assert.notEqual(await captureRun(tmpdir())(page, "same.png"), original);
  await assert.rejects(save(page, "../outside.png"));
  await assert.rejects(save(page, "same.png", { path: original }));
});
