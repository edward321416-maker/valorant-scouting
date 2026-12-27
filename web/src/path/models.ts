// What the marks of marks.ts stand on: our own picture of the map (public/models/<map>.webp) or, for a map without one,
// the flat minimap. For a picture this says where a place of the minimap is on it and where free floor can be seen.
// models.json is written together with the pictures (public/models/README.md says how). Pure, so it can be tested.
import type { MarkInput, Point, Site } from "./marks.ts";
import data from "./models.json" with { type: "json" };

export interface ModelData {
  /** Three rows of four numbers. A place on the minimap (u, v from 0 to 1), its height in metres and 1 give x, y and w;
   *  x / w and y / w is the place on the picture, 0 to 1 from the top left. */
  camera: number[];
  /** The part of the picture the island takes: left, top, right, bottom (0 to 1). Around it is air and its shadow. */
  box: number[];
  /** The middle of each plant zone on the minimap. */
  sites: Record<string, number[]>;
  /** The height of "a" in `floor`, in metres. */
  low: number;
  /** The free floor that can be seen: 128 x 128 cells of the minimap, row by row. A dot is a cell without any; a letter is
   *  its height, a to z and then A to Z, each 0.25 m above the one before; a number behind it repeats the cell. */
  floor: string;
}

/** The ground the marks stand on; the first part is what `layMarks` wants to know about it. */
export interface Ground extends Pick<MarkInput, "h" | "k" | "sides" | "font" | "isFloor"> {
  /** Where somebody at this place of the minimap stands on the picture, in percent of its width. On a model a place that a
   *  wall or a roof hides moves to the nearest free floor that can be seen. */
  at(u: number, v: number): Point;
  /** Where the site letters belong on a model; null on the flat map, where they come from valorant-api.com. */
  sites: Site[] | null;
  /** The picture's height as a part of its width. */
  tall: number;
  /** `box` of a model, for path.css; null on the flat map. */
  box: readonly number[] | null;
}

export const FLAT: Ground = { h: 100, k: 1.28, at: (u, v) => ({ x: u * 100, y: v * 100 }), sites: null, tall: 1, box: null };

/** The pictures are 10 wide and 7 high. */
const TALL = 0.7;
const CELLS = 128;
const STEP = 0.25;
const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The height of every cell, row by row; NaN without free floor in view. */
export function readFloor({ low, floor }: Pick<ModelData, "low" | "floor">): number[] {
  const out: number[] = [];
  for (const [, letter, times] of floor.matchAll(/([a-zA-Z.])(\d*)/g)) {
    const height = letter === "." ? NaN : low + STEP * LETTERS.indexOf(letter);
    for (let i = 0; i < Number(times || 1); i++) out.push(height);
  }
  return out;
}

/** A place in space on the picture, in percent of the picture's width. `tall`: the picture's height as a part of its width. */
export function project(camera: readonly number[], u: number, v: number, height: number, tall = TALL): Point {
  const row = (i: number) => camera[i] * u + camera[i + 1] * v + camera[i + 2] * height + camera[i + 3];
  return { x: (100 * row(0)) / row(8), y: (100 * tall * row(4)) / row(8) };
}

/** The other way round: the place of the minimap at a point of the picture, if the ground there has this height. */
export function unproject(m: readonly number[], p: Point, height: number, tall = TALL): { u: number; v: number } {
  // x / w = X and y / w = Y are two equations for u and v: a u + b v = c and d u + e v = f.
  const X = p.x / 100;
  const Y = p.y / (100 * tall);
  const w = m[10] * height + m[11];
  const [a, b, c] = [m[0] - X * m[8], m[1] - X * m[9], X * w - m[2] * height - m[3]];
  const [d, e, f] = [m[4] - Y * m[8], m[5] - Y * m[9], Y * w - m[6] * height - m[7]];
  const det = a * e - b * d;
  return { u: (c * e - b * f) / det, v: (a * f - c * d) / det };
}

export function readModel({ camera, box, sites, ...cells }: ModelData): Ground {
  const heights = readFloor(cells);
  const heightAt = (u: number, v: number) => (u >= 0 && u < 1 && v >= 0 && v < 1 ? heights[Math.floor(v * CELLS) * CELLS + Math.floor(u * CELLS)] : NaN);
  const middle = (i: number) => ({ u: ((i % CELLS) + 0.5) / CELLS, v: (Math.floor(i / CELLS) + 0.5) / CELLS });
  const seen = heights.flatMap((height, i) => (Number.isNaN(height) ? [] : [{ height, ...middle(i) }]));
  const storeys = [...new Set(seen.map((c) => c.height))];

  const at = (u: number, v: number): Point => {
    const own = heightAt(u, v);
    if (!Number.isNaN(own)) return project(camera, u, v, own);
    let near = seen[0];
    for (const c of seen) if (Math.hypot(c.u - u, c.v - v) < Math.hypot(near.u - u, near.v - v)) near = c;
    return project(camera, near.u, near.v, near.height);
  };

  const [left, , right, bottom] = box;
  return {
    // Marks may stand out over the island a little, but never into the air that lies outside the window.
    h: 100 * TALL * bottom + 1,
    sides: [100 * left - 1, 100 * right + 2.5],
    k: 1,
    // 11 px on the smallest phone, where the island is 324 px wide; on a computer 2 (path.css).
    font: Math.max(2, 3.4 * (right - left)),
    isFloor: (p) =>
      storeys.some((height) => {
        const { u, v } = unproject(camera, p, height);
        // A place on the edge between two cells belongs to the second one, also after the way there and back.
        return heightAt(u + 1e-9, v + 1e-9) === height;
      }),
    at,
    sites: Object.entries(sites).map(([letter, [u, v]]) => ({ letter, ...at(u, v) })),
    tall: TALL,
    box,
  };
}

/** Is there a picture of our own of this map ("lotus")? */
export const hasModel = (map: string): boolean => Object.hasOwn(data, map);

const read = new Map<string, Ground>();

/** The model of a map, or null while there is no picture of it. */
export function modelOf(map: string): Ground | null {
  const found = read.get(map);
  if (found) return found;
  if (!hasModel(map)) return null;
  const model = readModel(data[map as keyof typeof data]);
  read.set(map, model);
  return model;
}
