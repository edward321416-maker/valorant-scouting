// One habit as the match data gives it (a candidate of reminder_candidates.json). Types only, apart from the code that
// loads a match, so pure code and its tests can use them.
import type { Side } from "../types.ts";

export interface Evidence {
  series_id: string;
  date: string;
  opponent: string;
  game_number: number;
  rounds: number[];
  eligible_rounds: number;
  /** Only on a game the player played for another team than the one scouted (a transfer). */
  team?: { id: string; name: string | null };
}
export type Kind = "own" | "mixed" | "unknown" | "common";
export interface Habit {
  player: { id: string; name: string };
  agent: string;
  map: string;
  side: Side;
  ability: { key: string; slot: string; name: string };
  area: string;
  window: { index: number; label: string; from_s?: number; to_s?: number };
  rounds_seen: number;
  eligible_rounds: number;
  rate: number;
  games: number;
  last_seen: string;
  kind: Kind;
  /** The same agent in the same role by everybody else: their share of rounds, and how many players that is. */
  league?: { rate: number | null; players: number } | null;
  others: { games: number; used: number } | null;
  evidence: Evidence[];
  // Older habit files have only the pin coordinates.
  spot: { u: number; v: number; near?: number; points?: [number, number][] } | null;
}
