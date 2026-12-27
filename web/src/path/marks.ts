// Where the marks stand on a picture of a map, so that none of them hides another: the player to watch (a face on a
// stalk, with the name of the place), the other four (grey pieces) and the site letters. After the match (layFaces)
// several players stand on one map, each with a name and a check or a cross. Pure, so it can be tested.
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

/** Where a face is from its foot: the stalk runs from one to the other. */
interface Stalk {
  foot: Point;
  right: number;
  up: number;
}

/** The letters: at their site, else at the nearest free place around it; on a model on the floor there, if it has room. */
function placeSites(input: Pick<MarkInput, "h" | "k" | "sides" | "sites" | "isFloor">, stalks: readonly Stalk[], marks: readonly Box[]): Site[] {
  const { k, sites, isFloor = () => true } = input;
  const taken = [...marks];
  const radii = Array.from({ length: 14 }, (_, i) => (1.5 + i * 1.25) * k);
  return sites.map((s) => {
    const free = (q: Point) => {
      const b = letterBox(q, k);
      return outside(b, input) === 0 && !taken.some((t) => overlap(b, t) > 0) && !stalks.some((s) => stalkThrough(s.foot, s.right, s.up, b));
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
    sites: placeSites(input, [{ foot, right, up }], [face, label, footBox(foot, k), ...pieces]),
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
    sites: placeSites(input, [{ foot, right: 0, up }], [face, footBox(foot, k)]),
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

/** The name of a room and where its middle stands on the picture. */
export interface Named extends Point {
  text: string;
}

const named = ({ text, x, y }: Named, font: number): Box => {
  const [w, h] = [(text.length * 0.58 + 0.5) * font, 1.25 * font];
  return [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
};

/** The names of the other rooms, for the picture of the whole map: each at its place, in the order given, and left out where it
 *  would touch a mark or a name that is already there. `font`: the size of the letters in percent of the picture's width. */
export function layNames(input: MarkInput, out: MarkLayout, names: readonly Named[], font: number): Named[] {
  const { k } = input;
  const { face, label } = faceBoxes({ ...input, foot: out.foot }, out.face.right, out.face.up, out.label);
  const taken = [face, label, footBox(out.foot, k), ...out.others.map((p) => pieceBox(p, k)), ...out.sites.map((s) => letterBox(s, k))];
  return names.filter((n) => {
    const b = named(n, font);
    if (n.text === input.place || outside(b, input) > 0 || taken.some((t) => overlap(b, t) > 0)) return false;
    return taken.push(b);
  });
}

// ---- several players on one map

/** Somebody on the map after the match: where they stand and the name on their label. */
export interface Somebody {
  foot: Point;
  name: string;
}
export interface FacesInput extends Pick<MarkInput, "h" | "k" | "sites" | "sides" | "font" | "isFloor"> {
  people: readonly Somebody[];
}
export interface FaceLayout extends Pick<MarkLayout, "foot" | "face"> {
  label: "left" | "right";
}

/** The check or the cross: a circle on the lower right of the face, this far from its middle (path.css: .mark__sign). */
const SIGN = { from: 0.7, to: 5.1 };
/** Side by side on a small computer three maps are narrower than one map on a phone, so their labels are planned wider. */
const WIDER = 1.1;
/** How much larger than one player alone everybody is drawn there: the `k` for layFaces is the ground's times this. */
export const LARGER = 1.1;

interface Pose extends Stalk {
  label: "left" | "right";
  /** The face, its sign and its label. */
  boxes: Box[];
  /** What it costs, whatever the others do. */
  cost: number;
  /** Nothing of it lies outside or on anybody's foot. */
  clear: boolean;
}

function poseOf(input: FacesInput, { foot, name }: Somebody, right: number, up: number, label: "left" | "right", homes: readonly Box[], feet: readonly Box[]): Pose {
  const { k, font = FONT } = input;
  const { face, label: name_ } = faceBoxes({ foot, place: name, k, font: font * WIDER }, right, up, label);
  const cx = foot.x + right;
  const cy = foot.y - up;
  const sign: Box = [cx + SIGN.from * k, cy + SIGN.from * k, cx + SIGN.to * k, cy + SIGN.to * k];
  const boxes = [face, sign, name_];
  const cut = outside(face, input, TOP) + outside(sign, input, TOP) + outside(name_, input);
  const onFeet = boxes.reduce((a, m) => a + feet.reduce((x, f) => x + overlap(m, f), 0), 0);
  const cost =
    homes.reduce((a, b) => a + 1.2 * boxes.reduce((x, m) => x + overlap(m, b), 0), 0) +
    (onFeet > 0 ? 6 + 4 * onFeet : 0) +
    (cut > 0 ? 6 + 8 * cut : 0) +
    (Math.abs(right) * 0.35 + Math.abs(up - UP * k) * 0.3) / k;
  return { foot, right, up, label, boxes, cost, clear: cut <= 0.01 && onFeet === 0 };
}

/** How much two players hide of each other. */
function clash(a: Pose, b: Pose): number {
  let cost = 0;
  for (const x of a.boxes) {
    for (const y of b.boxes) {
      const o = overlap(x, y);
      if (o > 0) cost += 6 + 4 * o;
    }
    if (stalkThrough(b.foot, b.right, b.up, x)) cost += 3;
  }
  for (const y of b.boxes) if (stalkThrough(a.foot, a.right, a.up, y)) cost += 3;
  return cost;
}

/** The faces so that everybody can be seen: each straight above its foot when there is room, else the smallest step aside. */
function pose(input: FacesInput, aside: readonly number[], lifts: readonly number[], keep: number): { poses: Pose[]; clear: boolean } {
  const { people, k } = input;
  const homes = input.sites.map((s) => letterBox(s, k));
  const feet = people.map((p) => footBox(p.foot, k));
  const choices = people.map((p) =>
    aside.flatMap((right) =>
      lifts.flatMap((lift) =>
        // Lower than usual only beside the foot, so that a piece of the stalk stays in sight.
        lift < 0 && Math.hypot(right, UP + lift) < FACE_R + 2.4
          ? []
          : (["right", "left"] as const).map((label) => poseOf(input, p, right * k, (UP + lift) * k, label, homes, feet)),
      ),
    ),
  );

  // One player after the other, from the top of the map down. The best beginnings are kept (`keep`), since the best
  // place for the first may leave none for the last.
  const down = people.map((_, i) => i).sort((a, b) => people[a].foot.y - people[b].foot.y || a - b);
  let best: { cost: number; poses: Pose[] }[] = [{ cost: 0, poses: [] }];
  for (const i of down) {
    const next: typeof best = [];
    let most = Infinity;
    for (const { cost, poses } of best) {
      for (const c of choices[i]) {
        let sum = cost + c.cost;
        for (let j = 0; j < poses.length && sum < most; j++) sum += clash(c, poses[j]);
        if (sum >= most) continue;
        next.push({ cost: sum, poses: [...poses, c] });
        if (next.length < 2 * keep) continue;
        next.sort((a, b) => a.cost - b.cost).length = keep;
        most = next[keep - 1].cost;
      }
    }
    best = next.sort((a, b) => a.cost - b.cost).slice(0, keep);
  }
  const { poses } = best[0];
  return {
    poses: people.map((_, i) => poses[down.indexOf(i)]),
    clear: poses.every((p, i) => p.clear && poses.slice(i + 1).every((q) => clash(p, q) === 0)),
  };
}

/** Several players on one map, in the order of `people`: none hides another, and the letters make room for all. */
export function layFaces(input: FacesInput): { people: FaceLayout[]; sites: Site[] } {
  const { k } = input;
  const near = pose(input, [0, -2.5, 2.5, -5, 5, -7.5, 7.5, -10, 10], [0, 1.75, 3.5, 5.25, 7, -1.75, -3.5, -5.25], 40);
  // Close to an edge, or close together, that is not enough: then a face may stand further away or hang below its foot.
  const { poses } = near.clear ? near : pose(input, [0, -2.5, 2.5, -5, 5, -7.5, 7.5, -10, 10, -12.5, 12.5, -15, 15], [0, 1.75, 3.5, 5.25, 7, 8.75, 10.5, 12.25, 14, -1.75, -3.5, -5.25, -7, -8.75, -10.5, -12.25, -14, -15.75, -17.5], 150);
  return {
    people: poses.map((p) => ({ foot: p.foot, face: faceAt(p.right, p.up, k), label: p.label })),
    sites: placeSites(input, poses, poses.flatMap((p) => [...p.boxes, footBox(p.foot, k)])),
  };
}

/** What still hides something when several players are on the map, in words; empty when everybody can be seen. */
export function hiddenFaces(input: FacesInput, out: ReturnType<typeof layFaces>): string[] {
  const { k, isFloor } = input;
  const bad: string[] = [];
  const parts = ["face", "sign", "name"];
  const feet = out.people.map((p) => footBox(p.foot, k));
  const poses = out.people.map((p, i) => poseOf(input, { foot: p.foot, name: input.people[i].name }, p.face.right, p.face.up, p.label, [], []));
  poses.forEach((p, i) => {
    if (outside(p.boxes[0], input, TOP) + outside(p.boxes[1], input, TOP) + outside(p.boxes[2], input) > 0.01) bad.push(`player ${i + 1} is cut at the edge`);
    if (isFloor && !isFloor(p.foot)) bad.push(`player ${i + 1} does not stand on floor that can be seen`);
    p.boxes.forEach((b, x) => {
      poses.forEach((q, j) => {
        if (overlap(b, feet[j]) > 0) bad.push(`the ${parts[x]} of player ${i + 1} over the foot of player ${j + 1}`);
        if (j > i) q.boxes.forEach((c, y) => overlap(b, c) > 0 && bad.push(`the ${parts[x]} of player ${i + 1} and the ${parts[y]} of player ${j + 1}`));
      });
    });
  });
  const taken = [...poses.flatMap((p) => p.boxes), ...feet];
  const letters = out.sites.map((s) => letterBox(s, k));
  letters.forEach((b, i) => {
    if ([...taken, ...letters.slice(i + 1)].some((t) => overlap(b, t) > 0.02 * area(b))) bad.push(`the letter ${out.sites[i].letter} is not free`);
    if (outside(b, input) > 0.01) bad.push(`the letter ${out.sites[i].letter} is outside the picture`);
  });
  return bad;
}
