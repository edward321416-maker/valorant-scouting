// Which moments of an opponent are worth a look before we play them: pure functions, no file access
// (build_opponent_moments.mjs reads the caches and holds the check on real next matches).
//
// Two kinds, both filed under player + area of the map:
//   kill:  the area the player stood in when they got a kill            -> a place to be careful about;
//   alone: the area the player was killed in with every living teammate at least ALONE_M away on foot -> a place to attack.
// A moment is listed only when it came back: in at least minSeries matches and at least minRatio times as often as other
// teams' players do it on that map and side. One big moment on its own says next to nothing about the next match.
import { attackWinProb, replay } from "./key_plays.mjs";
import { positionAt, walk } from "./position_value.mjs";

export const ALONE_M = 20;
export const RULE = { minSeries: 3, minRounds: 4, minRatio: 2 };

/** Nearest callout. callouts in game units (cm), p in 10 cm steps. */
export function areaOf(callouts, p) {
  let best = Infinity;
  let name = null;
  for (const c of callouts ?? []) {
    const d = (c.x - p[0] * 10) ** 2 + (c.y - p[1] * 10) ** 2;
    if (d < best) [best, name] = [d, c.name];
  }
  return name;
}

/** Moments of one round: [{kind, player, team, side, area, t, jump}]. round as in position_value.mjs. jump: change of the round win chance. */
export function momentsOf(round, graph, callouts, situation) {
  const out = [];
  const info = new Map(round.players.map(([id, team, side]) => [id, { team, side }]));
  replay(round, {
    onEvent: (e, before, after, t, _info, alive) => {
      if (e.k !== "kill") return;
      const at = (id) => positionAt(round.tracks.get(id) ?? [], t * 10);
      const jump = Math.abs(attackWinProb(situation, after, t) - attackWinProb(situation, before, t));
      const [killer, victim] = [at(e.a), at(e.v)];
      if (killer && info.has(e.a)) out.push({ kind: "kill", player: e.a, ...info.get(e.a), area: areaOf(callouts, killer), t, jump });
      if (!victim || !info.has(e.v)) return;
      const mates = [...alive].filter((id) => id !== e.v && info.get(id).side === info.get(e.v).side).map(at).filter(Boolean);
      // The last player alive is always alone: that says nothing about the position.
      if (mates.length && Math.min(...mates.map((p) => walk(graph, p, victim))) >= ALONE_M * 10) out.push({ kind: "alone", player: e.v, ...info.get(e.v), area: areaOf(callouts, victim), t, jump });
    },
  });
  return out;
}

const bump = (m, k, i, v) => {
  if (!m.has(k)) m.set(k, [0, 0]);
  m.get(k)[i] += v;
};
const distinct = (list, f) => new Set(list.map(f)).size;

/**
 * How often players do it, per map, side, kind and area. halves: [{map, side, team, series, played: Map(player -> rounds), moments}],
 * one per team, map, side and match; moments carry `round` (any unique round id).
 * rate(map, side, kind, area, exceptTeam) -> {match: share of player-matches with it, round: share of player-rounds}
 */
export function leagueRates(halves) {
  const hit = new Map();
  const all = new Map();
  for (const h of halves) {
    const c = `${h.map}|${h.side}`;
    const rounds = [...h.played.values()].reduce((a, b) => a + b, 0);
    for (const k of [c, `${c}|${h.team}`]) {
      bump(all, k, 0, h.played.size);
      bump(all, k, 1, rounds);
    }
    for (const [sig, list] of Map.groupBy(h.moments, (m) => `${m.kind}|${m.area}`))
      for (const k of [`${c}|${sig}`, `${c}|${h.team}|${sig}`]) {
        bump(hit, k, 0, distinct(list, (m) => m.player));
        bump(hit, k, 1, distinct(list, (m) => `${m.player}|${m.round}`));
      }
  }
  return (map, side, kind, area, team) => {
    const c = `${map}|${side}`;
    const share = (i) => {
      const n = (all.get(c)?.[i] ?? 0) - (all.get(`${c}|${team}`)?.[i] ?? 0);
      return n ? ((hit.get(`${c}|${kind}|${area}`)?.[i] ?? 0) - (hit.get(`${c}|${team}|${kind}|${area}`)?.[i] ?? 0)) / n : 0;
    };
    return { match: share(0), round: share(1) };
  };
}

/**
 * The habits of one team on one map and side. past: its halves before the match; roster: players to look at (Set) or null.
 * Sorted by what they changed in total (sum of jumps).
 */
export function habits(past, rate, { roster = null, rule = RULE } = {}) {
  const played = new Map();
  const matches = new Map();
  for (const h of past)
    for (const [p, n] of h.played) {
      played.set(p, (played.get(p) ?? 0) + n);
      matches.set(p, (matches.get(p) ?? 0) + 1);
    }
  const moments = past.flatMap((h) => h.moments.filter((m) => !roster || roster.has(m.player)).map((m) => ({ ...m, series: h.series })));
  const out = [];
  for (const list of Map.groupBy(moments, (m) => `${m.kind}|${m.player}|${m.area}`).values()) {
    const { kind, player, area } = list[0];
    const { map, side, team } = past[0];
    const rounds = distinct(list, (m) => m.round);
    const series = distinct(list, (m) => m.series);
    const league = rate(map, side, kind, area, team);
    const ratio = rounds / played.get(player) / Math.max(league.round, 1e-4);
    if (series < rule.minSeries || rounds < rule.minRounds || ratio < rule.minRatio) continue;
    out.push({ kind, map, side, player, area, rounds, played: played.get(player), series, matches: matches.get(player), ratio, league_match: league.match, impact: list.reduce((s, m) => s + m.jump, 0), moments: list });
  }
  return out.sort((a, b) => b.impact - a.impact);
}

/** The recording to open: the moment that changed the most, from the latest matches first when equal. */
export const example = (habit) => [...habit.moments].sort((a, b) => b.jump - a.jump)[0];
