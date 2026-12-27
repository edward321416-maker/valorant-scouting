// The close-up of a habit: the thirty metres around the player's spot, one dot per round, the face on a stalk, the names
// of the rooms, a small plan of the whole map and one line that says what a dot is. This file decides where all of that
// stands, so that nothing hides anything else and the name of the player's own room can always be read.
// Everything is in pixels of the window it is shown in (CloseUp.tsx measures it). Pure, so it can be tested.
import type { Box, Named, Point } from "./marks.ts";
import { project, readFloor, unproject } from "./models.ts";

/** A place on the minimap, 0 to 1. */
export interface Spot {
  u: number;
  v: number;
}

/** One map of public/models/areas.json. */
export interface RoomsData {
  /** How many metres wide the whole minimap is. */
  metres: number;
  names: string[];
  /** For each room a place in it where its name can stand. */
  at: number[][];
  /** Which room each of the 256 x 256 cells belongs to: a room, how many cells, the next room, how many cells, ... */
  runs: number[];
}

/** public/models/close/<map>.json. A map without a picture of our own has only `low` and `floor`. */
export interface CloseData {
  /** As in models.json, for the picture close/<map>.webp. */
  camera?: number[];
  low: number;
  /** The height of the floor in 256 x 256 cells, written like `floor` in models.json, but also where a wall hides it. */
  floor: string;
  /** What one can stand on: the height of its top, then the corners x, y, x, y, ... in 1/1024 of the minimap. */
  boxes?: number[][];
  /** The letters painted on the floor of the plant sites: u, v and their height in metres. */
  letters?: Record<string, number[]>;
  /** Where the names stand on the picture of the whole map, in the order of `names` in areas.json: u, v and the height there. */
  names?: number[][];
}

const CELLS = 256;
/** The minimap itself, seen straight from above. */
const PLAN = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1];
/** Our pictures are 10 wide and 7 high, the minimap is square. */
const TALL = 0.7;

export interface CloseMap {
  metres: number;
  names: readonly string[];
  at: readonly Spot[];
  /** Where the names stand on the picture of the whole map. */
  labels: readonly (Spot & { height: number })[];
  camera: readonly number[];
  /** The picture's height as a part of its width. */
  tall: number;
  /** There is a picture of our own; otherwise the minimap is shown. */
  own: boolean;
  letters: readonly (Spot & { letter: string; size: number })[];
  /** Which room a place belongs to; -1 off the map. */
  roomAt(u: number, v: number): number;
  isFloor(u: number, v: number): boolean;
  /** How high somebody at this place stands: on the floor, on the box there, or on the floor nearest to it. */
  heightAt(u: number, v: number): number;
  /** Every cell with floor. */
  cells: readonly (Spot & { room: number; height: number })[];
}

