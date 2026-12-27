// Reminder candidates for one team, from matches played before an as-of cutoff. Pure: no file or network access.
// Pre-match information only: the match's own outcome never enters here (see outcome.mjs, a separate step).
//
// A candidate is a setup (agent, map, side, ability, area, time window) that a player of the team's LAST lineup repeats,
// on a map of the current pool. The default filter lives in DEFAULT_FILTER, one object that is easy to change.
// The league rate is information next to a candidate, never a filter (the backtest showed it does not predict a return).
import { WINDOWS } from "./aggregate.mjs";
import { DEFAULT_FILTER, KIND_ORDER, OTHERS, kindOf } from "./candidate_config.mjs";
import { SETUP_LABEL, SETUP_WINDOW } from "./setup_rules.mjs";
import { History, lastLineupAndPool } from "./backtest_setups.mjs";

export const SCHEMA_VERSION = 1;
export const KIND = "reminder_candidates";
export { DEFAULT_FILTER, KIND_ORDER, OTHERS, kindOf };
const SPOT_MEANING = "where the player stood when casting, one place per round (the first cast); the pin is where they stood most often; not where the ability landed";
const EPS = 1e-9;

/**
 * Builds the shared history and evidence index once for all teams.
 * `cutoff` is a UTC timestamp in ms; null keeps every game.
 * Returns `{ history, seen, stage }` or null when no game is known.
 */
export function knownGames(series, cutoff = null) {
  // Only games that started before the cutoff (or every game when cutoff is null); a series is kept with those games.
  const known = [];
  for (const s of series) {
    const games = cutoff == null ? s.games : s.games.filter((g) => Date.parse(g.started_at) < cutoff);
    if (!games.length) continue;
    const starts = games.map((g) => Date.parse(g.started_at));
    known.push({ ...s, games, startMs: Math.min(...starts), endMs: Math.max(...starts) }); // endMs orders matches only
  }
  if (!known.length) return null;
  const history = new History();
  for (const s of [...known].sort((a, b) => a.endMs - b.endMs)) history.add(s);
  const stage = known.reduce((a, s) => (s.endMs > a.endMs ? s : a)).event;

  // Evidence index: every game in which a player showed a setup, independent of which team is being scouted.
  const seen = new Map(); // "player|agent|map|side|combo" -> entries
  for (const s of known) {
    for (const g of s.games) {
      for (const p of g.players) {
        for (const [combo, d] of Object.entries(p.detail ?? {})) {
          const k = `${p.player_id}|${p.agent}|${g.map}|${p.side}|${combo}`;
          if (!seen.has(k)) seen.set(k, []);
          const opp = Object.entries(g.teams ?? {}).find(([id]) => id !== p.team_id);
          const teamId = p.team_id != null ? String(p.team_id) : null;
          const teamName = p.team_id != null ? (g.teams?.[p.team_id] ?? null) : null;
          seen.get(k).push({
            at: g.started_at,
            game_id: g.game_id,
            series_id: s.id,
            opponent: opp?.[1] ?? null,
            opponent_id: opp?.[0] ?? null,
            game_number: g.game_number ?? null,
            rounds: [...d.rounds].sort((a, b) => a - b),
            eligible_rounds: p.elig,
            positions: d.at,
            map: g.map,
            team_id: teamId,
            team_name: teamName,
          });
        }
      }
    }
  }
  return { history, seen, stage };
}

/**
 * Candidate and near-miss rows for one team from a shared `knownGames()` result.
 * `lineup`: iterable of player ids; `pool`: Set of maps.
 */
