// The synthetic match_record.json written by made-up-record.mjs, read back through the REAL pieces: the dev server's
// path rule (prepDataFile), the page's transport (recordFetcher), the reader and the per-match state (recordStore). Nothing
// here is real data and none of it is a producer test: no producer of this file exists yet (see slice-B-reader-contract.md).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { prepDataFile } from "../../vite.config.ts";
import { LoadError } from "../../src/prep/loadState.ts";
import { readMatchRecord } from "../../src/path/record.ts";
import { recordFetcher } from "../../src/path/recordFetch.ts";
import { createRecordStore } from "../../src/path/recordStore.ts";
import { syntheticRecord } from "../record-fixture.ts";
import { madeUp } from "./made-up.mjs";
import { writeSyntheticRecords } from "./made-up-record.mjs";

const repo = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
const out = mkdtempSync(join(tmpdir(), "made-up-record-"));
assert.ok(!relative(repo, out).split(/[\\/]/)[0] || relative(repo, out).startsWith("..") || isAbsolute(relative(repo, out)), "the folder is outside the repository");

const all = madeUp();
for (const { entry, files } of all) {
  mkdirSync(join(out, entry.series), { recursive: true });
  writeFileSync(join(out, entry.series, "match_prep.json"), JSON.stringify(files["match_prep.json"]));
}
writeFileSync(join(out, "matches.json"), JSON.stringify(all.map((x) => x.entry)));
const written = writeSyntheticRecords(out);
const prepOf = (series) => JSON.parse(readFileSync(join(out, series, "match_prep.json"), "utf8"));
const [A, B] = written;

