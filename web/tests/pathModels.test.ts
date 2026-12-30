// Models of the maps (src/path/models.ts) and marks on them: floor decoding, projection, nearest floor, and visibility of
// one player with the other four and of several players after the match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LARGER, hidden, hiddenFaces, layFaces, layMarks, type FacesInput, type MarkInput } from "../src/path/marks.ts";
import { FLAT, project, readFloor, unproject, type ModelData } from "../src/path/models.ts";
import { hasModel, modelOf } from "./model-fixture.ts";
import modelsJson from "../src/path/models.json" with { type: "json" };
import cornersJson from "./model-corners.json" with { type: "json" };
import { afterMaps, lookBack, readAfter } from "../src/path/after.ts";
import { readHabits } from "../src/path/habits.ts";
import { readMatchPath } from "../src/path/matchPath.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUp } from "./browser/made-up.mjs";

const MODELS = modelsJson as Record<string, ModelData>;
const CORNERS = cornersJson as Record<string, number[][]>;
const MAP_NAMES = Object.keys(MODELS);
const CELLS = 128;

/** Independent nearest-floor search over the decoded 128x128 grid. */
function nearestFloorCells(heights: readonly number[], u: number, v: number) {
  let bestDist = Infinity;
  let best: { u: number; v: number; height: number }[] = [];
  for (let i = 0; i < heights.length; i++) {
    const height = heights[i];
    if (Number.isNaN(height)) continue;
    const cu = ((i % CELLS) + 0.5) / CELLS;
    const cv = (Math.floor(i / CELLS) + 0.5) / CELLS;
    const d = Math.hypot(cu - u, cv - v);
    if (d < bestDist - 1e-12) {
      bestDist = d;
      best = [{ u: cu, v: cv, height }];
    } else if (Math.abs(d - bestDist) <= 1e-12) {
      best.push({ u: cu, v: cv, height });
    }
  }
  return best;
}

test("readFloor decodes runs, dots and letters, and every map in models.json is well-formed", () => {
  assert.deepEqual(readFloor({ low: -1, floor: "a2.b3" }), [-1, -1, NaN, -0.75, -0.75, -0.75]);
  assert.deepEqual(readFloor({ low: 2, floor: "azAZ" }), [2, 2 + 25 * 0.25, 2 + 26 * 0.25, 2 + 51 * 0.25]);

  assert.ok(MAP_NAMES.length >= 7);
  for (const name of MAP_NAMES) {
    const m = MODELS[name];
    const heights = readFloor(m);
    assert.equal(heights.length, CELLS * CELLS, `${name}: expected ${CELLS * CELLS} floor cells`);
    assert.equal(m.camera.length, 12, `${name}: expected 12 camera numbers`);
    assert.ok(m.camera.every((n) => Number.isFinite(n)), `${name}: non-finite camera number`);
    assert.equal(m.box.length, 4, `${name}: expected 4 box numbers`);
    const [left, top, right, bottom] = m.box;
    assert.ok(m.box.every((n) => Number.isFinite(n) && n >= 0 && n <= 1), `${name}: box outside [0, 1]`);
    assert.ok(left < right && top < bottom, `${name}: invalid box ${m.box}`);
  }
});

test("project matches every measured corner in model-corners.json within 1", () => {
  for (const name of MAP_NAMES) {
    const rows = CORNERS[name];
    assert.ok(Array.isArray(rows) && rows.length >= 15, `${name}: expected at least 15 corner rows`);
    const { camera } = MODELS[name];
    for (const [u, v, height, x, y] of rows) {
      const p = project(camera, u, v, height);
      assert.ok(
        Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1,
        `${name} (${u}, ${v}, ${height}): got (${p.x}, ${p.y}), measured (${x}, ${y})`,
      );
    }
  }
});

test("unproject inverts project to 1e-9 across every map", () => {
  for (const name of MAP_NAMES) {
    const { camera, low } = MODELS[name];
    for (const h of [low, low + 3.5, low + 9.25]) {
      for (let iu = 0; iu <= 8; iu++) {
        for (let iv = 0; iv <= 8; iv++) {
          const u = 0.05 + (iu / 8) * 0.9;
          const v = 0.05 + (iv / 8) * 0.9;
          const back = unproject(camera, project(camera, u, v, h), h);
          assert.ok(
            Math.abs(back.u - u) < 1e-9 && Math.abs(back.v - v) < 1e-9,
            `${name} (${u}, ${v}, ${h}): got (${back.u}, ${back.v})`,
          );
        }
      }
    }
  }
});

