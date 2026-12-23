// The printed match sheet: what goes on the paper, in which order and with which numbers. Pure, so it can be tested.
//  - Only live approvals reach the paper: lines come from playerView (the same as a player's page), and a line whose
//    habit is gone or whose numbers changed since it was approved is left out.
//  - Map cards follow the rail (mapGroups); map blocks follow the same order and only chosen maps with lines get one.
//  - On each map, numbers start at 1: side (we defend first), then the header's player order, then the time window.
import { isLive, playerView, type CoachNote } from "../reminders/approval.ts";
import type { Side } from "../types.ts";
import { mapGroups, type GroupPrep, type MapGroup } from "./groups.ts";
import { pickLine } from "./plan.ts";
import { habitId, sameHabit, type HabitLike } from "./noteSync.ts";
import { WINDOW_SETUP } from "./windows.ts";

export interface SheetTeamSide {
  maps: number;
  round_rate: number | null;
}
export interface SheetPrep extends GroupPrep {
  maps: { map: string; class: string; tags: string[]; us: SheetTeamSide; them: SheetTeamSide; veto_this_stage: { them: { vetoes_seen: number; banned: number } } }[];
  orders: GroupPrep["orders"] & { fallback_pick: { map: string } | null };
}

export interface SheetCard {
  map: string;
  /** 1, 2, ... in Practice and Ban, and in Pick when it has two or more maps (as the cards); null elsewhere. */
  rank: number | null;
  us: SheetTeamSide;
  them: SheetTeamSide;
  themBanned: number;
  themVetoes: number;
  /** Only on the first pick map: the map to play if it is banned (the pick line of the maps page). */
  ifBanned: string | null;
}

export interface SheetEntry {
  id: string;
  n: number;
  /** The opponent's side, as in the habit: "attack" means we defend. */
  side: Side;
  player: string;
  text: string;
  opponentPlayer: string;
  agent: string;
  ability: string;
  area: string;
  rounds: number;
  eligible: number;
  windowIndex: number;
  spot: { u: number; v: number } | null;
}

export interface SheetPoint {
  n: number;
  side: Side;
  /** Where the number is drawn, 0..1 of the minimap. */
  u: number;
  v: number;
  /** Where the player really stood. Differs from (u, v) only when the number was moved so that all can be read. */
  at: { u: number; v: number };
}

export interface SheetBlock {
  map: string;
  entries: SheetEntry[];
  points: SheetPoint[];
}

export interface Sheet {
  groups: { group: MapGroup; cards: SheetCard[] }[];
  /** Maps that have at least one live line, in the rail's order (the "Maps on the sheet" choice). */
  withLines: string[];
  blocks: SheetBlock[];
  /**
   * Live approved lines that cannot go on the sheet, so none disappears silently: their map is not one of this
   * match's maps, their Cloud9 player is not in the lineup, or their habit is no longer on the page with the approved
   * numbers. Maps the coach unticked are a choice and are not listed.
   */
  leftOut: { id: string; player: string; map: string; why: "map" | "player" | "habit" }[];
}

/** Map cards in one row of the sheet; more wrap to the next row. */
export const CARDS_PER_ROW = 7;

/** Smallest distance between two numbers, in minimap widths: a number is 13pt (0.18in) on a 1.3in map, plus a small gap. */
export const MIN_GAP = 0.15;
/** How far a number's center stays from the minimap's edge. */
export const EDGE = 0.07;

const RANKED: MapGroup[] = ["practice", "ban"];
const SIDE_ORDER: Side[] = ["attack", "defense"];
// Before the round comes first, then the timed windows in order.
const windowOrder = (i: number) => (i === WINDOW_SETUP ? -1 : i);

export function buildSheet(input: {
  prep: SheetPrep;
  habits: readonly HabitLike[];
  notes: readonly CoachNote[];
  teamId: string;
  players: readonly string[];
  /** Maps the coach keeps on the sheet; null keeps every map with lines. */
  chosen: ReadonlySet<string> | null;
}): Sheet {
  const { prep, habits, notes, teamId, players, chosen } = input;
  const byMap = new Map(prep.maps.map((m) => [m.map, m]));
  const line = pickLine(prep);
  const groups = mapGroups(prep).map((g) => ({
    group: g.group,
    cards: g.maps.flatMap((map, i): SheetCard[] => {
      const m = byMap.get(map);
      if (!m) return [];
      const v = m.veto_this_stage.them;
      return [
        {
          map,
          rank: RANKED.includes(g.group) || (g.group === "pick" && g.maps.length > 1) ? i + 1 : null,
          us: { maps: m.us.maps, round_rate: m.us.round_rate },
          them: { maps: m.them.maps, round_rate: m.them.round_rate },
          themBanned: v.banned,
          themVetoes: v.vetoes_seen,
          ifBanned: g.group === "pick" && i === 0 && line?.pick === map ? line.take : null,
        },
      ];
    }),
  }));

  const habitById = new Map(habits.map((h) => [habitId(h), h]));
  const noteById = new Map(notes.map((n) => [n.id, n]));
  const lines: Omit<SheetEntry, "n">[] = [];
  for (const player of players) {
    for (const r of playerView(notes, { opponentTeamId: teamId, forPlayer: player })) {
      const h = habitById.get(r.id);
      const n = noteById.get(r.id);
      // The habit must still be on the page with the numbers the coach approved.
      if (!h || !n || !sameHabit(n, h, teamId)) continue;
      lines.push({
        id: r.id,
        side: h.side,
        player,
        text: r.text,
        opponentPlayer: h.player.name,
        agent: h.agent,
        ability: h.ability.name,
        area: h.area,
        rounds: h.rounds_seen,
        eligible: h.eligible_rounds,
        windowIndex: h.window.index,
        spot: h.spot ? { u: h.spot.u, v: h.spot.v } : null,
      });
    }
  }

  const order = groups.flatMap((g) => g.cards.map((c) => c.map));
  const onSheet = new Set(lines.filter((l) => order.includes(habitById.get(l.id)!.map)).map((l) => l.id));
  const leftOut = notes
    .filter((n) => n.opponentTeamId === teamId && isLive(n) && !onSheet.has(n.id))
    .map((n) => ({
      id: n.id,
      player: n.forPlayer,
      map: n.map,
      why: !players.includes(n.forPlayer) ? ("player" as const) : !lines.some((l) => l.id === n.id) ? ("habit" as const) : ("map" as const),
    }));
  const withLines = order.filter((map) => lines.some((l) => habitById.get(l.id)!.map === map));
  const blocks = withLines
    .filter((map) => !chosen || chosen.has(map))
    .map((map): SheetBlock => {
      const entries = lines
        .filter((l) => habitById.get(l.id)!.map === map)
        .sort(
          (a, b) =>
            SIDE_ORDER.indexOf(a.side) - SIDE_ORDER.indexOf(b.side) ||
            players.indexOf(a.player) - players.indexOf(b.player) ||
            windowOrder(a.windowIndex) - windowOrder(b.windowIndex) ||
            a.id.localeCompare(b.id),
        )
        .map((l, i) => ({ ...l, n: i + 1 }));
      const placed = spreadPoints(entries.flatMap((e) => (e.spot ? [{ u: e.spot.u, v: e.spot.v }] : [])));
      const withSpot = entries.filter((e) => e.spot);
      return { map, entries, points: withSpot.map((e, i) => ({ n: e.n, side: e.side, u: placed[i].u, v: placed[i].v, at: e.spot! })) };
    });
  return { groups, withLines, blocks, leftOut };
}

