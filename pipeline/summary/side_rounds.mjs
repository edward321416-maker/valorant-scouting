// Attack and defense rounds of one team in one game, for the public match summary.
//
// Same round definition as the team files written by pipeline/build_web_snapshots.mjs (`maps[].rounds`), which this module
// does not change or import:
// - A round is keyed by its game (the actor of the last `game-started-round`) and its sequence number. The team's side is the
//   side on that team's row of the round's `round-ended-freezetime` event; a restarted round overwrites the earlier attempt.
// - The winner is the actor of `team-won-round` (its game from `seriesStateDelta.games[0].id`, else the current game).
// - A round counts for a team when the team has a side and the round has a winner. Overtime rounds count like any other round,
//   on the side the team had in that round (sides alternate every overtime round). Pistol rounds are not treated apart.
//
// Stricter than the team files, so a public number is never a silent part of a game:
// - only the side values "attacker" and "defender" are read (the team files read anything else as defense; the feeds have none);
// - a game whose counted rounds do not add up to its score (played = own + opponent score, won = own score) has no side
//   information at all (null), and the summary then leaves the rounds out for that map.

export const ROUND_NEEDLES = ['"type":"game-started-round"', '"type":"round-ended-freezetime"', '"type":"team-won-round"'];

const SIDE = { attacker: "attack", defender: "defense" };

/** Collects the rounds of one series feed, envelope by envelope, in feed order. */
export function createRoundCollector() {
  const rounds = new Map(); // "<game>\u0000<n>" -> { g, n, sides, w }
  let currentGame = null;
  return {
    add(env) {
      for (const e of env?.events ?? []) {
        if (e?.type === "game-started-round") {
          currentGame = e.actor?.id ?? null;
        } else if (e?.type === "round-ended-freezetime" && currentGame) {
          const st = e.actor?.state;
          if (st?.sequenceNumber == null) continue;
          const sides = {};
          for (const team of st.teams ?? []) if (team?.id != null) sides[String(team.id)] = team.side;
          rounds.set(`${currentGame}\u0000${st.sequenceNumber}`, { g: String(currentGame), n: st.sequenceNumber, sides, w: null });
        } else if (e?.type === "team-won-round") {
          const g = e.seriesStateDelta?.games?.[0]?.id ?? currentGame;
          const r = rounds.get(`${g}\u0000${e.target?.state?.sequenceNumber}`);
          if (r && e.actor?.id != null) r.w = String(e.actor.id);
        }
      }
    },
    /** Map of game id -> its rounds. */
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

/**
 * The team's `{ attack: { played, won }, defense: { played, won } }` in one game, or null when the game has no complete side
 * information: no rounds, or counted rounds that do not add up to `score` ([own, opponent]).
 */
export function teamSideRounds(gameRounds, teamId, score) {
  if (!Array.isArray(gameRounds) || !gameRounds.length) return null;
  if (!Array.isArray(score) || score.length !== 2 || !score.every((s) => Number.isInteger(s) && s >= 0)) return null;
  const tid = String(teamId);
  const out = { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } };
  for (const r of gameRounds) {
    const raw = r?.sides?.[tid];
    if (!raw || !r.w) continue; // as the team files: a round without this team's side or without a winner is not counted
    const side = SIDE[raw];
    if (!side) return null;
    out[side].played++;
    if (r.w === tid) out[side].won++;
  }
  const played = out.attack.played + out.defense.played;
  const won = out.attack.won + out.defense.won;
  if (played !== score[0] + score[1] || won !== score[0]) return null;
  return out;
}

const count = (c) =>
  c !== null && typeof c === "object" && !Array.isArray(c) && Object.keys(c).length === 2 &&
  Number.isInteger(c.played) && Number.isInteger(c.won) && c.won >= 0 && c.won <= c.played;

/** True for exactly `{ attack: { played, won }, defense: { played, won } }` with whole, possible counts. */
export function validSideRounds(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 && count(v.attack) && count(v.defense);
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