export function candidateRows(known, { teamId, lineup, pool, names, abilityName, toUV, filter = DEFAULT_FILTER }) {
  const { history, seen } = known;
  const tid = String(teamId);
  const rows = [];
  for (const player of lineup) {
    for (const pk of history.byPlayer.get(player) ?? []) {
      const [, agent, map, side] = pk.split("|");
      if (!pool.has(map)) continue;
      const h = history.player.get(pk);
      if (h.elig < filter.minEligible) continue;
      for (const [combo, c] of h.combos) {
        const rate = c.n / h.elig;
        const games = c.games.size;
        const fails = [];
        if (rate < filter.minRate - EPS) fails.push("rate");
        if (games < filter.minGames) fails.push("games");
        const near = fails.length === 1 && rate >= filter.minRate - filter.nearMiss.rateSlack - EPS && games >= filter.minGames - filter.nearMiss.gamesSlack;
        if (fails.length && !near) continue;
        const parts = combo.split("|");
        const w = Number(parts.at(-1));
        const [key, slot] = parts;
        const area = parts.slice(2, -1).join("|");
        const ams = `${agent}|${map}|${side}`;
        const o = history.others(teamId, player, ams, combo, OTHERS);
        const others = { value: { games: o.games, used: o.used, share: o.games ? o.used / o.games : null, min_rounds: OTHERS.minElig, used_from_share: OTHERS.usedShare }, kind: kindOf(o.games ? o.used / o.games : null, o.games) };
        const ev = (seen.get(`${player}|${agent}|${map}|${side}|${combo}`) ?? []).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.game_id < b.game_id ? -1 : 1));
        rows.push({
          fails,
          row: {
            player: { id: player, name: names[player] ?? null },
            agent, map, side,
            ability: { key, slot, name: abilityName(agent, slot, key) },
            area,
            window: windowOf(w),
            rounds_seen: c.n,
            eligible_rounds: h.elig,
            rate,
            games,
            first_seen: ev[0]?.at ?? null,
            last_seen: ev.at(-1)?.at ?? null,
            league: history.league(teamId, player, `${agent}|${map}|${side}`, combo),
            others: others.value,
            kind: others.kind,
            // `team` only on a game for another team, so evidence of the scouted team stays as it was.
            evidence: ev.map((e) => ({
              date: e.at,
              game_id: e.game_id,
              series_id: e.series_id,
              opponent: e.opponent,
              game_number: e.game_number,
              rounds: e.rounds,
              eligible_rounds: e.eligible_rounds,
              ...(e.team_id != null && e.team_id !== tid ? { team: { id: e.team_id, name: e.team_name } } : {}),
            })),
            spot: spot(ev, toUV),
          },
        });
      }
    }
  }
  const order = (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.rate - a.rate || b.games - a.games || b.eligible_rounds - a.eligible_rounds || (a.player.id < b.player.id ? -1 : a.player.id > b.player.id ? 1 : 0) || (`${a.map}${a.agent}${a.side}${a.ability.key}${a.area}${a.window.index}` < `${b.map}${b.agent}${b.side}${b.ability.key}${b.area}${b.window.index}` ? -1 : 1);
  return {
    candidates: rows.filter((r) => !r.fails.length).map((r) => r.row).sort(order),
    near_misses: rows.filter((r) => r.fails.length).map((r) => ({ ...r.row, fails: r.fails })).sort(order),
  };
}

/**
 * @param {object} p
 * @param {string} p.teamId
 * @param {{id:string, event:string, vetoes?:string[], games:object[]}[]} p.series games carry players with `detail` (see aggregateGame)
 * @param {object} p.asOf the asof.json block of the data folder (required)
 * @param {Record<string,string>} p.names player id -> name
 * @param {(agent:string, slot:string, key:string)=>string} p.abilityName
 * @param {(map:string, x:number, y:number)=>[number,number]|null} p.toUV game units -> minimap ratio
 * @param {typeof DEFAULT_FILTER} [p.filter]
 */
export function buildCandidates({ teamId, series, asOf, names, abilityName, toUV, filter = DEFAULT_FILTER }) {
  if (!asOf || typeof asOf.cutoff_utc !== "string" || Number.isNaN(Date.parse(asOf.cutoff_utc))) throw new Error("buildCandidates needs an as_of block with a cutoff_utc");
  const cutoff = Date.parse(asOf.cutoff_utc);
  const head = { schema_version: SCHEMA_VERSION, kind: KIND, team_id: teamId, as_of: asOf, filter, context: null, candidates: [], near_misses: [] };

  const known = knownGames(series, cutoff);
  if (!known) return head;
  const ctx = lastLineupAndPool(known.history, teamId, known.stage);
  if (!ctx) return head;
  head.context = { last_series_id: ctx.lastSeriesId, last_lineup: [...ctx.lineup].sort(), pool_maps: [...ctx.pool].sort(), stage: known.stage };
  const { candidates, near_misses } = candidateRows(known, { teamId, lineup: ctx.lineup, pool: ctx.pool, names, abilityName, toUV, filter });
  head.candidates = candidates;
  head.near_misses = near_misses;
  return head;
}

function windowOf(w) {
  if (w === SETUP_WINDOW) return { index: w, label: SETUP_LABEL, from_s: null, to_s: 0 };
  return { index: w, label: `${WINDOWS[w][0]}-${WINDOWS[w][1]} s after the barrier drops`, from_s: WINDOWS[w][0], to_s: WINDOWS[w][1] };
}

/** One caster position per round. The pin is the observed position with the most neighbours within two metres. */
export function spot(ev, toUV) {
  const pts = [];
  for (const e of ev) for (const [x, y] of e.positions) {
    const uv = toUV(e.map, x, y);
    if (uv && uv.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) pts.push({ x, y, uv });
  }
  if (!pts.length) return null;
  let pin = pts[0];
  let near = 0;
  let closestSum = Infinity;
  for (const p of pts) {
    let count = 0;
    let sum = 0;
    for (const q of pts) {
      const distanceSquared = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (distanceSquared <= 200 ** 2) {
        count++;
        sum += Math.sqrt(distanceSquared);
      }
    }
    if (count > near || (count === near && sum < closestSum)) {
      pin = p;
      near = count;
      closestSum = sum;
    }
  }
  const [u, v] = pin.uv;
  const points = pts.map((p) => p.uv.map((r) => Math.round(r * 1000) / 1000))
    .sort(([u1, v1], [u2, v2]) => u1 - u2 || v1 - v2);
  return { u, v, near, points, meaning: SPOT_MEANING };
}
