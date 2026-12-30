// The summary test data written by made-up-summary.mjs: no id, cutoff, date, team or name in any file, folder or file name, a
// refusal inside the repository, and a negative control that the same scan flags the OLD shape (with ids and a cutoff).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { writeSyntheticSummaries } from "./made-up-summary.mjs";

const LEAKS = /\d{5,}|\d{4}-\d{2}-\d{2}|series|cutoff|team|as_of|name/i;

test("the summary test data holds slots, maps and numbers only; the old shape is flagged by the same scan", () => {
  const dir = mkdtempSync(join(tmpdir(), "summary-writer-"));
  try {
    writeFileSync(join(dir, "matches.json"), JSON.stringify([{ series: "900001" }, { series: "900002" }, { series: "900003" }]));
    for (const id of ["900001", "900002", "900003"]) {
      mkdirSync(join(dir, id));
      writeFileSync(join(dir, id, "match_prep.json"), JSON.stringify({ maps: [{ map: "ascent" }, { map: "bind" }, { map: "haven" }], as_of: { cutoff_utc: "2026-01-10T00:00:00Z" } }));
    }
    const slots = writeSyntheticSummaries(dir, 2);
    assert.deepEqual(slots.map((s) => s.slot), ["slot-1", "slot-2"]);
    const out = join(dir, "summary-test");
    const files = [join(out, "slots.json"), ...slots.map((s) => join(out, s.slot, "match_record_summary.json"))];
    for (const f of files) assert.ok(!LEAKS.test(readFileSync(f, "utf8")), f);
    const names = readdirSync(out).concat(...slots.map((s) => readdirSync(join(out, s.slot))));
    assert.ok(!LEAKS.test(names.join(" ")), "no id in a file or folder name");
    assert.ok(!readdirSync(out).includes("900001"), "nothing of the match folders is copied");
    assert.ok(LEAKS.test(JSON.stringify({ target_series_id: "900001", as_of: { cutoff_utc: "2026-01-10T00:00:00Z" }, us: { team_id: "1" } })), "negative control: the scan flags the old shape");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the writer refuses a folder inside the repository", () => {
  const repoFolder = fileURLToPath(new URL("../../", import.meta.url));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("./made-up-summary.mjs", import.meta.url)), repoFolder], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
});