test("at projects floor cells, snaps non-floor and out-of-bounds points to the nearest floor, and isFloor matches", () => {
  for (const name of MAP_NAMES) {
    const m = MODELS[name];
    const heights = readFloor(m);
    const ground = modelOf(name)!;
    assert.ok(ground && ground.isFloor);

    // On cells with floor: at(u, v) is project(camera, u, v, height), tested off-center too.
    let floorChecked = 0;
    let emptyChecked = 0;
    for (let row = 3; row < CELLS; row += 11) {
      for (let col = 5; col < CELLS; col += 13) {
        const h = heights[row * CELLS + col];
        const u = (col + 0.37) / CELLS;
        const v = (row + 0.61) / CELLS;
        const got = ground.at(u, v);
        if (!Number.isNaN(h)) {
          const want = project(m.camera, u, v, h);
          assert.ok(
            Math.abs(got.x - want.x) < 1e-12 && Math.abs(got.y - want.y) < 1e-12,
            `${name} floor (${u}, ${v}): got (${got.x}, ${got.y}), want (${want.x}, ${want.y})`,
          );
          floorChecked++;
        } else {
          const candidates = nearestFloorCells(heights, u, v).map((c) => project(m.camera, c.u, c.v, c.height));
          assert.ok(
            candidates.some((w) => Math.abs(got.x - w.x) < 1e-12 && Math.abs(got.y - w.y) < 1e-12),
            `${name} non-floor (${u}, ${v}): got (${got.x}, ${got.y})`,
          );
          emptyChecked++;
        }
      }
    }
    assert.ok(floorChecked > 10 && emptyChecked > 10, `${name}: checked ${floorChecked} floor and ${emptyChecked} empty cells`);

    // Places outside the map (below 0, at 1, or above 1) snap to the nearest floor cell.
    for (const [u, v] of [
      [-0.2, 0.5],
      [0.5, -0.2],
      [-0.3, -0.3],
      [1, 0.5],
      [0.5, 1],
      [1, 1],
      [1.25, 0.4],
      [0.4, 1.25],
    ]) {
      const got = ground.at(u, v);
      const candidates = nearestFloorCells(heights, u, v).map((c) => project(m.camera, c.u, c.v, c.height));
      assert.ok(
        candidates.some((w) => Math.abs(got.x - w.x) < 1e-12 && Math.abs(got.y - w.y) < 1e-12),
        `${name} outside (${u}, ${v}): got (${got.x}, ${got.y})`,
      );
      assert.equal(ground.isFloor(got), true, `${name} outside (${u}, ${v}) not on floor`);
    }

    // isFloor(at(u, v)) is true for a grid of places all over the map, inside the cells and exactly on their edges.
    for (let iu = 0; iu <= 16; iu++) {
      for (let iv = 0; iv <= 16; iv++) {
        for (const [u, v] of [
          [(iu + 0.37) / 16, (iv + 0.61) / 16],
          [iu / 16, iv / 16],
        ]) {
          assert.equal(ground.isFloor(ground.at(u, v)), true, `${name} grid (${u}, ${v}) not on floor`);
        }
      }
    }

    // isFloor is false at the four corners of the picture (100 wide, 100 * tall high).
    for (const corner of [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 100 * ground.tall },
      { x: 100, y: 100 * ground.tall },
    ]) {
      assert.equal(ground.isFloor(corner), false, `${name} corner (${corner.x}, ${corner.y}) should not be floor`);
    }
  }
});

test("sites match models.json on floor, and modelOf handles unknown names and caches results", () => {
  for (const name of MAP_NAMES) {
    const ground = modelOf(name)!;
    const wantLetters = Object.keys(MODELS[name].sites).sort();
    assert.ok(ground.sites);
    assert.deepEqual(
      ground.sites.map((s) => s.letter).sort(),
      wantLetters,
      `${name}: site letters differ`,
    );
    assert.deepEqual(wantLetters, name === "haven" || name === "lotus" ? ["A", "B", "C"] : ["A", "B"], `${name}: not the sites of this map`);
    assert.equal(hasModel(name), true);
    for (const s of ground.sites) {
      assert.equal(ground.isFloor!(s), true, `${name}: site ${s.letter} is not on floor`);
    }
  }

  for (const other of ["pearl", "", "toString", "__proto__"]) {
    assert.equal(modelOf(other), null);
    assert.equal(hasModel(other), false);
  }
  assert.equal(modelOf("lotus"), modelOf("lotus"));
});

