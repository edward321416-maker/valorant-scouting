// Pure helpers for habits, clips and game rows on the habit screen.
import type { Habit } from "../prep/habit.ts";
import { habitId } from "../prep/noteSync.ts";
import { scenesOf, type MatchScenes, type Recordings, type Scene } from "../prep/scenes.ts";
import { WINDOW_SETUP } from "../prep/windows.ts";
import type { PathParts } from "./matchPath.ts";
import { shortTeam } from "./names.ts";

export interface Clip {
  id: string;
  video: string;
  start: number;
  end: number;
  round: number;
  opponent: string;
  team: string | null;
}

export interface GameRow {
  key: string;
  opponent: string;
  team: string | null;
  rounds: { round: number; clip: string | null }[];
  empty: number;
  count: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmptyStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const nonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const finiteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const ratio = (v: unknown) => finiteNum(v) && v >= 0 && v <= 1;

function isValidHabit(v: unknown): v is Habit {
  if (!isObj(v)) return false;
  if (!isObj(v.player) || !nonEmptyStr(v.player.id) || !nonEmptyStr(v.player.name)) return false;
  if (!nonEmptyStr(v.agent) || !nonEmptyStr(v.map)) return false;
  if (v.side !== "attack" && v.side !== "defense") return false;
  if (!isObj(v.ability) || !nonEmptyStr(v.ability.key) || !nonEmptyStr(v.ability.name)) return false;
  if (!nonEmptyStr(v.area)) return false;
  if (!isObj(v.window) || !Number.isInteger(v.window.index) || (v.window.index as number) < 0 || (v.window.index as number) > 4) return false;
  if (!nonNegInt(v.rounds_seen) || !nonNegInt(v.eligible_rounds) || !finiteNum(v.rate)) return false;
  if (!Array.isArray(v.evidence)) return false;
  if (v.spot !== null) {
    if (!isObj(v.spot) || !finiteNum(v.spot.u) || !finiteNum(v.spot.v)) return false;
    if ("points" in v.spot || "near" in v.spot) {
      const { points, near } = v.spot;
      if (!Array.isArray(points) || !points.length || !nonNegInt(near) || near < 1 || near > points.length) return false;
      if (!points.every((p) => Array.isArray(p) && p.length === 2 && ratio(p[0]) && ratio(p[1]))) return false;
    }
  }
  return true;
}

/** The rows that have everything a screen needs; the others are left out. */
export const habitRows = (v: unknown): Habit[] => (Array.isArray(v) ? v.filter(isValidHabit) : []);

/** The habits in reminder_candidates.json. A file of another match or kind counts as missing: []. */
export function readHabits(v: unknown, series: string): Habit[] {
  if (!isObj(v) || v.kind !== "reminder_candidates") return [];
  if (!isObj(v.as_of) || v.as_of.target_series_id !== series) return [];
  return habitRows(v.candidates);
}

/** The habits with a screen of their own on a map: in the order of the file, one per player, nobody who is gone, only with a spot. */
export function habitsOn(map: string, path: PathParts | null, habits: readonly Habit[]): Habit[] {
  const data = path?.maps[map];
  if (!data) return [];
  const gone = new Set(data.gone.map((p) => p.id));
  const byKey = new Map(habits.map((h) => [habitId(h), h]));
  const seen = new Set<string>();
  const out: Habit[] = [];
  for (const key of data.habits) {
    const h = byKey.get(key);
    if (!h || !h.spot || gone.has(h.player.id) || seen.has(h.player.id)) continue;
    seen.add(h.player.id);
    out.push(h);
  }
  return out;
}

/** "Also seen here": of each player of the last five who is not gone, the most frequent habit on this map, with the same agent, that has no screen. In the order of the five. */
export function alsoSeen(map: string, path: PathParts | null, habits: readonly Habit[]): Habit[] {
  const data = path?.maps[map];
  if (!data || !data.recent.length) return [];
  const gone = new Set(data.gone.map((p) => p.id));
  const onScreen = new Set(habitsOn(map, path, habits).map(habitId));
  const out: Habit[] = [];
  for (const p of data.recent[0].five) {
    if (gone.has(p.id)) continue;
    const extra = habits
      .filter(
        (h) =>
          h.map === map &&
          h.player.id === p.id &&
          h.agent.toLowerCase() === p.agent.toLowerCase() &&
          !onScreen.has(habitId(h)),
      )
      .sort((a, b) => b.rate - a.rate);
    if (extra.length) out.push(extra[0]);
  }
  return out;
}

/** Newest game first, its rounds in order; only rounds whose match has a recording. */
export function clipsOf(h: Habit, scenes: MatchScenes | null, recs: Recordings): Clip[] {
  const ev = [...h.evidence].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const order = new Map(ev.map((e, i) => [`${e.series_id}-${e.game_number}`, i]));
  const setup = h.window.index === WINDOW_SETUP;
  return scenesOf(scenes, habitId(h), recs, setup)
    .filter((s): s is Scene & { clip: NonNullable<Scene["clip"]> } => s.clip !== null && order.has(`${s.series}-${s.game}`))
    .sort((a, b) => order.get(`${a.series}-${a.game}`)! - order.get(`${b.series}-${b.game}`)! || a.round - b.round)
    .map((s) => {
      const e = ev[order.get(`${s.series}-${s.game}`)!];
      return {
        id: `${s.series}-${s.game}-${s.round}`,
        video: s.clip.video,
        start: s.clip.start,
        end: s.clip.end,
        round: s.round,
        opponent: shortTeam(e.opponent),
        team: e.team ? shortTeam(e.team.name ?? "another team") : null,
      };
    });
}

/** "vs Grey Owls, round 14", "vs Grey Owls, round 14, played for Teal Otters" */
export function clipLine(c: Clip): string {
  return `vs ${c.opponent}, round ${c.round}${c.team ? `, played for ${c.team}` : ""}`;
}

/** The newest five games of a habit, for its reasons; `games` = how many there are. */
export function gameRows(h: Habit, clips: readonly Clip[]): { rows: GameRow[]; games: number } {
  const ev = [...h.evidence].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const clipIds = new Set(clips.map((c) => c.id));
  const rows: GameRow[] = ev.slice(0, 5).map((e) => {
    const key = `${e.series_id}-${e.game_number}`;
    return {
      key,
      opponent: shortTeam(e.opponent),
      team: e.team ? shortTeam(e.team.name ?? "another team") : null,
      rounds: e.rounds.map((r) => {
        const id = `${key}-${r}`;
        return { round: r, clip: clipIds.has(id) ? id : null };
      }),
      empty: Math.max(0, e.eligible_rounds - e.rounds.length),
      count: `${e.rounds.length} of ${e.eligible_rounds}`,
    };
  });
  return { rows, games: ev.length };
}
