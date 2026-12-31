import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const PATH_DIR = new URL("../src/path/", import.meta.url);
const PUBLIC_CFG = readFileSync(new URL("../vite.public.config.ts", import.meta.url), "utf8");

test("publicRecordAdapter never imports or references detailed record loaders, games, dates or rosters", () => {
  const src = readFileSync(new URL("publicRecordAdapter.ts", PATH_DIR), "utf8");
  const forbidden = [
    /match_record\.json/,
    /recordFetch/,
    /recordStore/,
    /useRecord/,
    /\.\/record(?:\.ts)?["']/,
    /left_out/,
    /lineup_missing/,
    /target_series_id/,
    /cutoff_utc/,
  ];
  for (const re of forbidden) {
    assert.equal(re.test(src), false, `publicRecordAdapter.ts matched forbidden pattern ${re}`);
  }
  // Its pure screen record (summaryRecord.ts) and the round helpers it uses follow the same rule.
  for (const f of ["summaryRecord.ts", "sideRounds.ts", "roundRules.ts"]) {
    const other = readFileSync(new URL(f, PATH_DIR), "utf8");
    for (const re of forbidden) assert.equal(re.test(other), false, `${f} matched forbidden pattern ${re}`);
  }
  assert.ok(/from "\.\/summaryRecord\.ts"/.test(src));
  assert.ok(/summaryFetcher/.test(src));
  assert.ok(/createSummaryStore/.test(src));
  assert.ok(/useSummary/.test(src));
});

test("load.ts does not statically import detail record loaders (kept isolated in recordSource.ts)", () => {
  const loadSrc = readFileSync(new URL("load.ts", PATH_DIR), "utf8");
  assert.equal(/recordFetch|recordStore|match_record\.json/.test(loadSrc), false);
});

test("vite.public.config.ts aliases recordAdapter to publicRecordAdapter with sourcemap disabled", () => {
  assert.ok(/publicRecordAdapter\.ts/.test(PUBLIC_CFG));
  assert.ok(/recordAdapter/.test(PUBLIC_CFG));
  assert.ok(/sourcemap:\s*false/.test(PUBLIC_CFG));
  assert.equal(/prep-data-from-env|PREP_DATA_DIR/.test(PUBLIC_CFG), false);
});

test("F5: built public production artifact contains match_record_summary.json, zero detail loaders, and zero source maps", () => {
  const out = mkdtempSync(join(tmpdir(), "pub-artifact-test-"));
  try {
    const viteBin = join(WEB_DIR, "node_modules", "vite", "bin", "vite.js");
    execFileSync(process.execPath, [viteBin, "build", "-c", "vite.public.config.ts"], {
      cwd: WEB_DIR,
      env: { ...process.env, PUBLIC_OUT: out },
      stdio: "pipe",
    });
    const allFiles = readdirSync(out, { recursive: true }).map((f) => String(f).replace(/\\/g, "/"));
    assert.deepEqual(allFiles.filter((f) => f.endsWith(".map")), [], "public build must emit zero source maps");
    const pathJs = allFiles.find((f) => /^assets\/path-[^/]+\.js$/.test(f));
    assert.ok(pathJs, "built assets/path-*.js missing");
    const code = readFileSync(join(out, pathJs), "utf8");
    assert.ok(code.includes("match_record_summary.json"), "built public path bundle must reference match_record_summary.json");
    for (const re of [/match_record\.json/, /recordFetch/, /recordStore/, /lineup_missing/, /left_out/]) {
      assert.equal(re.test(code), false, `built public bundle leaked ${re}`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