test("every invented habit on a map with a model has all marks visible and on floor", () => {
  let seen = 0;
  for (const { files } of madeUp()) {
    const habits: {
      player: { id: string };
      map: string;
      side: string;
      ability: { key: string };
      area: string;
      window: { index: number };
      spot: { u: number; v: number };
    }[] = files["reminder_candidates.json"]?.candidates ?? [];
    for (const h of habits) {
      const ground = modelOf(h.map);
      if (!ground) continue;
      const key = [h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|");
      const mates: [number, number][] = files["match_path.json"].crowd[key]?.example?.mates ?? [];
      const input: MarkInput = {
        ...ground,
        foot: ground.at(h.spot.u, h.spot.v),
        place: h.area,
        others: mates.map(([u, v]) => ground.at(u, v)),
        sites: ground.sites!,
      };
      const out = layMarks(input);
      assert.deepEqual(hidden(input, out), [], `${h.map} ${h.area}`);
      assert.equal(ground.isFloor!(out.foot), true, `${h.map} ${h.area}: foot not on floor`);
      for (const p of out.others) {
        assert.equal(ground.isFloor!(p), true, `${h.map} ${h.area}: piece not on floor`);
      }
      seen++;
    }
  }
  assert.ok(seen > 20, `expected >20 habits on models, saw ${seen}`);
});

function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test("3,000 random layouts on the models keep feet and pieces on floor and hide next to nothing", () => {
  const next = numbers(20310829);
  const places = ["Mid", "A Main", "B Garage", "A Restaurant", "Attacker Spawn"];
  const cellsByMap = MAP_NAMES.map((name) => {
    const heights = readFloor(MODELS[name]);
    const cells: { u: number; v: number }[] = [];
    for (let i = 0; i < heights.length; i++) {
      if (!Number.isNaN(heights[i])) cells.push({ u: ((i % CELLS) + 0.5) / CELLS, v: (Math.floor(i / CELLS) + 0.5) / CELLS });
    }
    return { name, ground: modelOf(name)!, cells };
  });

  let bad = 0;
  for (let n = 0; n < 3000; n++) {
    const { name, ground, cells } = cellsByMap[n % cellsByMap.length];
    const footCell = cells[Math.floor(next() * cells.length)];
    const nearCells = cells.filter((c) => Math.hypot(c.u - footCell.u, c.v - footCell.v) <= 0.14);
    const count = Math.floor(next() * 5); // 0 to 4 others
    const others = Array.from({ length: count }, () => {
      const pool = next() < 0.5 && nearCells.length > 0 ? nearCells : cells;
      const c = pool[Math.floor(next() * pool.length)];
      return ground.at(c.u, c.v);
    });
    const input: MarkInput = {
      ...ground,
      foot: ground.at(footCell.u, footCell.v),
      place: places[Math.floor(next() * places.length)],
      others,
      sites: ground.sites!,
    };
    const out = layMarks(input);
    assert.equal(ground.isFloor!(out.foot), true, `${name} layout ${n}: foot not on floor`);
    for (const p of out.others) {
      assert.equal(ground.isFloor!(p), true, `${name} layout ${n}: piece not on floor`);
    }
    if (hidden(input, out).length) bad++;
  }
  assert.ok(bad <= 3, `${bad} of 3000 layouts on models hide something`);
});

test("several players on a map: of 1,600 random groups of up to three next to none hides anybody, and larger ones seldom", () => {
  const next = numbers(20310829);
  const names = ["ash", "Birch", "cedar", "Juniperberry", "OAK", "Zelkova", "x"];
  const flatSites = [{ letter: "A", x: 28, y: 22 }, { letter: "B", x: 70, y: 74 }];
  const grounds = [...MAP_NAMES.map((name) => modelOf(name)!), FLAT];
  const within = (v: number) => Math.min(0.97, Math.max(0.03, v));
  const trial = (count: number, size: number) => {
    let bad = 0;
    for (let n = 0; n < count; n++) {
      const ground = grounds[n % grounds.length];
      const [u, v] = [0.15 + 0.7 * next(), 0.15 + 0.7 * next()];
      const spread = n % 2 ? 0.08 : 0.4; // close together, or anywhere on the map
      const people = Array.from({ length: size }, () => ({ foot: ground.at(within(u + spread * (2 * next() - 1)), within(v + spread * (2 * next() - 1))), name: names[Math.floor(next() * names.length)] }));
      const input: FacesInput = { ...ground, k: ground.k * LARGER, sites: ground.sites ?? flatSites, people };
      const out = layFaces(input);
      assert.deepEqual(out.people.map((p) => p.foot), people.map((p) => p.foot));
      if (hiddenFaces(input, out).length) bad++;
    }
    return bad;
  };
  const few = trial(800, 2) + trial(800, 3);
  assert.ok(few <= 3, `${few} of 1600 groups hide somebody`);
  const many = trial(160, 5);
  assert.ok(many <= 16, `${many} of 160 groups of five hide somebody`);
});

test("after the match everybody on the invented maps can be seen", () => {
  let maps = 0;
  for (const { entry, files } of madeUp()) {
    const after = readAfter(files["match_outcome.json"], files["reminder_outcome.json"], entry.series, entry.us.id, entry.them.id);
    const look = lookBack(after, files["match_prep.json"], readMatchPath(files["match_path.json"], entry.series), readHabits(files["reminder_candidates.json"], entry.series), "Cloud9", "them");
    for (const { map, marks } of afterMaps(look?.judged ?? [])) {
      const ground = modelOf(map) ?? FLAT;
      const input: FacesInput = { ...ground, k: ground.k * LARGER, sites: ground.sites ?? [], people: marks.map(({ habit: h }) => ({ foot: ground.at(h.spot!.u, h.spot!.v), name: h.player.name })) };
      assert.deepEqual(hiddenFaces(input, layFaces(input)), [], `${entry.series} ${map}`);
      maps++;
    }
  }
  assert.ok(maps > 10);
});

test("the site no longer draws any map from a model: hasModel is false and modelOf is null for every map", async () => {
  const site = await import("../src/path/models.ts");
  for (const name of Object.keys(modelsJson)) {
    assert.equal(site.hasModel(name), false, name);
    assert.equal(site.modelOf(name), null, name);
  }
});
