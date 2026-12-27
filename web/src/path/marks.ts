// Where the marks stand on a picture of a map, so that none of them hides another: the player to watch (a face on a
// stalk, with the name of the place), the other four (grey pieces) and the site letters. Pure, so it can be tested.
//
// Everything is in percent of the picture's width, downwards too; `h` is how far down marks may stand, in the same unit
// (100 for the flat map). `k` is how large the marks are drawn, and path.css draws them with the same number (--k). The
// answer does not depend on the window: the label is planned as wide as it is on a phone, where its letters are largest
// compared with the picture. On a model of a map (models.ts) everybody stands on floor that can be seen.

export interface Point {
  x: number;
  y: number;
}
export interface Site extends Point {
  letter: string;
}
export interface MarkInput {
  h: number;
  k: number;
  /** Where the player stands. */
  foot: Point;
  /** The name on the label: "A Lobby". */
  place: string;
  others: readonly Point[];
  sites: readonly Site[];
  /** How far to the left and to the right marks may go. Left out: the whole picture, 0 to 100. */
  sides?: readonly [left: number, right: number];
  /** The label's font size on a small phone. Left out: that of the flat map. */
  font?: number;
  /** On a model: is there free floor to be seen at this point? Left out: everywhere, as on the flat map. */
  isFloor?: (p: Point) => boolean;
}
export type LabelSide = "below" | "left" | "right";
export interface MarkLayout {
  foot: Point;
  /** The middle of the face from the foot, to the right and upwards; the stalk's length up to the face, and its lean in degrees. */
  face: { right: number; up: number; stalk: number; lean: number };
  label: LabelSide;
  others: Point[];
  sites: Site[];
}

// Sizes at k = 1.
const FACE_R = 3.9;
const RING = 0.35;
const UP = 7.7; // the middle of the face above the foot
const FOOT = { w: 1.55, h: 1.3 };
const PIECE = { w: 1.45, up: 4.6, down: 0.3 };
const LETTER = { w: 2.6, up: 6.9, down: 0.6 };
/** The label's font size in percent of the picture on the smallest phone: 11 px on 324 px (path.css: max(2.5cqw, 11px)). */
const FONT = 3.4;
const EDGE = 1;
/** The face may stand out over the upper edge by this much: there is air above the picture. */
const TOP = -2;
/** The part of a piece that the face or its label may cover: the piece can still be seen. */
const COVER = 0.12;

export type Box = [left: number, top: number, right: number, bottom: number];
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
const pieceBox = (p: Point, k: number): Box => [p.x - PIECE.w * k, p.y - PIECE.up * k, p.x + PIECE.w * k, p.y + PIECE.down * k];
/** The room a site letter takes. */
export const letterBox = (p: Point, k: number): Box => [p.x - LETTER.w * k, p.y - LETTER.up * k, p.x + LETTER.w * k, p.y + LETTER.down * k];
const footBox = (p: Point, k: number): Box => [p.x - FOOT.w * k, p.y - FOOT.h * k, p.x + FOOT.w * k, p.y + FOOT.h * k];

/** Room the label takes. */
const labelSize = (place: string, font = FONT) => ({ w: place.length * 0.58 * font + 1.3 * font, h: 1.4 * font });

function faceBoxes({ foot, place, k, font }: Pick<MarkInput, "foot" | "place" | "k" | "font">, right: number, up: number, side: LabelSide): { face: Box; label: Box } {
  const r = (FACE_R + RING) * k;
  const cx = foot.x + right;
  const cy = foot.y - up;
  const l = labelSize(place, font);
  const label: Box =
    side === "below"
      ? [foot.x - l.w / 2, foot.y + 2 * k, foot.x + l.w / 2, foot.y + 2 * k + l.h]
      : side === "right"
        ? [cx + r, cy - l.h / 2, cx + r + l.w, cy + l.h / 2]
        : [cx - r - l.w, cy - l.h / 2, cx - r, cy + l.h / 2];
  return { face: [cx - r, cy - r, cx + r, cy + r], label };
}

/** Does the stalk run through this box? */
function stalkThrough(foot: Point, right: number, up: number, b: Box): boolean {
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const x = foot.x + right * t;
    const y = foot.y - up * t;
    if (x > b[0] + 0.3 && x < b[2] - 0.3 && y > b[1] && y < b[3]) return true;
  }
  return false;
}

