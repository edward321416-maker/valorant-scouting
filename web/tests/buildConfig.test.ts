import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import config, { PREP_FILES, prepDataFile } from "../vite.config.ts";

// Match prep data is GRID data: the dev server may serve it from PREP_DATA_DIR, but a build must never take it in.
test("the build takes only the three pages, and the match data is served by the dev server alone", () => {
  const c = config as { build?: { rolldownOptions?: { input?: Record<string, string> } }; plugins?: unknown[]; publicDir?: unknown };
  const input = Object.values(c.build?.rolldownOptions?.input ?? {}).map((p) => p.replace(/\\/g, "/"));
  assert.deepEqual(input.map((p) => p.split("/").pop()).sort(), ["index.html", "path.html", "prep.html"]);
  for (const p of input) assert.ok(!/prep-data|stl-hackathon|PREP_DATA_DIR/i.test(p), p);
  assert.equal(c.publicDir, undefined); // web/public, checked below
  const plugins = (c.plugins ?? []).flat(Infinity as 1) as { name?: string; apply?: unknown }[];
  const serve = plugins.find((p) => p?.name === "prep-data-from-env");
  assert.ok(serve, "the dev data plugin is there");
  assert.equal(serve!.apply, "serve");
});

test("web/public holds none of the match prep files", () => {
  const files = readdirSync(new URL("../public/", import.meta.url), { recursive: true }).map((f) => String(f).replace(/\\/g, "/"));
  assert.ok(files.length > 0);
  for (const f of files) {
    const name = f.split("/").pop()!;
    assert.ok(!PREP_FILES.has(name), `public/${f}`);
    assert.ok(!f.split("/").includes("prep-data"), `public/${f}`);
    assert.ok(!f.split("/").includes("paths"), `public/${f}`);
    // Map art is Riot's: it is served from PREP_DATA_DIR in dev, never shipped.
    assert.ok(!/\.webp$/i.test(name) && !f.split("/").includes("art"), `public/${f}`);
    assert.ok(name !== "matches.json", `public/${f}`);
  }
});

test("the dev server serves the list, the seven files of a match, team paths and map pictures, and nothing else", () => {
  assert.deepEqual(prepDataFile("/matches.json"), { parts: ["matches.json"], type: "application/json" });
  assert.deepEqual(prepDataFile("/2843069/match_prep.json?t=1"), { parts: ["2843069", "match_prep.json"], type: "application/json" });
  for (const f of PREP_FILES) assert.deepEqual(prepDataFile(`/1/${f}`)?.parts, ["1", f]);
  assert.deepEqual(prepDataFile("/paths/79.json"), { parts: ["paths", "79.json"], type: "application/json" });
  assert.deepEqual(prepDataFile("/paths/123456789012.json"), { parts: ["paths", "123456789012.json"], type: "application/json" });
  assert.deepEqual(prepDataFile("/art/haven.webp"), { parts: ["art", "haven.webp"], type: "image/webp" });
  for (const bad of [
    "/match_prep.json", // the old single-match path
    "/2843069/own_habits.json",
    "/2843069/matches.json",
    "/abc/match_prep.json",
    "/2843069/../matches.json",
    "/%2e%2e/match_prep.json",
    "/2843069/%2e%2e/x.json",
    "/2843069\\match_prep.json",
    "/paths/abc.json",
    "/paths/../matches.json",
    "/paths/1/2.json",
    "/paths/1234567890123.json",
    "/art/..%2fmatches.json",
    "/art/haven.png",
    "/art/Haven.webp",
    "/other/haven.webp",
    "/2843069/1/match_prep.json",
    "/",
    "",
  ])
    assert.equal(prepDataFile(bad), null, bad);
});
