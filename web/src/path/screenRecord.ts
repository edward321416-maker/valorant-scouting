// Shared screen-facing interface for map win rates in both full local mode and public summary-only mode.
import type { SideRoundsShare } from "./sideRounds.ts";
export interface RateShare {
  /** Whole percent of maps won, 0 to 100. */
  pct: number;
  games: number;
  /** Present in full local mode; omitted in public summary-only mode. */
  won?: number;
}

export type RateWordKind = "off" | "few" | "us" | "them" | "even";

export interface RateWord {
  text: string;
  kind: RateWordKind;
  us: RateShare | null;
  them: RateShare | null;
}

export interface ScreenNotice {
  text: string;
  role: "status" | "alert";
  retry: boolean;
}

export interface ScreenMeetingRow {
  id: string;
  opponent: string;
  direct: boolean;
  counted: boolean;
  won: boolean;
  score: [number, number];
}

export interface ScreenRosterPlayer {
  id: string;
  name: string;
  agent?: string;
}

export interface ScreenSide {
  rate(map: string): RateShare | null;
  missing(map: string): string;
  confirmed(): string | null;
  excluded(map: string): { others: number; unknown: number } | null;
  /** Returns latest verified five on `map` in local mode, empty/undefined if none played, or `null` when unavailable in public summary mode. */
  latestFive(map: string): readonly ScreenRosterPlayer[] | undefined | null;
  isOtherRoster(playerId: string): boolean;
  leftOutTotal(maps: readonly string[]): number;
  headline(map: string, team: string): string;
  /** Attack and defense rounds of the games behind `rate(map)`, or null when not known (no games, rounds left out by the
   *  producer, or local detail mode, whose record has no side rounds). */
  sideRounds(map: string): SideRoundsShare | null;
}

/** One agent the opponent used on a map: in how many of the counted games, and how many of those they won. */
export interface AgentUse {
  agent: string;
  played: number;
  won: number;
}

/** What the public summary says about the opponent's agents on one map. */
export type OpponentAgents =
  | { state: "list"; games: number; agents: AgentUse[] }
  | { state: "none" }
  | { state: "unavailable" };

export interface ScreenRecord {
  mode: "detail" | "summary";
  /** Opponent composition from the same verified sample as the opponent's map rate. */
  opponentFive(map: string): import("./coachComposition").Composition | "empty" | null;
  /** Agents the opponent used on `map`, most games first, then by name. null when this record has no agent counts at all
   *  (an older summary or local detail mode): then no screen shows them. */
  opponentAgents(map: string): OpponentAgents | null;
  us: ScreenSide;
  them: ScreenSide;
  word(map: string): RateWord;
  /** Per-game rows in local detail mode; null in public summary mode. */
  meetings(map: string): ScreenMeetingRow[] | null;
}

export interface ScreenRecordResult {
  record: ScreenRecord | null;
  notice: ScreenNotice | null;
  retry: () => void;
  busy: boolean;
  announce: string;
}
