// Rules every published attack/defense round count must follow. One copy, used by the summary writer
// (pipeline/summary/side_rounds.mjs, record_summary.mjs), the release check (pipeline/summary/publish_manifest.mjs) and the site
// reader (summary.ts), so the three can never disagree.

/** Most rounds one game may have. A game with more is never counted; a map's total is at most this times its games. */
export const MAX_ROUNDS_PER_GAME = 99;
/** Rounds the winner of a game has won at least (all 255 finished games in the nine release views follow it). */
export const ROUNDS_TO_WIN = 13;

export interface RoundCount {
  played: number;
  won: number;
}

/** Whole percent of w out of p, halves up (the same formula as the map rate). */
export const percentOf = (w: number, p: number): number => Math.floor((200 * w + p) / (2 * p));

/**
 * True when side rounds of a map can belong to `games` games with map win rate `rate`: at most MAX_ROUNDS_PER_GAME per game,
 * and for some number of maps won that gives `rate`, at least ROUNDS_TO_WIN rounds won per map won and at least ROUNDS_TO_WIN
 * rounds lost per map lost. The shape and whole, non-negative counts with won <= played are checked by the caller.
 */
export function roundsFit(rounds: { attack: RoundCount; defense: RoundCount }, games: number, rate: number | null): boolean {
  if (!Number.isInteger(games) || games <= 0 || typeof rate !== "number") return false;
  const played = rounds.attack.played + rounds.defense.played;
  const won = rounds.attack.won + rounds.defense.won;
  if (played > games * MAX_ROUNDS_PER_GAME) return false;
  for (let mapsWon = 0; mapsWon <= games; mapsWon++) {
    if (percentOf(mapsWon, games) !== rate) continue;
    if (won >= ROUNDS_TO_WIN * mapsWon && played - won >= ROUNDS_TO_WIN * (games - mapsWon)) return true;
  }
  return false;
}
