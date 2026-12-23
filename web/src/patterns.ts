// How the app groups repeated patterns by the number of games they were seen in, and builds the
// set-up list of the Utility tab. Pure, so tests/patterns.test.ts can check it without a browser.
import type { SetupUtilityEntry, Tendency } from "./types";

export const MIN_GAMES = 3; // same as MIN_PATTERN_GAMES in pipeline/snapshot_patterns.mjs

/** Seen in fewer than MIN_GAMES games. Snapshots without `n_games` (schema 2) are never marked. */
export const isThin = (t: Tendency) => t.n_games !== undefined && t.n_games < MIN_GAMES;

/** "in 4 of 5 games", or null for a snapshot without games. */
export function gamesLabel(t: Tendency): string | null {
  if (t.n_games === undefined || t.of_games === undefined) return null;
  return `in ${t.n_games} of ${t.of_games} ${t.of_games === 1 ? "game" : "games"}`;
}

/** Patterns seen in MIN_GAMES or more games first, the others after them; each group keeps its order. */
export function splitByGames<T extends Tendency>(items: T[]): { solid: T[]; thin: T[] } {
  return { solid: items.filter((t) => !isThin(t)), thin: items.filter(isThin) };
}

/** The overview's strongest reads: the strongest `limit` with MIN_GAMES or more games, filled up with the others. */
export function strongestReads<T extends Tendency>(items: T[], limit = 6): T[] {
  const sorted = items.filter((t) => t.of >= 8).sort((a, b) => b.n / b.of - a.n / a.of);
  const { solid, thin } = splitByGames(sorted);
  return [...solid, ...thin].slice(0, limit);
}

export interface SetupSpot {
  key: string;
  ability: string;
  agent: string;
  player_name: string;
  area: string;
  n: number; // rounds with a set-up at this place
  of: number; // rounds played on that agent and side
}

/** "Where they set up": one line per ability and place, most rounds first, at most `limit`. */
export function setupSpots(entries: SetupUtilityEntry[], limit = 8): SetupSpot[] {
  return entries
    .flatMap((e) =>
      e.areas.map(([area, n]) => ({
        key: `${e.player_id}|${e.agent}|${e.ability}|${e.side}|${area}`,
        ability: e.ability,
        agent: e.agent,
        player_name: e.player_name,
        area,
        n,
        of: e.of_rounds,
      })),
    )
    .sort((a, b) => b.n - a.n || b.n / Math.max(1, b.of) - a.n / Math.max(1, a.of) || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** Which Utility tab version to show (?utility=switch | together); switch is the default. */
export type UtilityVersion = "switch" | "together";
export function utilityVersion(search: string): UtilityVersion {
  return new URLSearchParams(search).get("utility") === "together" ? "together" : "switch";
}
