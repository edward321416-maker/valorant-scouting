import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import config, { PREP_FILES, prepDataFile } from "../vite.config.ts";
import models from "../src/path/models.json" with { type: "json" };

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
    assert.ok(!f.split("/").includes("art"), `public/${f}`);
    assert.ok(name !== "matches.json", `public/${f}`);
  }
});

// Riot's own pictures come from valorant-api.com (map art in dev also from PREP_DATA_DIR) and are never shipped.
test("the only pictures in web/public are our own models of the maps, a large and a small one of each", () => {
  const dir = new URL("../public/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map((f) => String(f).replace(/\\/g, "/"));
  const pictures = files.filter((f) => /\.(webp|png|jpe?g|gif|avif|svg|bmp)$/i.test(f)).sort();
  assert.deepEqual(pictures, Object.keys(models).flatMap((m) => [`models/${m}.webp`, `models/small/${m}.webp`]).sort());
  const sizes = pictures.map((f) => statSync(new URL(f, dir)).size);
  sizes.forEach((size, i) => assert.ok(size > 10_000 && size < 1_000_000, `public/${pictures[i]}: ${size} bytes`));
  assert.ok(sizes.reduce((a, b) => a + b, 0) < 5_000_000);
  // models.ts and path.css count on large pictures that are 10 wide and 7 high (the size stands in a WebP file's first bytes).
  for (const m of Object.keys(models)) {
    const head = readFileSync(new URL(`models/${m}.webp`, dir), "latin1").slice(0, 30);
    const side = (at: number) => 1 + head.charCodeAt(at) + 256 * head.charCodeAt(at + 1) + 65536 * head.charCodeAt(at + 2);
    assert.equal(head.slice(8, 16), "WEBPVP8X", `models/${m}.webp`);
    assert.equal(side(24) * 7, side(27) * 10, `models/${m}.webp: ${side(24)} x ${side(27)}`);
  }
});

test("the dev server serves the list, the eight files of a match, team paths and map pictures, and nothing else", () => {
  assert.deepEqual(prepDataFile("/matches.json"), { parts: ["matches.json"], type: "application/json" });
  assert.deepEqual(prepDataFile("/2843069/match_prep.json?t=1"), { parts: ["2843069", "match_prep.json"], type: "application/json" });
  assert.equal(PREP_FILES.size, 8);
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