/**
 * Move numbers apart until no two are closer than `gap` (in minimap widths), keeping each inside the frame and as
 * near to where the player stood as it can. Points already far enough apart do not move.
 */
export function spreadPoints(pts: readonly { u: number; v: number }[], gap = MIN_GAP, edge = EDGE): { u: number; v: number }[] {
  const clamp = (x: number) => Math.min(1 - edge, Math.max(edge, x));
  const out = pts.map((p) => ({ u: clamp(p.u), v: clamp(p.v) }));
  for (let it = 0; it < 500; it++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        let du = out[j].u - out[i].u;
        let dv = out[j].v - out[i].v;
        let d = Math.hypot(du, dv);
        if (d >= gap - 1e-9) continue;
        if (d < 1e-6) {
          // same spot: split them along a fixed direction so the result does not depend on chance
          const a = (j * 2.399963) % (2 * Math.PI);
          du = Math.cos(a);
          dv = Math.sin(a);
          d = 1;
        }
        const push = (gap - Math.hypot(out[j].u - out[i].u, out[j].v - out[i].v)) / 2 + 1e-4;
        out[i] = { u: clamp(out[i].u - (du / d) * push), v: clamp(out[i].v - (dv / d) * push) };
        out[j] = { u: clamp(out[j].u + (du / d) * push), v: clamp(out[j].v + (dv / d) * push) };
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** The smallest distance between any two points (Infinity for fewer than two). */
export function closest(pts: readonly { u: number; v: number }[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) best = Math.min(best, Math.hypot(pts[i].u - pts[j].u, pts[i].v - pts[j].v));
  return best;
}

/** How far a site letter's center stays from every number's center, in minimap widths (number radius + letter). */
export const LETTER_GAP = 0.13;

/**
 * Site letters that a number would cover move aside, to the nearest free spot around them, so A, B and C always stay
 * readable. A letter nothing covers stays where it is.
 */
export function placeLetters<T extends { u: number; v: number }>(sites: readonly T[], numbers: readonly { u: number; v: number }[], gap = LETTER_GAP): T[] {
  const free = (u: number, v: number) => numbers.every((p) => Math.hypot(p.u - u, p.v - v) >= gap);
  const placed: T[] = [];
  for (const s of sites) {
    let best = { u: s.u, v: s.v };
    if (!free(s.u, s.v)) {
      search: for (const r of [0.06, 0.1, 0.14, 0.18, 0.24, 0.3, 0.38]) {
        for (let k = 0; k < 16; k++) {
          const a = (k * Math.PI) / 8;
          const u = s.u + r * Math.cos(a);
          const v = s.v + r * Math.sin(a);
          if (u < 0.05 || u > 0.95 || v < 0.05 || v > 0.95) continue;
          if (free(u, v) && placed.every((o) => Math.hypot(o.u - u, o.v - v) >= gap * 0.7)) {
            best = { u, v };
            break search;
          }
        }
      }
    }
    placed.push({ ...s, u: best.u, v: best.v });
  }
  return placed;
}

/**
 * One screen-only sentence about the lines that cannot go on the sheet, e.g. "1 approved line is not on this sheet:
 * Xeppaa on Fracture, a map outside this match's pool." Null when there are none.
 */
export function leftOutWords(items: Sheet["leftOut"], mapName: (m: string) => string): string | null {
  if (!items.length) return null;
  const why = { map: "a map outside this match's pool", player: "a player not in the lineup", habit: "a habit no longer on this page" };
  const parts = items.map((x) => `${x.player} on ${mapName(x.map)}, ${why[x.why]}`);
  return `${items.length} approved ${items.length === 1 ? "line is" : "lines are"} not on this sheet: ${parts.join("; ")}.`;
}