/** How far a box leaves the room for marks. */
const outside = (b: Box, { h, sides: [left, right] = [0, 100] }: Pick<MarkInput, "h" | "sides">, top = 0) =>
  Math.max(0, left + EDGE - b[0]) + Math.max(0, b[2] - (right - EDGE)) + Math.max(0, top - b[1]) + Math.max(0, b[3] - h);

/** Points around `p`, nearest first, itself included. */
function around(p: Point, radii: readonly number[]): Point[] {
  const out: Point[] = [p];
  for (const r of radii) for (let i = 0; i < 16; i++) out.push({ x: p.x + r * Math.cos((i * Math.PI) / 8), y: p.y + r * Math.sin((i * Math.PI) / 8) });
  return out;
}

/** Players who stood together stand side by side, so that all four can be counted; nobody stands on the player's foot. */
function apart(input: MarkInput): Point[] {
  const { foot, others, k, isFloor = () => true } = input;
  const done: Point[] = [];
  // The far ones are for narrow ways, where walls and the others leave no room nearby.
  const radii = [0.7, 1.4, 2.1, 2.8, 3.5, 4.2, 4.9, 5.6, 6.3, 7].map((r) => r * k);
  for (const p of others) {
    const fits = (q: Point) =>
      isFloor(q) &&
      outside(pieceBox(q, k), input) === 0 &&
      done.every((d) => Math.abs(d.x - q.x) >= 1.7 * k || Math.abs(d.y - q.y) >= 2.4 * k) &&
      overlap(pieceBox(q, k), footBox(foot, k)) <= 0.2 * area(footBox(foot, k));
    done.push(around(p, radii).find(fits) ?? p);
  }
  return done;
}

/** The letters: at their site, else at the nearest free place around it; on a model on the floor there, if it has room. */
function placeSites(input: Omit<MarkInput, "place" | "others">, right: number, up: number, marks: readonly Box[]): Site[] {
  const { k, foot, sites, isFloor = () => true } = input;
  const taken = [...marks];
  const radii = Array.from({ length: 14 }, (_, i) => (1.5 + i * 1.25) * k);
  return sites.map((s) => {
    const free = (q: Point) => {
      const b = letterBox(q, k);
      return outside(b, input) === 0 && !taken.some((t) => overlap(b, t) > 0) && !stalkThrough(foot, right, up, b);
    };
    const places = around(s, radii).filter(free);
    const q = places.find(isFloor) ?? places[0] ?? s;
    taken.push(letterBox(q, k));
    return { letter: s.letter, x: q.x, y: q.y };
  });
}

/** The face `right` and `up` from the foot, with the stalk that holds it. */
const faceAt = (right: number, up: number, k: number): MarkLayout["face"] => ({
  right,
  up,
  stalk: Math.hypot(right, up) - (FACE_R - 0.3) * k,
  lean: (Math.atan2(right, up) * 180) / Math.PI,
});

