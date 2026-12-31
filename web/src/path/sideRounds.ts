// Attack and defense round win rates of one team on one map, as a screen may show them next to the side buttons.
// Plain numbers with their sample sizes; no verdict on which side is better.
import { percentOf } from "./roundRules.ts";
import type { SideRounds } from "./summary.ts";

export interface RoundShare {
  /** Whole percent of rounds won on this side (halves up), or null when no round was played on it. */
  pct: number | null;
  won: number;
  played: number;
}

export interface SideRoundsShare {
  /** Games behind these rounds: the same games as the map win rate. */
  games: number;
  attack: RoundShare;
  defense: RoundShare;
}

const share = (won: number, played: number): RoundShare => ({
  pct: played > 0 ? percentOf(won, played) : null,
  won,
  played,
});

/** The share of `rounds` from `games` games, or null when there are no rounds or no games. */
export function sideRoundsShare(rounds: SideRounds | undefined, games: number): SideRoundsShare | null {
  if (!rounds || games <= 0) return null;
  return { games, attack: share(rounds.attack.won, rounds.attack.played), defense: share(rounds.defense.won, rounds.defense.played) };
}
