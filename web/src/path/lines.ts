// The lines a coach writes for the players, apart from their words (lineWords.ts): the example lines of a match, the
// order on the sheet, the clip that goes along, and whether this browser has started a sheet of its own. How a line is
// kept, approved and sent is the code of the old page: ../prep/notes.ts, ../reminders/approval.ts, ../prep/link.ts.
// Pure, so it can be tested.
import type { Habit } from "../prep/habit.ts";
import { MAX_LINE } from "../prep/link.ts";
import { C9_PLAYERS } from "../prep/names.ts";
import { draftFor, habitId } from "../prep/noteSync.ts";
import type { StorageLike } from "../prep/store.ts";
import { MAX_PER_PLAYER_MAP, type CoachNote, type NoteScene } from "../reminders/approval.ts";
import type { Clip } from "./habits.ts";
import type { About } from "./lineWords.ts";
import type { MatchPath } from "./matchPath.ts";

// ---- the example

/** A line of example_lines.json: written for the demo, shown until the coach writes the first one. */
export interface ExampleLine {
  /** The habit's id (../prep/noteSync.ts habitId). */
  habit: string;
  player: string;
  text: string;
  drill: string | null;
  /** The clip that goes along, "<series>-<game>-<round>"; null: the newest one. */
  clip: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isLine = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v.length <= MAX_LINE;

/** The example lines of this match. A file of another match or kind counts as missing, and a line that is not right is left out. */
export function readExampleLines(v: unknown, series: string): ExampleLine[] {
  if (!isObj(v) || v.kind !== "example_lines" || v.schema_version !== 1 || v.series !== series || !Array.isArray(v.lines)) return [];
  return v.lines.flatMap((l: unknown) => {
    if (!isObj(l) || typeof l.habit !== "string" || !isLine(l.text) || !(C9_PLAYERS as readonly unknown[]).includes(l.player)) return [];
    const { drill = null, clip = null } = l;
    if ((drill !== null && !isLine(drill)) || (clip !== null && typeof clip !== "string")) return [];
    return [{ habit: l.habit, player: l.player as string, text: l.text, drill, clip }];
  });
}

export interface Seed {
  habit: Habit;
  text: string;
  player: string;
  drill: string | null;
  scene: NoteScene | null;
}

/** A line can rest on this habit: its numbers and its place are right. */
function carriesLine(h: Habit): boolean {
  try {
    draftFor(h, "any", { text: "any", forPlayer: "any", drill: null });
    return true;
  } catch {
    return false;
  }
}

/** The example as useNotes wants it: one line per habit of this match and never more on a map than a player may have. */
export function exampleSeed(lines: readonly ExampleLine[], habits: readonly Habit[], clips: (h: Habit) => readonly Clip[]): Seed[] {
  const byId = new Map(habits.map((h) => [habitId(h), h]));
  const used = new Set<string>();
  const count = new Map<string, number>();
  return lines.flatMap((l) => {
    const habit = byId.get(l.habit);
    if (!habit || used.has(l.habit) || !carriesLine(habit)) return [];
    const on = `${l.player} ${habit.map}`;
    const n = count.get(on) ?? 0;
    if (n >= MAX_PER_PLAYER_MAP) return [];
    used.add(l.habit);
    count.set(on, n + 1);
    const clip = clipFor(clips(habit), l.clip);
    return [{ habit, text: l.text, player: l.player, drill: l.drill, scene: clip && sceneOf(habit, clip) }];
  });
}

// ---- the clip that goes along

/** The clip asked for, else the newest one; null when there is none. `clips`: newest first (habits.ts clipsOf). */
export const clipFor = (clips: readonly Clip[], wanted: string | null): Clip | null => clips.find((c) => c.id === wanted) ?? clips[0] ?? null;

/** A clip as a line keeps it. */
export function sceneOf(h: Habit, c: Clip): NoteScene | null {
  const game = h.evidence.find((e) => c.id.startsWith(`${e.series_id}-${e.game_number}-`));
  return game ? { series: game.series_id, game: game.game_number, round: c.round, opponent: c.opponent, date: game.date, video: c.video, start: c.start } : null;
}

/** The id of the clip a line keeps. */
export const clipIdOf = (s: { series: string; game: number; round: number }): string => `${s.series}-${s.game}-${s.round}`;

// ---- the sheet

/** What a saved line is about, also one that is off the sheet and so never becomes a PlayerReminder. */
export const aboutOf = (n: CoachNote): About => ({
  map: n.map,
  side: n.side,
  opponentPlayer: n.playerName,
  agent: n.evidence?.agent ?? null,
  ability: n.ability,
  area: n.evidence?.setupArea ?? null,
  windowIndex: n.evidence?.setupWindowIndex ?? null,
});

/** The lines in the order of the path: map by map, on a map in the order of its habits; other habits come after those. */
export function inPathOrder<T extends { id: string; map: string }>(lines: readonly T[], maps: readonly string[], path: MatchPath | null): T[] {
  const order = new Map(maps.map((m, i) => [m, { at: i, habits: path?.maps[m]?.habits ?? [] }]));
  const rank = (r: T): [number, number] => {
    const m = order.get(r.map);
    const i = m ? m.habits.indexOf(r.id) : -1;
    return [m ? m.at : maps.length, i < 0 ? Infinity : i];
  };
  return lines
    .map((r) => ({ r, k: rank(r) }))
    .sort((a, b) => a.k[0] - b.k[0] || (a.k[1] === b.k[1] ? 0 : a.k[1] - b.k[1]))
    .map((x) => x.r);
}

/** Three beside each other; a player with more gets more rows. */
export const PER_ROW = 3;
export function inRows<T>(cards: readonly T[]): T[][] {
  return Array.from({ length: Math.max(1, Math.ceil(cards.length / PER_ROW)) }, (_, i) => cards.slice(i * PER_ROW, (i + 1) * PER_ROW));
}

// ---- a sheet of the coach's own

export const startedKey = (series: string): string => `c9path.own.v1:${series}`;

/** Has the coach left the example of this match in this browser? */
export function hasStarted(storage: StorageLike | null, series: string): boolean {
  try {
    return storage?.getItem(startedKey(series)) === "1";
  } catch {
    return false;
  }
}

/** Remembers it, as far as the browser stores anything. */
export function keepStarted(storage: StorageLike | null, series: string, started: boolean): void {
  try {
    if (started) storage?.setItem(startedKey(series), "1");
    else storage?.removeItem(startedKey(series));
  } catch {
    // blocked or full: then it holds until the page is closed
  }
}