const within = (outline: readonly number[], x: number, y: number): boolean => {
  let inside = false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [outline[i], outline[i + 1], outline[j], outline[j + 1]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};

export function readClose(rooms: RoomsData, close: CloseData): CloseMap {
  const room = new Uint8Array(CELLS * CELLS);
  let end = 0;
  for (let i = 0; i < rooms.runs.length; i += 2) room.fill(rooms.runs[i], end, (end += rooms.runs[i + 1]));
  const floor = readFloor(close);
  const boxes = (close.boxes ?? []).map(([top, ...outline]) => ({ top, outline }));
  const cell = (u: number, v: number) => (u >= 0 && u < 1 && v >= 0 && v < 1 ? Math.floor(v * CELLS) * CELLS + Math.floor(u * CELLS) : -1);
  const cells = floor.flatMap((height, i) =>
    Number.isNaN(height) ? [] : [{ u: ((i % CELLS) + 0.5) / CELLS, v: (Math.floor(i / CELLS) + 0.5) / CELLS, room: room[i], height }],
  );
  const isFloor = (u: number, v: number) => !Number.isNaN(floor[cell(u, v)] ?? NaN);
  const floorAt = (u: number, v: number) => {
    if (isFloor(u, v)) return floor[cell(u, v)];
    let near = cells[0];
    for (const c of cells) if (Math.hypot(c.u - u, c.v - v) < Math.hypot(near.u - u, near.v - v)) near = c;
    return near.height;
  };
  return {
    metres: rooms.metres,
    names: rooms.names,
    at: rooms.at.map(([u, v]) => ({ u, v })),
    labels: (close.names ?? rooms.at).map(([u, v, height = 0]) => ({ u, v, height })),
    camera: close.camera ?? PLAN,
    tall: close.camera ? TALL : 1,
    own: close.camera !== undefined,
    letters: Object.entries(close.letters ?? {}).map(([letter, [u, v, size]]) => ({ letter, u, v, size })),
    roomAt: (u, v) => room[cell(u, v)] ?? -1,
    isFloor,
    heightAt: (u, v) => Math.max(floorAt(u, v), ...boxes.filter((b) => within(b.outline, u * 1024, v * 1024)).map((b) => b.top)),
    cells,
  };
}

/** The names of the rooms on the picture of the whole map, in percent of its width: the plant sites first, then the larger rooms. */
export function roomNames(map: CloseMap): Named[] {
  const size = map.names.map((name, room) => (/ Site$/.test(name) ? Infinity : map.cells.filter((c) => c.room === room).length));
  const order = map.names.map((_, room) => room).sort((a, b) => (size[a] === size[b] ? a - b : size[b] - size[a]));
  return order.map((room) => ({ text: map.names[room], ...project(map.camera, map.labels[room].u, map.labels[room].v, map.labels[room].height, map.tall) }));
}

export interface CloseInput {
  /** The window the close-up is shown in, and the size of its letters (1em), in pixels. */
  w: number;
  h: number;
  em: number;
  map: CloseMap;
  /** The room of the habit: "A Lobby". */
  place: string;
  /** Where the face stands. */
  pin: Spot;
  /** One place for every round; none in older data. */
  rounds: readonly Spot[];
}

export interface CloseName extends Point {
  text: string;
  /** The room of the habit. */
  own: boolean;
}

export interface CloseLayout {
  /** The picture: its upper left corner and its size. It is larger than the window and always fills it. */
  pic: Point & { w: number; h: number };
  /** How wide a dot is. */
  dot: number;
  dots: Point[];
  /** Where the stalk starts, the middle of the face with its half width, and the stalk's length and lean in degrees. */
  foot: Point;
  face: Point & { r: number };
  stalk: { long: number; lean: number };
  /** The middle of each name, and the size of their letters. */
  names: CloseName[];
  font: number;
  /** The small plan of the whole map with a line of words under it, and the corners of this window on the map (0 to 1). */
  plan: Box;
  frame: Spot[];
  /** The line that says what a dot is; null without dots. */
  line: Box | null;
}

// How large things are, in em (path.css draws the line and the names with the same letters).
const FACE = 2.25; // half the face, its border and ring included
const STALKS = [4.6, 5.4, 6.4, 7.6];
const FAR = [9, 10.5, 12];
const GAP = 0.7; // from the edge of the window
const LINE = [11.5, 2.1]; // "One dot per round" on its card
/** Under the plan stands where it leads. */
const WORDS = 1.55;
/** Half the width of one letter of a name (Geist at weight 700), in sizes of the letters. */
const LETTER = 0.29;

const hit = (a: Box, b: Box, gap = 0) => a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;
const around = (p: Point, rx: number, ry = rx): Box => [p.x - rx, p.y - ry, p.x + rx, p.y + ry];
/** The room a name takes; the player's own room is written on a label. */
const nameBox = (text: string, p: Point, font: number, own = false): Box => around(p, (text.length * LETTER + (own ? 0.65 : 0.2)) * font, (own ? 0.85 : 0.62) * font);

/** Sizes that follow from the window alone. */
function sizes({ w, em }: Pick<CloseInput, "w" | "em">) {
  const small = w < 32 * em;
  return { small, font: (small ? 0.95 : 1.08) * em, side: (small ? 7.2 : 12.6) * em, gap: GAP * em };
}

/** Where the pin stands in the window (0 to 1), and how much more of the map is shown than usual. */
interface View {
  x: number;
  y: number;
  wide: number;
}
const VIEWS: readonly View[] = [1, 1.25, 1.5].flatMap((wide) =>
  [[0.47, 0.52], [0.36, 0.42], [0.6, 0.42], [0.36, 0.62], [0.6, 0.62]].map(([x, y]) => ({ x, y, wide })),
);

/** The picture's place: the pin where `view` wants it, thirty metres across, wider only when dots stand far apart. */
function placePicture({ w, h, em, map, pin, rounds }: CloseInput, view: View) {
  const at = (s: Spot, height: number) => {
    const p = project(map.camera, s.u, s.v, height, map.tall);
    return { x: p.x / 100, y: p.y / 100 }; // both in widths of the picture
  };
  const height = map.heightAt(pin.u, pin.v);
  const foot = at(pin, height);
  const five = 5 / map.metres;
  const long = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const perMetre =
    Math.max(
      long(at({ u: pin.u + five, v: pin.v }, height), at({ u: pin.u - five, v: pin.v }, height)),
      long(at({ u: pin.u, v: pin.v + five }, height), at({ u: pin.u, v: pin.v - five }, height)),
    ) / 10;
  const all = [foot, ...rounds.map((s) => at(s, map.heightAt(s.u, s.v)))];
  const x = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x))];
  const y = [Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
  const rim = 1.6 * em;
  // A sharp picture has up to thirty pixels per metre; on a large screen a little more of the map is better than a blur.
  const metres = view.wide * Math.min(44, Math.max(28, w / 30));
  const width = Math.max(
    w,
    h / map.tall,
    Math.min(w / metres / perMetre, (w - 2 * rim) / Math.max(x[1] - x[0], 1e-9), (h - 2 * rim) / Math.max(y[1] - y[0], 1e-9)),
  );
  /** One direction: the pin where it should be, then every dot inside, then no empty edge. */
  const start = (size: number, want: number, [least, most]: number[], full: number) =>
    Math.max(size - full, Math.min(0, Math.min(size - rim - most * width, Math.max(rim - least * width, want))));
  const left = start(w, view.x * w - foot.x * width, x, width);
  const top = start(h, view.y * h - foot.y * width, y, width * map.tall);
  return {
    pic: { x: left, y: top, w: width, h: width * map.tall },
    perMetre: perMetre * width,
    height,
    /** A place of the minimap in the window. */
    see: (s: Spot, z = map.heightAt(s.u, s.v)): Point => {
      const p = at(s, z);
      return { x: left + p.x * width, y: top + p.y * width };
    },
    /** The place of the minimap at a point of the window, if the ground there has this height. */
    back: (p: Point, z: number): Spot => unproject(map.camera, { x: (100 * (p.x - left)) / width, y: (100 * (p.y - top)) / width }, z, map.tall),
  };
}

