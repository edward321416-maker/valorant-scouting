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
//   late_event         a round start or winner for an earlier round number after a later round has begun
//   round_gap          the round numbers are not exactly 1 to the highest, each once
//   conflicting_winner two different winners within one attempt of a round
//   bad_side_entry     the team is not exactly once in the round's side list, or its side is not exactly "attacker"/"defender"
//   incomplete_round   a round without a winner is not followed by any complete round
//   settled_round_reset a round that already had a winner was started again and has none now (never taken as a replay)
//   replay_side_change a round without a winner is followed by a complete round on the other side (so it is not its replay)
//   round_count        the complete rounds are not as many as the total score
//   score_mismatch     complete rounds won do not equal the team's score
//   not_over_at_last   replaying the complete rounds in order, the game is not over for the first time exactly at the last one
//                      (roundRules.ts isOver: 13 or more and a lead of two); this covers the final score, the tie after 24 and
//                      every overtime pair
//   half_order         the complete rounds in order are not 12 on one side, then up to 12 on the other, then overtime pairs
//                      (25-26, 27-28, ...) of one attack and one defense round each
//
// A round without a winner under its own number is accepted only as an unfinished attempt that the feed replayed under the
// next number: every number from 1 to the highest is present, the next complete round is on the same side, and the complete
// rounds alone match the score. It is never counted.
import { isFinishedGame, isFinishedScore, isOver, MAX_ROUNDS_PER_GAME } from "../../web/src/path/roundRules.ts";

export const ROUND_NEEDLES = ['"type":"game-started-round"', '"type":"round-ended-freezetime"', '"type":"team-won-round"'];

const SIDE = new Map([["attacker", "attack"], ["defender", "defense"]]);

/** Collects the rounds of one series feed, envelope by envelope, in feed order. */
export function createRoundCollector() {
  const rounds = new Map(); // "<game>\u0000<n>" -> { g, n, teams, winners, everWon, late } (the last attempt)
  const latest = new Map(); // game -> highest round number started so far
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
          const key = `${currentGame}\u0000${st.sequenceNumber}`;
          const before = rounds.get(key);
          const top = latest.get(currentGame) ?? -Infinity;
          const n = Number(st.sequenceNumber);
          // A new attempt replaces the earlier one, winners included; only the latest round may start again. Starting an
          // earlier round number after a later one has begun marks the round, and with it the game.
          rounds.set(key, {
            g: String(currentGame),
            n: st.sequenceNumber,
            teams,
            winners: [],
            everWon: Boolean(before?.everWon),
            late: Boolean(before?.late) || n < top,
          });
          if (n > top) latest.set(currentGame, n);
        } else if (e?.type === "team-won-round") {
          const g = e.seriesStateDelta?.games?.[0]?.id ?? currentGame;
          const r = rounds.get(`${g}\u0000${e.target?.state?.sequenceNumber}`);
          if (r && Number(r.n) < (latest.get(g) ?? -Infinity)) r.late = true; // a winner after a later round has begun
          if (r && e.actor?.id != null && !r.winners.includes(String(e.actor.id))) r.winners.push(String(e.actor.id));
          if (r && e.actor?.id != null) r.everWon = true;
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
  if (gameRounds.some((r) => r?.late)) return fail("late_event");
  const numbers = new Set(gameRounds.map((r) => r?.n));
  const highest = gameRounds.length;
  if (numbers.size !== highest) return fail("round_gap");
  for (let n = 1; n <= highest; n++) if (!numbers.has(n)) return fail("round_gap");
  const tid = String(teamId);
  const ordered = [...gameRounds].sort((a, b) => a.n - b.n).map((r) => {
    const mine = Array.isArray(r.teams) ? r.teams.filter((t) => t?.id != null && String(t.id) === tid) : [];
    const side = mine.length === 1 && typeof mine[0].side === "string" ? SIDE.get(mine[0].side) : undefined;
    return { side, winners: r.winners, everWon: r.everWon };
  });
  for (const r of ordered) {
    if (r.winners.length > 1) return fail("conflicting_winner");
    if (!r.side) return fail("bad_side_entry");
  }
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].winners.length) continue;
    if (ordered[i].everWon) return fail("settled_round_reset");
    const next = ordered.slice(i + 1).find((r) => r.winners.length);
    if (!next) return fail("incomplete_round");
    if (next.side !== ordered[i].side) return fail("replay_side_change");
  }
  const complete = ordered.filter((r) => r.winners.length);
  if (complete.length !== total) return fail("round_count");
  const out = { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } };
  for (const r of complete) {
    out[r.side].played++;
    if (r.winners[0] === tid) out[r.side].won++;
  }
  if (out.attack.won + out.defense.won !== score[0]) return fail("score_mismatch");
  if (!halvesInOrder(complete.map((r) => r.side))) return fail("half_order");
  // Replay the game: over for the first time exactly at its last round.
  let own = 0;
  let opp = 0;
  for (let i = 0; i < complete.length; i++) {
    if (complete[i].winners[0] === tid) own++;
    else opp++;
    if (isOver(own, opp) !== (i === complete.length - 1)) return fail("not_over_at_last");
  }
  return { rounds: out, problem: null };
}

/** Regulation halves of 12 (the second may end early), then overtime pairs of one attack and one defense round. */
export function halvesInOrder(sides) {
  const first = sides[0];
  for (let i = 0; i < sides.length; i++) {
    if (i < 12 && sides[i] !== first) return false;
    if (i >= 12 && i < 24 && sides[i] === first) return false;
  }
  // Overtime: rounds 25-26, 27-28, ...; a last round without its pair has nothing to compare with.
  for (let i = 24; i + 1 < sides.length; i += 2) if (sides[i] === sides[i + 1]) return false;
  return true;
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
  if (!isFinishedScore(Math.max(score[0], score[1]), Math.min(score[0], score[1]))) return "unfinished_score";
  if (played !== score[0] + score[1] || rounds.attack.won + rounds.defense.won !== score[0]) return "score_mismatch";
  if (!isFinishedGame(rounds, score)) return "side_split";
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