/** The dev server's own rule, over the folder: the same answer a browser would get, plus a log of what was asked. */
function server(log, trouble = {}) {
  return async (url) => {
    log.push(url);
    const hook = trouble[url];
    if (hook) return hook();
    const file = prepDataFile(url.replace(/^\/prep-data/, ""));
    if (!file) return new Response("not found", { status: 404 });
    try {
      return new Response(readFileSync(join(out, ...file.parts)), { status: 200, headers: { "content-type": file.type } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  };
}
const fileUrl = (name) => `/prep-data/${name}`;
const tick = () => new Promise((r) => setTimeout(r, 0));

test("the writer writes one match_record.json per made-up match, and nothing else", () => {
  assert.equal(written.length, 9);
  for (const series of written) {
    assert.deepEqual(readdirSync(join(out, series)).filter((f) => f.includes("record")), ["match_record.json"]);
  }
});

test("every written record is read by the real reader against its own match, and against no other", () => {
  for (const series of written) {
    const raw = JSON.parse(readFileSync(join(out, series, "match_record.json"), "utf8"));
    assert.equal(readMatchRecord(raw, series, prepOf(series)).target_series_id, series);
    assert.deepEqual(raw, JSON.parse(JSON.stringify(syntheticRecord(prepOf(series)))));
  }
  const rawA = JSON.parse(readFileSync(join(out, A, "match_record.json"), "utf8"));
  assert.throws(() => readMatchRecord(rawA, B, prepOf(B)), LoadError);
});

test("round trip: file -> server path rule -> transport -> store -> record; only this file is asked for", async () => {
  const log = [];
  const store = createRecordStore(recordFetcher(server(log), fileUrl));
  store.request(A, prepOf(A));
  assert.equal(store.get(A).phase, "loading");
  await tick();
  await tick();
  const s = store.get(A);
  assert.equal(s.phase, "ready");
  assert.deepEqual(s.record, JSON.parse(readFileSync(join(out, A, "match_record.json"), "utf8")));
  assert.deepEqual(log, [`/prep-data/${A}/match_record.json`]);
});

const cases = {
  "404": [() => new Response("not found", { status: 404 }), (s) => `404: ${s}/match_record.json`],
  "500": [() => new Response("boom", { status: 500 }), (s) => `500: ${s}/match_record.json`],
  "network": [() => { throw new TypeError("failed"); }, (s) => `No answer: ${s}/match_record.json`],
  "html with status 200": [() => new Response("<!doctype html><title>x</title>", { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "empty body": [() => new Response("", { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "invalid json": [() => new Response("{\"kind\":", { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "another match's record": [() => new Response(readFileSync(join(out, B, "match_record.json")), { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "another cutoff": [() => new Response(JSON.stringify(syntheticRecord({ ...prepOf(A), as_of: { ...prepOf(A).as_of, cutoff_utc: "2031-01-01T00:00:00.000Z" } })), { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "kind of another file": [() => new Response(JSON.stringify(syntheticRecord(prepOf(A), { kind: "match_path" })), { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
  "schema_version 2": [() => new Response(JSON.stringify(syntheticRecord(prepOf(A), { schema_version: 2 })), { status: 200 }), (s) => `Not readable: ${s}/match_record.json`],
};
for (const [name, [make, message]] of Object.entries(cases)) {
  test(`failed then recovered: ${name}`, async () => {
    const log = [];
    const url = `/prep-data/${A}/match_record.json`;
    let broken = true;
    const good = server(log);
    const store = createRecordStore(recordFetcher((u) => (broken && u === url ? (log.push(u), Promise.resolve().then(make)) : good(u)), fileUrl));
    store.request(A, prepOf(A));
    await tick();
    await tick();
    assert.deepEqual(store.get(A), { phase: "failed", error: message(A) });
    broken = false;
    store.retry(A, prepOf(A));
    await tick();
    await tick();
    assert.equal(store.get(A).phase, "ready");
    assert.ok(log.every((u) => u === url), "no other file was asked for");
  });
}

test("match switch: a held answer for A and a good B; the late A answer fills A only, B is untouched, going back shows A", async () => {
  const held = [];
  const good = server([]);
  const store = createRecordStore(
    recordFetcher((u) => (u.includes(`/${A}/`) ? new Promise((ok) => held.push(() => ok(good(u)))) : good(u)), fileUrl),
  );
  store.request(A, prepOf(A));
  store.request(B, prepOf(B));
  await tick();
  await tick();
  assert.equal(store.get(B).phase, "ready");
  assert.equal(store.get(A).phase, "loading");
  held[0]();
  await tick();
  await tick();
  assert.equal(store.get(A).phase, "ready");
  assert.equal(store.get(A).record.target_series_id, A);
  assert.equal(store.get(B).record.target_series_id, B);
});

test("a retry of A that fails while B is shown leaves B alone", async () => {
  let failA = true;
  const good = server([]);
  const store = createRecordStore(recordFetcher((u) => (failA && u.includes(`/${A}/`) ? Promise.resolve(new Response("x", { status: 503 })) : good(u)), fileUrl));
  store.request(B, prepOf(B));
  store.request(A, prepOf(A));
  await tick();
  await tick();
  assert.deepEqual(store.get(A), { phase: "failed", error: `503: ${A}/match_record.json` });
  store.retry(A, prepOf(A));
  await tick();
  await tick();
  assert.equal(store.get(B).phase, "ready");
  failA = false;
  store.retry(A, prepOf(A));
  await tick();
  await tick();
  assert.equal(store.get(A).phase, "ready");
});

test("negative: the writer refuses a folder inside the repository, and no record is tracked, in public or in the page code", () => {
  const rel = relative(repo, join(repo, "web", "x"));
  assert.ok(!rel.startsWith(".."));
  const cli = fileURLToPath(new URL("./made-up-record.mjs", import.meta.url));
  const r = (dir) => import("node:child_process").then(({ spawnSync }) => spawnSync(process.execPath, [cli, dir], { encoding: "utf8" }));
  return Promise.all([r(join(repo, "web", "tmp-x")), r(repo), r("")]).then((rs) => {
    for (const x of rs) {
      assert.equal(x.status, 1);
      assert.match(x.stderr, /outside this repository/);
    }
    // The page's code never imports the fixture: it cannot be bundled.
    const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    for (const f of walk(join(repo, "web", "src")).filter((f) => /\.(ts|tsx)$/.test(f))) {
      assert.ok(!/(from|import)\s*\(?\s*["'][^"']*(record-fixture|made-up|\/tests\/)/.test(readFileSync(f, "utf8")), f);
    }
  });
});

test.after?.(() => rmSync(out, { recursive: true, force: true }));
