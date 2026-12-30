// Attack and defense rounds of one team in one game, for the public match summary.
//
// Same round definition as the team files written by pipeline/build_web_snapshots.mjs (`maps[].rounds`), which this module
// does not change or import:
// - A round is keyed by its game (the actor of the last `game-started-round`) and its sequence number. The team's side is the
//   side on that team's row of the round's `round-ended-freezetime` event; a restarted round (a new freeze-time end for the same
//   round) starts a new attempt and only the last attempt counts.
// - The winner is the actor of `team-won-round` (its game from `seriesStateDelta.games[0].id`, else the current game).
// - Overtime rounds count like any other round, on the side the team had in that round (sides alternate every overtime round).
//   Pistol rounds are not treated apart.
//
// Stricter than the team files, so a public number is never a silent part of a game. A game has no side information (and the
// summary leaves the rounds out for its map) when any of these holds; the first one found is its `problem`:
//   no_rounds          the feed has no rounds for the game
//   bad_score          the score is not two whole, non-negative numbers
//   over_round_limit   more than MAX_ROUNDS_PER_GAME rounds
//   short_game         the winner has fewer than ROUNDS_TO_WIN rounds (a forfeit or shortened game)
//   round_gap          the rounds are not exactly 1 to the total score, each once
//   incomplete_round   the last attempt of a round has no winner
//   conflicting_winner two different winners within one attempt of a round
//   bad_side_entry     the team is not exactly once in the round's side list, or its side is not exactly "attacker"/"defender"
//   score_mismatch     rounds won do not equal the team's score
import { MAX_ROUNDS_PER_GAME, ROUNDS_TO_WIN } from "../../web/src/path/roundRules.ts";

export const ROUND_NEEDLES = ['"type":"game-started-round"', '"type":"round-ended-freezetime"', '"type":"team-won-round"'];

const SIDE = new Map([["attacker", "attack"], ["defender", "defense"]]);

/** Collects the rounds of one series feed, envelope by envelope, in feed order. */
export function createRoundCollector() {
  const rounds = new Map(); // "<game>\u0000<n>" -> { g, n, teams, winners } (the last attempt)
  let currentGame = null;
  return {
    add(env) {
      for (const e of env?.events ?? []) {
        if (e?.type === "game-started-round") {
          currentGame = e.actor?.id ?? null;
        } else if (e?.type === "round-ended-freezetime" && currentGame) {
          const st = e.actor?.state;
          if (st?.sequenceNumber == null) continue;
          const teams = Array.isArray(st.teams) ? st.teams.map((t) => ({ id: t?.id, side: t?.side })) : null;
          // A new attempt replaces the earlier one, winners included.
          rounds.set(`${currentGame}\u0000${st.sequenceNumber}`, { g: String(currentGame), n: st.sequenceNumber, teams, winners: [] });
        } else if (e?.type === "team-won-round") {
          const g = e.seriesStateDelta?.games?.[0]?.id ?? currentGame;
          const r = rounds.get(`${g}\u0000${e.target?.state?.sequenceNumber}`);
          if (r && e.actor?.id != null && !r.winners.includes(String(e.actor.id))) r.winners.push(String(e.actor.id));
        }
      }
    },
    /** Map of game id -> its rounds (last attempt of each). */
    byGame() {
      const out = new Map();
      for (const r of rounds.values()) {
        if (!out.has(r.g)) out.set(r.g, []);
        out.get(r.g).push(r);
      }
      return out;
    },
  };
}

const validScoreOf = (score) => Array.isArray(score) && score.length === 2 && score.every((s) => Number.isInteger(s) && s >= 0);

/**
 * `{ rounds, problem }` for the team in one game: rounds is `{ attack: { played, won }, defense: { played, won } }` or null,
 * and problem says why it is null (see the list at the top).
 */
export function gameSideRounds(gameRounds, teamId, score) {
  const fail = (problem) => ({ rounds: null, problem });
  if (!Array.isArray(gameRounds) || !gameRounds.length) return fail("no_rounds");
  if (!validScoreOf(score)) return fail("bad_score");
  const total = score[0] + score[1];
  if (total > MAX_ROUNDS_PER_GAME) return fail("over_round_limit");
  if (Math.max(score[0], score[1]) < ROUNDS_TO_WIN) return fail("short_game");
  const numbers = new Set(gameRounds.map((r) => r?.n));
  if (gameRounds.length !== total || numbers.size !== total) return fail("round_gap");
  for (let n = 1; n <= total; n++) if (!numbers.has(n)) return fail("round_gap");
  const tid = String(teamId);
  const out = { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } };
  for (const r of [...gameRounds].sort((a, b) => a.n - b.n)) {
    if (!r.winners.length) return fail("incomplete_round");
    if (r.winners.length > 1) return fail("conflicting_winner");
    const mine = Array.isArray(r.teams) ? r.teams.filter((t) => t?.id != null && String(t.id) === tid) : [];
    const side = mine.length === 1 && typeof mine[0].side === "string" ? SIDE.get(mine[0].side) : undefined;
    if (!side) return fail("bad_side_entry");
    out[side].played++;
    if (r.winners[0] === tid) out[side].won++;
  }
  if (out.attack.won + out.defense.won !== score[0]) return fail("score_mismatch");
  return { rounds: out, problem: null };
}

/** The rounds of `gameSideRounds`, or null. */
export function teamSideRounds(gameRounds, teamId, score) {
  return gameSideRounds(gameRounds, teamId, score).rounds;
}

const count = (c) =>
  c !== null && typeof c === "object" && !Array.isArray(c) && Object.keys(c).length === 2 &&
  Number.isInteger(c.played) && Number.isInteger(c.won) && c.won >= 0 && c.won <= c.played;

/** True for exactly `{ attack: { played, won }, defense: { played, won } }` with whole, possible counts. */
export function validSideRounds(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 && count(v.attack) && count(v.defense);
}

/**
 * Why side rounds handed to the summary for one game cannot be used, or null when they can: the same score rules as
 * `gameSideRounds`, for rounds that did not come from it.
 */
export function gameRoundsProblem(rounds, score) {
  if (!validSideRounds(rounds)) return "no_side_information";
  if (!validScoreOf(score)) return "bad_score";
  const played = rounds.attack.played + rounds.defense.played;
  if (played > MAX_ROUNDS_PER_GAME) return "over_round_limit";
  if (Math.max(score[0], score[1]) < ROUNDS_TO_WIN) return "short_game";
  if (played !== score[0] + score[1] || rounds.attack.won + rounds.defense.won !== score[0]) return "score_mismatch";
  return null;
}

export function sameSideRounds(a, b) {
  if (a === null || b === null) return a === b;
  return a.attack.played === b.attack.played && a.attack.won === b.attack.won &&
    a.defense.played === b.defense.played && a.defense.won === b.defense.won;
}

/** Sum of per-game side rounds, or null when any game has none. */
export function addSideRounds(list) {
  const out = { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } };
  for (const r of list) {
    if (!validSideRounds(r)) return null;
    for (const side of ["attack", "defense"]) {
      out[side].played += r[side].played;
      out[side].won += r[side].won;
    }
  }
  return list.length ? out : null;
}
