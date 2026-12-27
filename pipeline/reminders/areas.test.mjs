import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gridArea, nearestArea } from "./areas.mjs";
import { loadMeta } from "./meta.mjs";

const grid = { names: ["Top Left", "Top Right", "Bottom Left", "Bottom Right"], runs: [0, 1, 1, 3, 0, 1, 1, 3, 2, 1, 3, 3, 2, 1, 3, 3] };
const uv = (u, v) => [u, v];

test("maps without a grid name the nearest point, or return null without points", () => {
  const area = nearestArea([{ name: "Left", x: 0, y: 0 }, { name: "Right", x: 10, y: 0 }]);
  assert.equal(area(3, 1), "Left");
  assert.equal(area(9, 1), "Right");
  assert.equal(nearestArea([])(0, 0), null);
});

test("grid lookup includes borders and clamps positions to all four minimap edges", () => {
  const area = gridArea(grid, 4, uv);
  assert.equal(area(0.1, 0.1), "Top Left");
  assert.equal(area(0.25, 0.1), "Top Right");
  assert.equal(area(0.1, 0.5), "Bottom Left");
  assert.equal(area(1, 1), "Bottom Right");
  assert.equal(area(-1, 0.7), "Bottom Left");
  assert.equal(area(2, 0.7), "Bottom Right");
  assert.equal(area(0.1, -1), "Top Left");
  assert.equal(area(0.1, 2), "Bottom Left");
  assert.equal(area(NaN, 0), null);
  assert.equal(area(0, Infinity), null);
  assert.equal(gridArea(grid, 4, () => null)(0, 0), null);
});

test("grid decoding rejects short, long and unknown-area runs", () => {
  assert.throws(() => gridArea({ ...grid, runs: [0, 15] }, 4, uv), /fill the grid/);
  assert.throws(() => gridArea({ ...grid, runs: [0, 17] }, 4, uv), /fill the grid/);
  assert.throws(() => gridArea({ ...grid, runs: [4, 16] }, 4, uv), /Unknown area index/);
});

test("every committed map has a complete grid with unique areas and correctly placed labels", () => {
  const { schema_version, maps, size } = JSON.parse(readFileSync(new URL("../../web/public/models/areas.json", import.meta.url), "utf8"));
  assert.equal(schema_version, 1);
  assert.equal(Object.keys(maps).length, 13);
  for (const [map, data] of Object.entries(maps)) {
    const area = gridArea(data, size, uv);
    assert.equal(new Set(data.names).size, data.names.length, map);
    assert.equal(data.at.length, data.names.length, map);
    for (const [i, name] of data.names.entries()) {
      const [u, v] = data.at[i];
      assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${map}: ${name}`);
      assert.equal(area(u, v), name, `${map}: ${name}`);
    }
    for (const name of ["A Site", "B Site", "Attacker Spawn", "Defender Spawn"]) assert.ok(data.names.includes(name), `${map}: ${name}`);
    assert.ok(data.metres > 100 && data.metres < 200, map);
  }
});

test("loadMeta uses the grid or falls back to callouts and preserves Riot's points", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "c9-areas-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = {
    xMultiplier: 0.1, xScalarToAdd: 0, yMultiplier: 0.1, yScalarToAdd: 0,
    callouts: [{ superRegionName: "Attacker Side", regionName: "Spawn", location: { x: 0, y: 0 } }],
  };
  writeFileSync(join(dir, "maps.json"), JSON.stringify({ data: ["Gridded", "Fallback"].map((displayName) => ({ displayName, ...model })) }));
  writeFileSync(join(dir, "agents.json"), JSON.stringify({ data: [] }));
  const areasFile = join(dir, "areas.json");
  writeFileSync(areasFile, JSON.stringify({ size: 4, maps: { gridded: grid } }));
  const { areaAt, callouts } = await loadMeta(dir, areasFile);
  assert.equal(areaAt.gridded(1, 3), "Top Right"); // x becomes v and y becomes u
  assert.equal(areaAt.fallback(1, 3), "Attacker Spawn");
  assert.deepEqual(callouts, {
    gridded: [{ name: "Attacker Spawn", x: 0, y: 0 }],
    fallback: [{ name: "Attacker Spawn", x: 0, y: 0 }],
  });
});
