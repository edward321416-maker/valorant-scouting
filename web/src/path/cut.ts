// A window on the picture of a map around the player to watch: the small pictures on the sheet and on a player's phone.
// Pure, so it can be tested. path.css (.cut) draws it from the numbers of `cutStyle`. The marks have the size they have on
// the whole picture (k = 1, marks.ts), so a closer window shows them larger.
import { layAlone, letterBox, type Box, type MarkLayout, type Point, type Site } from "./marks.ts";
import type { Ground } from "./models.ts";

export interface Cut {
  /** How many times wider the whole picture is than the window. */
  z: number;
  /** The middle of the window on the picture: 0 to 1 from its left and from its top. */
  x: number;
  y: number;
  foot: Point;
  face: MarkLayout["face"];
  /** The site letters that are completely in the window. */
  sites: Site[];
}

/** On the sheet: a square, close to the player. */
const CLOSE = 5;
/** On a phone: 5 wide and 3 high (path.css, .cut--wide), as close as a site letter in it allows. */
const WIDE = 3 / 5;
const ZOOMS = [2.6, 2.4, 2.2, 2, 1.85, 1.7];
/** Air around the player and around a letter. */
const AIR = { mark: 1, letter: 0.5 };

const grow = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
const both = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const middle = (b: Box): Point => ({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });
const place = (g: Ground, z: number, p: Point) => ({ z, x: p.x / 100, y: p.y / (100 * g.tall) });

/** The place itself and the player on it, without letters. */
export function closeCut(ground: Ground, foot: Point): Cut {
  const { face, mark } = layAlone({ ...ground, k: 1, foot, sites: [] });
  return { ...place(ground, CLOSE, middle(mark)), foot, face, sites: [] };
}

/**
 * The place with a site letter that says where on the map it is: the letter in the area's name ("C Lobby") first, else
 * the nearest one. Without one near enough the player stands in the middle.
 */
export function wideCut(ground: Ground, foot: Point, area: string | null, sites: readonly Site[]): Cut {
  const { face, mark, sites: placed } = layAlone({ ...ground, k: 1, foot, sites });
  const own = /^[A-C](?= )/.exec(area ?? "")?.[0];
  const far = (s: Site) => (s.letter === own ? 0 : 1000) + Math.hypot(s.x - foot.x, s.y - foot.y);
  const player = grow(mark, AIR.mark);
  const room = (s: Site) => grow(letterBox(s, 1), AIR.letter);

  let [z, center] = [ZOOMS[0], middle(player)];
  search: for (const s of [...placed].sort((a, b) => far(a) - far(b)).slice(0, 2)) {
    const all = both(player, room(s));
    for (const t of ZOOMS) {
      if (all[2] - all[0] > 100 / t || all[3] - all[1] > (100 * WIDE) / t) continue;
      [z, center] = [t, middle(all)];
      break search;
    }
  }
  const [w, h] = [50 / z, (50 * WIDE) / z];
  const inside = (b: Box) => b[0] >= center.x - w - 1e-9 && b[2] <= center.x + w + 1e-9 && b[1] >= center.y - h - 1e-9 && b[3] <= center.y + h + 1e-9;
  return { ...place(ground, z, center), foot, face, sites: placed.filter((s) => inside(room(s))) };
}

/** What path.css wants to know about a window. */
export const cutStyle = ({ z, x, y }: Cut): Record<"--z" | "--x" | "--y", string> => ({ "--z": String(z), "--x": x.toFixed(4), "--y": y.toFixed(4) });