/** The first of these corners where a thing of this size covers no dot and nothing else; if there is none, the best one. */
function seat(input: Pick<CloseInput, "w" | "h">, [bw, bh]: [number, number], gap: number, corners: readonly string[], dots: readonly Box[], taken: readonly Box[]): Box {
  const { w, h } = input;
  const boxes = corners.map((c): Box => {
    const x = c.includes("right") ? w - gap - bw : gap;
    const y = c.includes("bottom") ? h - gap - bh : gap;
    return [x, y, x + bw, y + bh];
  });
  const cost = (b: Box) => dots.filter((d) => hit(b, d, 2)).length + 99 * taken.filter((t) => hit(b, t, gap / 2)).length;
  return boxes.reduce((best, b) => (cost(b) < cost(best) ? b : best));
}

/** The close-up from the first view in which nothing is hidden; if there is none, from the best one. */
export function layClose(input: CloseInput): CloseLayout {
  let best: CloseLayout | null = null;
  let least = Infinity;
  for (const view of VIEWS) {
    const out = layView(input, view);
    // A dot can still be partly covered when its centre is outside the face.
    const touchesFace = out.dots.some((p) => Math.hypot(p.x - out.face.x, p.y - out.face.y) < out.face.r + out.dot / 2);
    const bad = 2 * hiddenClose(input, out).length + Number(touchesFace);
    if (!bad) return out;
    if (bad < least) [best, least] = [out, bad];
  }
  return best!;
}

