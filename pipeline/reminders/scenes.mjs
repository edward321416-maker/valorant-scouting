// Where each evidence round of a habit can be found in a recording of its match. Pure: no file or network access.
//
// A recording has one constant offset to the match clock, so the page needs only seconds relative to ONE moment per
// series: the barrier drop of round 1 on the series' first map. For each evidence round this gives `t`, the seconds from
// that moment to the cast that counted as evidence (same ability, slot, area and time window as the habit); for a habit
// before the round, `t` is that round's barrier drop. Per series it also gives each map's number of rounds and the `t`
// of its round 1, so a coach can check a recording map by map. No absolute times, no positions, no other players.
import { WINDOWS, nearestCallout, normalizeKey } from "./aggregate.mjs";
import { SETUP_WINDOW } from "./setup_rules.mjs";

export const SCENES_SCHEMA_VERSION = 1;
export const SCENES_KIND = "match_scenes";

/** Same id as habitId() in web/src/prep/noteSync.ts. */
export const habitKey = (h) => [h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|");

const tenth = (s) => Math.round(s * 10) / 10;

/**
 * The cast that made this round count for the habit: the first cast in the round by that player with the habit's
 * ability and slot, standing nearest the habit's area, inside the habit's time window. Null when there is none.
 * @param {[string, number, string, string, string, number, number, number][]} casts [game, round, player, ability, slot, x, y, rel s]
 */
export function evidenceCast(h, gameId, round, casts, callouts) {
  const w = WINDOWS[h.window.index];
  if (!w) return null;
  let best = null;
  for (const c of casts) {
    const [g, n, pid, ability, slot, x, y, rel] = c;
    if (g !== gameId || n !== round || pid !== h.player.id) continue;
    if (normalizeKey(ability) !== h.ability.key || slot !== h.ability.slot) continue;
    if (!(rel >= w[0] && rel < w[1])) continue;
    if (nearestCallout(callouts, x, y)?.name !== h.area) continue;
    if (!best || rel < best[7]) best = c;
  }
  return best;
}

/**
 * @param {object} p
 * @param {object[]} p.candidates habits as in reminder_candidates.json (evidence with series_id, game_id, game_number, rounds)
 * @param {Record<string, {games: {game_id:string, game_number:number, map:string}[], rounds: {g:string, n:number, fe:number}[], casts: any[]}>} p.series
 *        per series id: its games, its rounds (barrier drop `fe` in ms) and its timed casts (readSeries tuples)
 * @param {Record<string, {name:string, x:number, y:number}[]>} p.callouts per lower-case map name
 * @param {string} p.targetSeriesId
 */
export function buildScenes({ candidates, series, callouts, targetSeriesId }) {
  const out = { schema_version: SCENES_SCHEMA_VERSION, kind: SCENES_KIND, target_series_id: targetSeriesId, series: {}, habits: {} };
  const stats = { rounds: 0, scenes: 0, noSeries: 0, noRound: 0, noCast: 0 };
  const zeroOf = new Map(); // series id -> ms of round 1's barrier drop on the first map, or null
  const zero = (sid) => {
    if (zeroOf.has(sid)) return zeroOf.get(sid);
    const s = series[sid];
    const games = s ? [...s.games].sort((a, b) => a.game_number - b.game_number) : [];
    const first = games[0];
    const r1 = first && s.rounds.find((r) => r.g === first.game_id && r.n === 1);
    const z = first && first.game_number === 1 && r1 ? r1.fe : null;
    zeroOf.set(sid, z);
    if (z !== null) {
      out.series[sid] = {
        maps: games.map((g) => {
          const rs = s.rounds.filter((r) => r.g === g.game_id);
          const one = rs.find((r) => r.n === 1);
          return { game: g.game_number, map: g.map.toLowerCase(), rounds: rs.length, t: one ? tenth((one.fe - z) / 1000) : null };
        }),
      };
    }
    return z;
  };
  for (const h of candidates) {
    const list = [];
    const setup = h.window.index === SETUP_WINDOW;
    for (const e of h.evidence) {
      for (const n of e.rounds) {
        stats.rounds++;
        const z = zero(e.series_id);
        if (z === null) {
          stats.noSeries++;
          continue;
        }
        const s = series[e.series_id];
        const r = s.rounds.find((x) => x.g === e.game_id && x.n === n);
        if (!r) {
          stats.noRound++;
          continue;
        }
        let at = r.fe;
        if (!setup) {
          const c = evidenceCast(h, e.game_id, n, s.casts, callouts[String(h.map).toLowerCase()] ?? []);
          if (!c) {
            stats.noCast++;
            continue;
          }
          at = r.fe + c[7] * 1000;
        }
        list.push({ series: e.series_id, game: e.game_number, round: n, t: tenth((at - z) / 1000) });
        stats.scenes++;
      }
    }
    out.habits[habitKey(h)] = list;
  }
  return { scenes: out, stats };
}
