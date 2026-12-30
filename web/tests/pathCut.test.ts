// Small map windows around the player (src/path/cut.ts): closeCut, wideCut, and cutStyle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeCut, cutStyle, wideCut } from "../src/path/cut.ts";
import { layAlone, type Point, type Site } from "../src/path/marks.ts";
import { FLAT, readFloor, type Ground, type ModelData } from "../src/path/models.ts";
import { modelOf } from "./model-fixture.ts";
import modelsJson from "../src/path/models.json" with { type: "json" };

const MODELS = modelsJson as Record<string, ModelData>;
const MAP_NAMES = Object.keys(MODELS);
const CELLS = 128;

// Independent geometry constants (k = 1, percent of picture width).
const FACE_R = 3.9 + 0.35;
const FOOT_W = 1.55;
const FOOT_H = 1.3;
const LETTER_W = 2.6;
const LETTER_UP = 6.9;
const LETTER_DOWN = 0.6;
const WIDE_RATIO = 3 / 5;
const WIDEST_ZOOM = 1.7;

const FLAT_SITES: Site[] = [
  { letter: "A", x: 74, y: 26 },
  { letter: "B", x: 48, y: 52 },
  { letter: "C", x: 18, y: 32 },
];

function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

type Rect = [left: number, top: number, right: number, bottom: number];

function playerRect(foot: Point, face: { right: number; up: number }): Rect {
  const cx = foot.x + face.right;
  const cy = foot.y - face.up;
  return [
    Math.min(foot.x - FOOT_W, cx - FACE_R),
    Math.min(foot.y - FOOT_H, cy - FACE_R),
    Math.max(foot.x + FOOT_W, cx + FACE_R),
    Math.max(foot.y + FOOT_H, cy + FACE_R),
  ];
}

function letterRect(s: Point): Rect {
  return [s.x - LETTER_W, s.y - LETTER_UP, s.x + LETTER_W, s.y + LETTER_DOWN];
}

function windowRect(g: Ground, cut: { z: number; x: number; y: number }, aspectHeightOverWidth: number): Rect {
  const cx = cut.x * 100;
  const cy = cut.y * 100 * g.tall;
  const hw = 50 / cut.z;
  const hh = (50 * aspectHeightOverWidth) / cut.z;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

function contains(outer: Rect, inner: Rect, eps = 1e-6): boolean {
  return (
    inner[0] >= outer[0] - eps &&
    inner[1] >= outer[1] - eps &&
    inner[2] <= outer[2] + eps &&
    inner[3] <= outer[3] + eps
  );
}

test("cutStyle formats zoom and 4-decimal center coordinates", () => {
  const c = closeCut(FLAT, { x: 50, y: 60 });
  const sty = cutStyle(c);
  assert.equal(sty["--z"], "5");
  assert.equal(sty["--x"], "0.5000");
  // Foot at y=60, face top 48.05, foot bottom 61.3 -> middle y = 54.675 (IEEE-754 0.5467499999999999 -> "0.5467")
  assert.equal(sty["--y"], "0.5467");
  assert.deepEqual(Object.keys(sty), ["--z", "--x", "--y"]);
});

test("3,000 random floor places across all seven models and the flat map fit cleanly in closeCut and wideCut", () => {
  assert.equal(MAP_NAMES.length, 7);
  const next = numbers(20310901);

  const grounds: { name: string; ground: Ground; sites: Site[]; sampleFoot: () => Point }[] = [
    ...MAP_NAMES.map((name) => {
      const ground = modelOf(name)!;
      const heights = readFloor(MODELS[name]);
      const cells: { u: number; v: number }[] = [];
      for (let i = 0; i < heights.length; i++) {
        if (!Number.isNaN(heights[i])) {
          cells.push({ u: ((i % CELLS) + 0.5) / CELLS, v: (Math.floor(i / CELLS) + 0.5) / CELLS });
        }
      }
      return {
        name,
        ground,
        sites: ground.sites!,
        sampleFoot: () => {
          const c = cells[Math.floor(next() * cells.length)];
          return ground.at(c.u, c.v);
        },
      };
    }),
    {
      name: "flat",
      ground: FLAT,
      sites: FLAT_SITES,
      sampleFoot: () => ({ x: 8 + 84 * next(), y: 15 + 75 * next() }),
    },
  ];

  const areas = ["A Lobby", "B Main", "C Site", "Mid", null];
  let ownAreaChecked = 0;
  let ownAreaIncluded = 0;

  for (let n = 0; n < 3000; n++) {
    const { name, ground, sites, sampleFoot } = grounds[n % grounds.length];
    const foot = sampleFoot();
    const area = areas[Math.floor(next() * areas.length)];

    // closeCut: no site letters, whole player (face, stalk, foot) inside the square window.
    const close = closeCut(ground, foot);
    assert.deepEqual(close.sites, [], `${name} #${n}: closeCut must have no site letters`);
    const closeWin = windowRect(ground, close, 1);
    const closePlayer = playerRect(close.foot, close.face);
    assert.equal(
      contains(closeWin, closePlayer),
      true,
      `${name} #${n}: player leaves closeCut window`,
    );

    // wideCut: whole player inside, every returned site letter completely inside.
    const wide = wideCut(ground, foot, area, sites);
    const wideWin = windowRect(ground, wide, WIDE_RATIO);
    const widePlayer = playerRect(wide.foot, wide.face);
    assert.equal(
      contains(wideWin, widePlayer),
      true,
      `${name} #${n}: player leaves wideCut window`,
    );
    for (const s of wide.sites) {
      assert.equal(
        contains(wideWin, letterRect(s)),
        true,
        `${name} #${n}: site ${s.letter} leaves wideCut window`,
      );
    }

    // Whenever some zoom in the list (at least the widest, 1.7) can hold the area's own site letter beside the player,
    // that letter must appear in wide.sites.
    const ownLetter = area && /^[A-C] /.test(area) ? area[0] : null;
    if (ownLetter) {
      const placed = layAlone({ ...ground, k: 1, foot, sites }).sites;
      const target = placed.find((s) => s.letter === ownLetter);
      if (target) {
        ownAreaChecked++;
        const lr = letterRect(target);
        const spanW = Math.max(widePlayer[2] + 1, lr[2] + 0.5) - Math.min(widePlayer[0] - 1, lr[0] - 0.5);
        const spanH = Math.max(widePlayer[3] + 1, lr[3] + 0.5) - Math.min(widePlayer[1] - 1, lr[1] - 0.5);
        if (spanW <= 100 / WIDEST_ZOOM && spanH <= (100 * WIDE_RATIO) / WIDEST_ZOOM) {
          ownAreaIncluded++;
          assert.equal(
            wide.sites.some((s) => s.letter === ownLetter),
            true,
            `${name} #${n} (${area}): site ${ownLetter} fits at zoom ${WIDEST_ZOOM} but was missing`,
          );
        }
      }
    }
  }

  assert.ok(ownAreaChecked > 500 && ownAreaIncluded > 200, `expected many area-letter checks, got ${ownAreaIncluded}/${ownAreaChecked}`);
});