function layView(input: CloseInput, view: View): CloseLayout {
  const { w, h, em, map, place, pin, rounds } = input;
  const { small, font, side, gap } = sizes(input);
  const { pic, perMetre, height, see, back } = placePicture(input, view);
  const dot = Math.max(small ? 7 : 9, 0.55 * perMetre);
  const foot = see(pin, height);
  const dots = rounds.map((s) => see(s));
  const points = [foot, ...dots].map((p) => around(p, dot / 2 + 2));

  const plan = seat(input, [side, side + WORDS * em], gap, ["bottom right", "top right", "bottom left", "top left"], points, []);
  const line = dots.length ? seat(input, [LINE[0] * em, LINE[1] * em], gap, ["bottom left", "top left", "top right", "bottom right"], points, [plan]) : null;
  const fixed = line ? [plan, line] : [plan];

  const own = map.names.indexOf(place);
  const r = FACE * em;

  // What can be seen of each room.
  const seen = map.names.map((): (Point & Spot & { height: number })[] => []);
  for (const c of map.cells) {
    const p = see(c, c.height);
    if (p.x > 0 && p.x < w && p.y > 0 && p.y < h) seen[c.room].push({ ...p, u: c.u, v: c.v, height: c.height });
  }
  const names: CloseName[] = [];
  const inside = (b: Box) => b[0] >= 0.5 * em && b[2] <= w - 0.5 * em && b[1] >= 0.4 * em && b[3] <= h - 0.4 * em;
  const free = (b: Box, taken: readonly Box[]) => inside(b) && !taken.some((t) => hit(b, t, 0.28 * em));
  /** The whole name stands on the floor of its room; `loose`: it may reach over a wall, but not into another room. */
  const inRoom = (room: number, b: Box, z: number, loose: boolean) =>
    [[b[0], (b[1] + b[3]) / 2], [b[2], (b[1] + b[3]) / 2], [(b[0] + b[2]) / 2, b[1]], [(b[0] + b[2]) / 2, b[3]]].every(([x, y]) => {
      const s = back({ x, y }, z);
      return map.isFloor(s.u, s.v) ? map.roomAt(s.u, s.v) === room : loose;
    });
  /** Where the name of a room stands: in its middle, else as near to that as it fits. */
  const placeOf = (room: number, taken: readonly Box[], fits: (b: Box, z: number) => boolean): Point | null => {
    const boxAt = (p: Point) => nameBox(map.names[room], p, font, room === own);
    const cells = seen[room];
    if (!cells.length) return null;
    const home = see(map.at[room]);
    const mean = (of: (c: Point) => number) => cells.reduce((sum, c) => sum + of(c), 0) / cells.length;
    const want = inside(boxAt(home)) ? home : { x: mean((c) => c.x), y: mean((c) => c.y) };
    let best: Point | null = null;
    let far = Infinity;
    for (const c of cells) {
      const d = Math.hypot(c.x - want.x, c.y - want.y);
      if (d >= far) continue;
      const b = boxAt(c);
      if (!free(b, taken) || !fits(b, c.height)) continue;
      best = { x: c.x, y: c.y };
      far = d;
    }
    return best;
  };

  const findPlace = (room: number, taken: readonly Box[]) =>
    placeOf(room, taken, (b, z) => inRoom(room, b, z, false)) ?? placeOf(room, taken, (b, z) => inRoom(room, b, z, true));

  // The player's own room comes first and is always named, if need be beside it.
  if (own >= 0) {
    const blocked = [...fixed, ...points];
    const p = findPlace(own, blocked) ?? placeOf(own, blocked, () => true) ?? beside(input, foot, font, blocked, inside);
    if (p) names.push({ text: place, ...p, own: true });
  }
  const written = () => names.map((n) => nameBox(n.text, n, font, n.own));

  // The face: over the floor of the same room, off the dots, the names and the letters of the sites.
  const letters = map.letters.map((l) => around(see(l), 0.42 * l.size * perMetre));
  const look = (stalks: readonly number[]) => {
    let best = { cost: Infinity, x: 0, y: 0, lean: 0, long: 0 };
    for (let lean = -180; lean < 180; lean += 7.5) {
      for (const long of stalks) {
        const a = (lean * Math.PI) / 180;
        const p = { x: foot.x + Math.sin(a) * long * em, y: foot.y - Math.cos(a) * long * em };
        const b = around(p, r);
        let cost = Math.abs(lean) * 0.006 + (long - STALKS[0]) * 0.7;
        for (const [ox, oy] of [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
          const s = back({ x: p.x + ox * r, y: p.y + oy * r }, height);
          if (map.roomAt(s.u, s.v) !== own || !map.isFloor(s.u, s.v)) cost += 3;
        }
        for (const t of [...fixed, ...written()]) if (hit(b, t, 0.3 * em)) cost += 40;
        for (const n of written()) if (crosses(foot, p, n)) cost += 40;
        for (const d of dots) if (Math.hypot(d.x - p.x, d.y - p.y) < r + dot / 2 + 2) cost += 24;
        for (const l of letters) if (hit(b, l)) cost += 5;
        if (b[0] < 4 || b[1] < 4 || b[2] > w - 4 || b[3] > h - 4) cost += 40;
        if (cost < best.cost) best = { cost, ...p, lean, long: long * em };
      }
    }
    return best;
  };
  const near = look(STALKS);
  const face = near.cost < 20 ? near : [near, look(FAR)].reduce((a, b) => (b.cost < a.cost ? b : a));

  // The other rooms, the ones of which most can be seen first.
  const faceBox = around(face, r);
  const stalk = alongStalk(foot, face, 0.3 * em);
  const order = seen.map((c, room) => ({ room, many: c.length })).filter((q) => q.room !== own && q.many > 0);
  order.sort((a, b) => b.many - a.many || a.room - b.room);
  for (const { room } of order) {
    const p = findPlace(room, [...fixed, ...points, ...letters, faceBox, ...stalk, ...written()]);
    if (p) names.push({ text: map.names[room], ...p, own: false });
  }

  return {
    pic,
    dot,
    dots,
    foot,
    face: { x: face.x, y: face.y, r },
    stalk: { long: face.long, lean: face.lean },
    names,
    font,
    plan,
    frame: [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => back({ x, y }, height)),
    line,
  };
}

/** Points along the stalk, as small boxes. */
const alongStalk = (foot: Point, face: Point, half: number): Box[] =>
  [0.15, 0.3, 0.45, 0.6].map((t) => around({ x: foot.x + (face.x - foot.x) * t, y: foot.y + (face.y - foot.y) * t }, half));

/** Does the stalk run through this box? */
const crosses = (foot: Point, face: Point, b: Box) => {
  for (let t = 0.05; t < 1; t += 0.05) {
    const [x, y] = [foot.x + (face.x - foot.x) * t, foot.y + (face.y - foot.y) * t];
    if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return true;
  }
  return false;
};

/** The free place for the name of the player's room that is nearest to the player. */
function beside({ em, place }: CloseInput, foot: Point, font: number, taken: readonly Box[], inside: (b: Box) => boolean): Point | null {
  for (let far = 1.5; far < 40; far += 0.5) {
    for (let i = 0; i < 24; i++) {
      const p = { x: foot.x + Math.cos((i * Math.PI) / 12) * far * em, y: foot.y + Math.sin((i * Math.PI) / 12) * far * em };
      const b = nameBox(place, p, font, true);
      if (inside(b) && !taken.some((t) => hit(b, t, 0.28 * em))) return p;
    }
  }
  return null;
}

/** What still hides something in a close-up, in words; empty when everything can be seen. */
export function hiddenClose(input: CloseInput, out: CloseLayout): string[] {
  const { w, h, em, map, place } = input;
  const bad: string[] = [];
  const window: Box = [0, 0, w, h];
  const cut = (b: Box) => b[0] < window[0] || b[1] < window[1] || b[2] > window[2] || b[3] > window[3];
  const { pic, face, dot, foot, plan, line } = out;
  if (pic.x > 0.01 || pic.y > 0.01 || pic.x + pic.w < w - 0.01 || pic.y + pic.h < h - 0.01) bad.push("the picture does not fill the window");
  const dots = out.dots.map((p) => around(p, dot / 2));
  if (dots.some(cut) || cut(around(foot, dot / 2))) bad.push("a dot is outside the window");
  const over = (what: string, b: Box, gap = 0) => {
    const n = dots.filter((d) => hit(b, d, gap)).length;
    if (n) bad.push(`${what} over ${n} of ${dots.length} dots`);
  };
  over("the plan", plan);
  if (line) over("the line", line);
  if (line && hit(plan, line)) bad.push("the plan over the line");
  const faceBox = around(face, face.r);
  if (cut(faceBox)) bad.push("the face is cut at the edge");
  const under = out.dots.filter((d) => Math.hypot(d.x - face.x, d.y - face.y) < face.r).length;
  if (under) bad.push(`the face over ${under} of ${dots.length} dots`);
  for (const [what, b] of [["the plan", plan], ["the line", line]] as const) if (b && hit(faceBox, b)) bad.push(`the face over ${what}`);
  const names = out.names.map((n) => ({ ...n, box: nameBox(n.text, n, out.font, n.own) }));
  names.forEach((n, i) => {
    if (cut(n.box)) bad.push(`the name ${n.text} is cut at the edge`);
    over(`the name ${n.text}`, n.box);
    if (hit(n.box, plan) || (line && hit(n.box, line))) bad.push(`the name ${n.text} under the plan or the line`);
    if (hit(n.box, faceBox)) bad.push(`the face over the name ${n.text}`);
    if (crosses(foot, face, n.box)) bad.push(`the stalk through the name ${n.text}`);
    names.slice(i + 1).forEach((m) => hit(n.box, m.box) && bad.push(`the names ${n.text} and ${m.text}`));
  });
  if (map.names.includes(place) && !out.names.some((n) => n.own && n.text === place)) bad.push(`the name ${place} is missing`);
  if (em <= 0) bad.push("no size");
  return bad;
}
