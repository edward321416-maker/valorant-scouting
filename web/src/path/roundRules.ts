// What a finished game looks like, and what side rounds of a map can therefore be. One copy, used by the summary writer
// (pipeline/summary/side_rounds.mjs, record_summary.mjs), the release check (pipeline/summary/publish_manifest.mjs) and the site
// reader (summary.ts), so the three can never disagree.
//
// A finished game:
// - is over for the first time at its last round; "over" means 13 or more rounds won and a lead of two or more (so 13 to at
//   most 11, or after 12-12 a lead of exactly two);
// - has at most MAX_ROUNDS_PER_GAME rounds;
// - is played on both sides: 12 rounds on the starting side and the rest of regulation on the other, and overtime half and half.

/** Most rounds one game may have. A game with more is never counted; a map's total is at most this times its games. */
export const MAX_ROUNDS_PER_GAME = 99;
/** Most games one map cell may count (the reader's bound, checked before any search over the games). */
export const MAX_GAMES = 500;
/** Rounds that win a game in regulation. */
export const ROUNDS_TO_WIN = 13;
const REGULATION = 2 * (ROUNDS_TO_WIN - 1); // 24

export interface RoundCount {
  played: number;
  won: number;
}

/** Whole percent of w out of p, halves up (the same formula as the map rate). */
export const percentOf = (w: number, p: number): number => Math.floor((200 * w + p) / (2 * p));

/** True when a game standing at `a` to `b` rounds is over: one side has 13 or more and leads by two or more. */
export function isOver(a: number, b: number): boolean {
  return Math.max(a, b) >= ROUNDS_TO_WIN && Math.abs(a - b) >= 2;
}

/** True when [winner, loser] rounds can be the final score of a finished game: over now, not over one round before. */
export function isFinishedScore(winner: number, loser: number): boolean {
  if (!Number.isInteger(winner) || !Number.isInteger(loser) || loser < 0 || winner + loser > MAX_ROUNDS_PER_GAME) return false;
  return isOver(winner, loser) && !isOver(winner - 1, loser);
}

/** Rounds on the starting side and on the other side of a finished game of `total` rounds. */
export function sidesOf(total: number): [number, number] {
  return total <= REGULATION ? [ROUNDS_TO_WIN - 1, total - (ROUNDS_TO_WIN - 1)] : [total / 2, total / 2];
}

/** True when one team's side rounds and [own, opponent] score are those of one finished game. */
export function isFinishedGame(rounds: { attack: RoundCount; defense: RoundCount }, score: readonly [number, number]): boolean {
  const [own, opp] = score;
  if (!isFinishedScore(Math.max(own, opp), Math.min(own, opp))) return false;
  const { attack: a, defense: d } = rounds;
  if (a.played + d.played !== own + opp || a.won + d.won !== own) return false;
  const [start, other] = sidesOf(own + opp);
  return (a.played === start && d.played === other) || (a.played === other && d.played === start);
}

/**
 * True when side rounds of a map can belong to `games` finished games with map win rate `rate`. One game must be exactly a
 * finished game. For more games: the side totals are possible (below), and for some number of maps won that gives `rate`,
 * each map won adds 13 or more rounds won and 2 to 13 more won than lost, each map lost the same the other way, and no game
 * has more than MAX_ROUNDS_PER_GAME rounds.
 *
 * Side totals: in every finished game the starting side has 12 rounds and the other 1 to 12, and overtime adds the same number
 * to both. So with m of the games started on attack, 12g - d <= 11m <= a - g for a whole m from 0 to g. Shape, whole counts and won <= played are the caller's checks.
 */
export function roundsFit(rounds: { attack: RoundCount; defense: RoundCount }, games: number, rate: number | null): boolean {
  if (!Number.isInteger(games) || games <= 0 || games > MAX_GAMES || typeof rate !== "number") return false;
  const { attack: a, defense: d } = rounds;
  const played = a.played + d.played;
  const won = a.won + d.won;
  const lost = played - won;
  if (played > games * MAX_ROUNDS_PER_GAME) return false;
  const half = ROUNDS_TO_WIN - 1; // 12
  const startsOnAttackMin = Math.max(0, Math.ceil((half * games - d.played) / (half - 1)));
  const startsOnAttackMax = Math.min(games, Math.floor((a.played - games) / (half - 1)));
  if (startsOnAttackMin > startsOnAttackMax) return false;
  for (let mapsWon = 0; mapsWon <= games; mapsWon++) {
    if (percentOf(mapsWon, games) !== rate) continue;
    if (games === 1) {
      if (isFinishedGame(rounds, [won, lost]) && (won > lost) === (mapsWon === 1)) return true;
      continue;
    }
    const mapsLost = games - mapsWon;
    const lead = won - lost;
    if (won >= ROUNDS_TO_WIN * mapsWon && lost >= ROUNDS_TO_WIN * mapsLost &&
      lead >= 2 * mapsWon - ROUNDS_TO_WIN * mapsLost && lead <= ROUNDS_TO_WIN * mapsWon - 2 * mapsLost) return true;
  }
  return false;
}
