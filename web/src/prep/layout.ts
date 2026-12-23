// Label placement for the minimap: every label stays inside the frame and never covers another label, a marker
// or a fixed obstacle (site letters). Greedy: labels are placed in priority order, each at the nearest free spot
// on rings around its marker; a label away from its marker gets a leader line. Pure, so it can be tested.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Mark {
  id: string;
  x: number; // marker center, px
  y: number;
  r: number; // marker radius, px
  label: { w: number; h: number } | null; // null: unlabelled marker (still an obstacle)
}
export interface Placed {
  box: Box;
  leader: boolean;
  /** true only when no free spot existed; the page then reports it (it should never happen). */
  forced: boolean;
}

const RINGS = [0, 8, 18, 30, 44, 60, 80, 104, 132, 164, 200, 240, 290];
// Right and left first (labels read best beside a marker), then the diagonals, then above and below.
const ANGLES = [0, 180, 330, 30, 210, 150, 300, 60, 240, 120, 270, 90, 345, 15, 195, 165];

export const overlaps = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

const markBox = (m: Mark): Box => ({ x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r });

/** Does the segment from p to q pass through the circle (c, r)? */
function segHitsCircle(px: number, py: number, qx: number, qy: number, cx: number, cy: number, r: number) {
  const dx = qx - px;
  const dy = qy - py;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((cx - px) * dx + (cy - py) * dy) / len2));
  const x = px + t * dx - cx;
  const y = py + t * dy - cy;
  return x * x + y * y < r * r;
}

export function placeLabels(size: number, marks: Mark[], obstacles: Box[] = [], pad = 3, gap = 2): Record<string, Placed> {
  const fixed = [...marks.map(markBox), ...obstacles];
  const placed: Box[] = [];
  const out: Record<string, Placed> = {};
  for (const m of marks) {
    if (!m.label) continue;
    const { w, h } = m.label;
    let best: { box: Box; cost: number; d: number } | null = null;
    for (const d of RINGS) {
      for (let k = 0; k < ANGLES.length; k++) {
        const a = (ANGLES[k] * Math.PI) / 180;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const ax = m.x + cos * (m.r + 3 + d);
        const ay = m.y + sin * (m.r + 3 + d);
        const box = { x: ax - (w * (1 - cos)) / 2, y: ay - (h * (1 - sin)) / 2, w, h };
        if (box.x < pad || box.y < pad || box.x + w > size - pad || box.y + h > size - pad) continue;
        if (fixed.some((f) => overlaps(box, f, gap)) || placed.some((p) => overlaps(box, p, gap))) continue;
        let cost = d + k * 0.5;
        if (d > 0) {
          // a leader line through another marker is confusing: avoid it when there is a choice
          const cx = box.x + w / 2;
          const cy = box.y + h / 2;
          if (marks.some((o) => o !== m && segHitsCircle(m.x, m.y, cx, cy, o.x, o.y, o.r + 2))) cost += 40;
        }
        if (!best || cost < best.cost) best = { box, cost, d };
      }
      if (best && best.cost < d + 40) break; // nothing on a farther ring can be cheaper
    }
    if (best) {
      placed.push(best.box);
      out[m.id] = { box: best.box, leader: best.d > 0, forced: false };
    } else {
      const box = { x: Math.min(Math.max(pad, m.x + m.r + 3), size - pad - w), y: Math.min(Math.max(pad, m.y - h / 2), size - pad - h), w, h };
      placed.push(box);
      out[m.id] = { box, leader: false, forced: true };
    }
  }
  return out;
}

/** Nearest point of a box to (x, y): where a leader line ends. */
export function nearestOnBox(b: Box, x: number, y: number) {
  return { x: Math.max(b.x, Math.min(x, b.x + b.w)), y: Math.max(b.y, Math.min(y, b.y + b.h)) };
}

/** The box a site letter takes on the map (the same as MapView's obstacle for labels). */
export const siteBox = (s: { u: number; v: number }, size: number): Box => ({ x: s.u * size - 12, y: s.v * size - 14, w: 24, h: 28 });

/**
 * A tag of `w` x `h` for every site ("Spike 5"): below its letter when there is room, else above, beside or a little
 * farther away; always inside the frame and never over a site letter, a `fixed` box (the open marker) or another tag.
 * `forced` only when no free spot existed (the page's layout check reports it; it should never happen).
 */
export function placeSiteTags(size: number, sites: { letter: string; u: number; v: number }[], fixed: Box[], w: number, h: number, pad = 2, gap = 4) {
  const letters = sites.map((s) => siteBox(s, size));
  const placed: { letter: string; box: Box; forced: boolean }[] = [];
  for (const s of sites) {
    const cx = s.u * size;
    const cy = s.v * size;
    const spots: [number, number][] = [];
    for (const d of [0, 10, 22, 36, 52, 70]) {
      spots.push(
        [cx - w / 2, cy + 14 + gap + d], // below
        [cx - w / 2, cy - 14 - gap - h - d], // above
        [cx + 12 + gap + d, cy - h / 2], // right
        [cx - 12 - gap - w - d, cy - h / 2], // left
        [cx + 12 + gap + d, cy + 14 + gap + d - h / 2], // below right
        [cx - 12 - gap - w - d, cy + 14 + gap + d - h / 2], // below left
        [cx + 12 + gap + d, cy - 14 - gap - d - h / 2], // above right
        [cx - 12 - gap - w - d, cy - 14 - gap - d - h / 2], // above left
      );
    }
    const others = [...letters, ...fixed, ...placed.map((p) => p.box)];
    let box: Box | null = null;
    for (const [x, y] of spots) {
      const b = { x, y, w, h };
      if (x < pad || y < pad || x + w > size - pad || y + h > size - pad) continue;
      if (others.some((o) => overlaps(b, o, gap))) continue;
      box = b;
      break;
    }
    placed.push(box ? { letter: s.letter, box, forced: false } : { letter: s.letter, box: { x: Math.min(Math.max(pad, cx - w / 2), size - pad - w), y: Math.min(Math.max(pad, cy + 16), size - pad - h), w, h }, forced: true });
  }
  return placed;
}

/**
 * Site letters clear of the `fixed` boxes (the open marker): a letter under a marker moves just beside it, the nearest
 * free spot inside the frame. Letters that cover nothing stay where they are. `moved` says which ones moved.
 */
export function lettersClearOf<S extends { letter: string; u: number; v: number }>(size: number, sites: S[], fixed: Box[], pad = 2, gap = 3): (S & { moved: boolean })[] {
  const out: (S & { moved: boolean })[] = [];
  for (const s of sites) {
    const free = (u: number, v: number) => {
      const b = siteBox({ u, v }, size);
      return b.x >= pad && b.y >= pad && b.x + b.w <= size - pad && b.y + b.h <= size - pad && !fixed.some((f) => overlaps(b, f, gap)) && !out.some((o) => overlaps(b, siteBox(o, size), gap));
    };
    if (free(s.u, s.v)) {
      out.push({ ...s, moved: false });
      continue;
    }
    let best: { u: number; v: number; d: number } | null = null;
    for (let d = 4; d <= 120 && !best; d += 4)
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const u = s.u + (Math.cos(a) * d) / size;
        const v = s.v + (Math.sin(a) * d) / size;
        if (free(u, v) && (!best || d < best.d)) best = { u, v, d };
      }
    out.push(best ? { ...s, u: best.u, v: best.v, moved: true } : { ...s, moved: false });
  }
  return out;
}