export function layMarks(input: MarkInput): MarkLayout {
  const { k, foot, sites } = input;
  const others = apart(input);
  const pieces = others.map((p) => pieceBox(p, k));
  const homes = sites.map((s) => letterBox(s, k));

  // The face and its label: straight up with the label below when that hides nothing, else the smallest step aside.
  let best: { cost: number; right: number; up: number; side: LabelSide; clear: boolean } | null = null;
  const look = (aside: readonly number[], lifts: readonly number[]) => {
    for (const side of ["below", "left", "right"] as const) {
      for (const right of aside.map((v) => v * k)) {
        for (const lift of lifts) {
          const up = (UP + lift) * k;
          // Lower than usual (a foot near the upper edge) only beside the foot, so that a piece of the stalk stays in sight.
          if (lift < 0 && Math.hypot(right, up) < (FACE_R + 2.4) * k) continue;
          const { face, label } = faceBoxes(input, right, up, side);
          const cut = outside(face, input, TOP) + outside(label, input);
          const over = pieces.map((b) => overlap(face, b) + overlap(label, b));
          const onFoot = overlap(label, footBox(foot, k));
          const onFace = side === "below" ? overlap(face, label) : 0;
          const cost =
            pieces.reduce((a, b, i) => a + 4 * over[i] + (stalkThrough(foot, right, up, b) ? 2.2 : 0), 0) +
            homes.reduce((a, b) => a + 1.2 * (overlap(face, b) + overlap(label, b)), 0) +
            8 * onFoot +
            (cut > 0 ? 3 + 8 * cut : 0) +
            4 * onFace +
            (side === "below" ? 0 : 1.2) +
            (Math.abs(right) * 0.35 + Math.abs(lift * k) * 0.3) / k;
          if (best && cost >= best.cost - 1e-9) continue;
          best = { cost, right, up, side, clear: cut <= 0.01 && onFoot === 0 && onFace === 0 && over.every((o, i) => o <= COVER * area(pieces[i])) };
        }
      }
    }
    return best!;
  };
  const near = look([0, -2.5, 2.5, -5, 5, -7.5, 7.5], [0, 1.75, 3.5, 5.25, 7, -1.75, -3.5, -5.25, -7, -8.75, -10.5]);
  // Close to the upper edge, with others around, that is not enough: then the face may also hang below the foot.
  const { right, up, side } = near.clear ? near : look([0, -5, 5, -7.5, 7.5, -10, 10, -12.5, 12.5], [-7, -8.75, -10.5, -12.25, -14, -15.75, -17.5, -19.25, -21]);
  const { face, label } = faceBoxes(input, right, up, side);

  return {
    foot,
    face: faceAt(right, up, k),
    label: side,
    others,
    sites: placeSites(input, right, up, [face, label, footBox(foot, k), ...pieces]),
  };
}

/** The player alone, for the small pictures (cut.ts): the face straight above the foot, no label and nobody else, and
 *  the letters make room for it. `mark` is the room the player takes. */
export function layAlone(input: Omit<MarkInput, "place" | "others" | "font">): Pick<MarkLayout, "face" | "sites"> & { mark: Box } {
  const { foot, k } = input;
  const up = UP * k;
  const r = (FACE_R + RING) * k;
  const face: Box = [foot.x - r, foot.y - up - r, foot.x + r, foot.y - up + r];
  return {
    face: faceAt(0, up, k),
    sites: placeSites(input, 0, up, [face, footBox(foot, k)]),
    mark: [face[0], face[1], face[2], foot.y + FOOT.h * k],
  };
}

/** What still hides something in a layout, in words; empty when every mark can be seen. */
export function hidden(input: MarkInput, out: MarkLayout): string[] {
  const { k } = input;
  const { face, label } = faceBoxes({ ...input, foot: out.foot }, out.face.right, out.face.up, out.label);
  const bad: string[] = [];
  const pieces = out.others.map((p) => pieceBox(p, k));
  const letters = out.sites.map((s) => letterBox(s, k));
  pieces.forEach((b, i) => {
    if (overlap(face, b) + overlap(label, b) > COVER * area(b)) bad.push(`the face or its label over piece ${i + 1}`);
    if (overlap(footBox(out.foot, k), b) > 0.25 * area(footBox(out.foot, k))) bad.push(`piece ${i + 1} over the foot`);
    pieces.slice(i + 1).forEach((c, j) => {
      if (overlap(b, c) > 0.55 * area(b)) bad.push(`piece ${i + 1} and piece ${i + j + 2} on the same place`);
    });
  });
  letters.forEach((b, i) => {
    if ([face, label, footBox(out.foot, k), ...pieces, ...letters.slice(i + 1)].some((t) => overlap(b, t) > 0.02 * area(b))) bad.push(`the letter ${out.sites[i].letter} is not free`);
    if (outside(b, input) > 0.01) bad.push(`the letter ${out.sites[i].letter} is outside the picture`);
  });
  if (overlap(label, footBox(out.foot, k)) > 0) bad.push("the label over the foot");
  if (out.label === "below" && overlap(label, face) > 0) bad.push("the label over the face");
  if (outside(face, input, TOP) + outside(label, input) > 0.01) bad.push("the face or its label is cut at the edge");
  if (input.isFloor && !out.others.every(input.isFloor)) bad.push("a piece does not stand on floor that can be seen");
  if (input.isFloor && !input.isFloor(out.foot)) bad.push("the player does not stand on floor that can be seen");
  return bad;
}
