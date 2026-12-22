// Pure aggregation for the supplemental reminder aggregates (no file or network access, so it can be
// tested with synthetic input). Used by pipeline/build_reminder_aggregates.mjs.
// Format: see web/src/reminders/aggregates.ts. Only counts are written: no round IDs, no positions, no events.

export const SCHEMA_VERSION = 1;
export const KIND = "reminder_aggregates";
export const CO_MIN_ROUNDS = 2; // a joint area+window count is listed only from this many rounds up
export const TOP_AREAS = 3;
export const TOP_CO = 3; // used only when the team file would exceed MAX_BYTES
export const MAX_BYTES = 400_000; // soft size limit per team file; the hard data-guard limit is 1 MB
// Seconds after barriers drop. Must equal WINDOWS in web/src/reminders/aggregates.ts.
// Casts at or after the last window's end (100 s) are in no window: they are counted in `casts` and
// reported separately as `outside_window`, so the four windows keep the meaning they have in the v2 snapshots.
export const WINDOWS = [
  [0, 20],
  [20, 40],
  [40, 60],
  [60, 100],
];

export function nearestCallout(callouts, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const c of callouts) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

// Same normalisation as normalizeKey() in web/src/reminders/aggregates.ts: "rare" and " Rare " are one key.
export const normalizeKey = (k) => String(k).trim().replace(/\s+/g, " ").toLowerCase();

const ASOF_KEYS = ["schema", "target_series_id", "cutoff_utc", "cutoff_source", "scope", "included_series", "included_games", "fingerprint"];
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
const isText = (v) => typeof v === "string" && v.trim() !== "";

/** Why an asof.json block cannot be copied into the output, or null when it is complete and consistent. Same rules as parseAsOf in aggregates.ts. */
export function asOfProblem(a) {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return "asof.json is not an object";
  if (a.schema !== 1) return "schema is not 1";
  const extra = Object.keys(a).filter((k) => !ASOF_KEYS.includes(k));
  if (extra.length) return `unknown field ${extra[0]}`;
  for (const k of ASOF_KEYS) if (!(k in a)) return `missing field ${k}`;
  if (!isText(a.target_series_id)) return "target_series_id is blank";
  const m = typeof a.cutoff_utc === "string" && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/.exec(a.cutoff_utc);
  if (!m) return "cutoff_utc is not an ISO UTC time";
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || t.getUTCHours() !== h) return "cutoff_utc is not a real time";
  if (a.cutoff_source !== "scheduled_start" && a.cutoff_source !== "first_game_started_at") return "cutoff_source is unknown";
  const sc = a.scope;
  if (sc === null || typeof sc !== "object" || Array.isArray(sc)) return "scope is not an object";
  if (Object.keys(sc).some((k) => k !== "leagues" && k !== "season")) return "unknown scope field";
  if (!Array.isArray(sc.leagues) || sc.leagues.length === 0 || !sc.leagues.every(isText)) return "scope.leagues is empty or blank";
  if (!Number.isInteger(sc.season) || sc.season < 2000 || sc.season > 2100) return "scope.season is not a year";
  if (!isCount(a.included_series) || !isCount(a.included_games)) return "included counts are not counts";
  if (a.included_series === 0 ? a.included_games !== 0 : a.included_games < a.included_series) return "included_games is impossible for included_series";
  if (typeof a.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(a.fingerprint)) return "fingerprint is not lower-case sha256 hex";
  return null;
}

// Known side values in the GRID round state. Anything else is skipped and counted, never defaulted.
const SIDE = { attacker: "attack", defender: "defense" };

/**
 * @param {object} input
 * @param {string} input.teamId
 * @param {{game_id:string, map:string}[]} input.games   valid games of this team
 * @param {Map<string, {g:string, n:number, sides:Record<string,string>, w:string|null}[]>} input.rounds  game -> rounds
 * @param {Map<string, [string, number, string, string, string, number, number, number][]>} input.casts
 *        game -> [game, round, player, ability, slot, x, y, seconds after barriers drop]
 * @param {Map<string, {player_id:string, character_name:string}[]>} input.roster  game -> this team's players
 * @param {Record<string, {name:string,x:number,y:number}[]>} input.callouts  map -> callouts
 * @param {(agent:string, slot:string, key:string) => string|null} [input.abilityName]  display name, same rule as the v2 snapshots
 * @param {object|null} [input.asOf]  contents of asof.json (copied as `as_of`), or null for a full-season build
 * @param {number} [input.maxBytes]  every setup with 2+ rounds is kept unless the file would be larger than this
 * @returns {{ file: object, violations: string[], stats: {unknownSideRounds:number, noSideRounds:number} }}
 */
export function buildTeamAggregates(input) {
  const { maxBytes = MAX_BYTES } = input;
  const full = buildOnce(input, Infinity);
  return JSON.stringify(full.file).length > maxBytes ? buildOnce(input, TOP_CO) : full;
}

function buildOnce({ teamId, games, rounds, casts, roster, callouts, abilityName = () => null, asOf = null, teamContext = null }, coCap) {
  if (asOf !== null) {
    const problem = asOfProblem(asOf);
    if (problem) throw new Error(`asof.json cannot be used: ${problem}`);
  }
  const violations = [];
  const stats = { unknownSideRounds: 0, noSideRounds: 0 };
  const byMap = new Map();
  for (const g of games) {
    if (!byMap.has(g.map)) byMap.set(g.map, []);
    byMap.get(g.map).push(g);
  }
  const maps = [];
  for (const [mapName, mg] of [...byMap].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    // Verified rounds: this team's side is known and the round has a winner (same rule as the v2 snapshots).
    const roundSide = new Map(); // "<game>:<n>" -> side
    for (const g of mg) {
      for (const r of rounds.get(g.game_id) ?? []) {
        const raw = r.sides?.[teamId];
        if (!r.w) continue;
        if (!raw) {
          stats.noSideRounds++;
          continue;
        }
        const side = Object.hasOwn(SIDE, raw) ? SIDE[raw] : undefined;
        if (!side) {
          stats.unknownSideRounds++; // verified against known values: never default to defense
          continue;
        }
        roundSide.set(`${g.game_id}:${r.n}`, side);
      }
    }
    // Eligible rounds: distinct rounds the player was on the agent and side, with or without casts, no threshold.
    const players = new Map(); // "<player>|<agent>|<side>" -> {rounds:Set, abilities:Map}
    const agentOf = new Map(); // "<game>|<player>" -> agent
    for (const g of mg) {
      for (const p of roster.get(g.game_id) ?? []) {
        const agent = p.character_name.toLowerCase();
        agentOf.set(`${g.game_id}|${p.player_id}`, agent);
        for (const r of rounds.get(g.game_id) ?? []) {
          const side = roundSide.get(`${g.game_id}:${r.n}`);
          if (!side) continue;
          const k = `${p.player_id}|${agent}|${side}`;
          if (!players.has(k)) players.set(k, { player_id: p.player_id, agent, side, rounds: new Set(), abilities: new Map() });
          players.get(k).rounds.add(`${g.game_id}:${r.n}`);
        }
      }
    }
    for (const g of mg) {
      for (const c of casts.get(g.game_id) ?? []) {
        const [gid, n, pid, ability, slot, x, y, rel] = c;
        const agent = agentOf.get(`${gid}|${pid}`);
        const side = roundSide.get(`${gid}:${n}`);
        if (!agent || !side) continue;
        const pl = players.get(`${pid}|${agent}|${side}`);
        if (!pl) continue;
        const ak = `${normalizeKey(ability)}|${slot}`;
        if (!pl.abilities.has(ak)) {
          pl.abilities.set(ak, { key: normalizeKey(ability), slot, agent, casts: 0, rounds: new Set(), areas: new Map(), co: new Map(), outside: { casts: 0, rounds: new Set() } });
        }
        const ab = pl.abilities.get(ak);
        const round = `${gid}:${n}`;
        ab.casts++;
        ab.rounds.add(round);
        if (rel >= WINDOWS[WINDOWS.length - 1][1]) {
          ab.outside.casts++;
          ab.outside.rounds.add(round);
        }
        const area = nearestCallout(callouts[mapName] ?? [], x, y)?.name ?? null;
        if (area === null) continue; // unknown area: counted in casts, listed in no area
        const a = ab.areas.get(area) ?? { casts: 0, rounds: new Set() };
        a.casts++;
        a.rounds.add(round);
        ab.areas.set(area, a);
        const w = WINDOWS.findIndex(([lo, hi]) => rel >= lo && rel < hi);
        if (w >= 0) {
          if (!ab.co.has(`${area}|${w}`)) ab.co.set(`${area}|${w}`, { rounds: new Set(), games: new Set() });
          ab.co.get(`${area}|${w}`).rounds.add(round);
          ab.co.get(`${area}|${w}`).games.add(gid);
        }
      }
    }

    const outPlayers = [];
    for (const pl of [...players.values()].sort((a, b) => (a.player_id + a.agent + a.side < b.player_id + b.agent + b.side ? -1 : 1))) {
      const eligible = pl.rounds.size;
      const abilities = [];
      let bad = false;
      for (const ab of [...pl.abilities.values()].sort((a, b) => (a.key + a.slot < b.key + b.slot ? -1 : 1))) {
        if (ab.rounds.size > ab.casts || ab.rounds.size > eligible) {
          violations.push(`${mapName}/${pl.player_id}/${pl.agent}/${pl.side}/${ab.key}: rounds_with_cast ${ab.rounds.size} vs casts ${ab.casts}, eligible ${eligible}`);
          bad = true;
          break;
        }
        const allAreas = [...ab.areas].map(([area, v]) => [area, v.casts, v.rounds.size]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
        const areas = allAreas.slice(0, TOP_AREAS);
        const co = [...ab.co]
          .map(([k, v]) => {
            const [area, w] = k.split("|");
            return [area, Number(w), v.rounds.size, v.games.size];
          })
          .filter((c) => c[2] >= CO_MIN_ROUNDS)
          // rounds, then distinct games, then name: so a cap never pushes out a setup seen in more games
          .sort((a, b) => b[2] - a[2] || b[3] - a[3] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[1] - b[1]);
        const coKept = co.slice(0, coCap);
        const name = abilityName(ab.agent, ab.slot, ab.key);
        abilities.push({
          key: ab.key,
          ...(name ? { name } : {}),
          slot: ab.slot,
          casts: ab.casts,
          rounds_with_cast: ab.rounds.size,
          areas,
          co: coKept,
          co_dropped: co.length - coKept.length,
          areas_dropped: allAreas.length - areas.length,
          outside_window: [ab.outside.casts, ab.outside.rounds.size],
        });
      }
      if (bad) continue; // an impossible count means the denominator cannot be trusted: leave the player out (unknown)
      outPlayers.push({ player_id: pl.player_id, agent: pl.agent, side: pl.side, eligible_rounds: eligible, abilities });
    }
    maps.push({ map: mapName, players: outPlayers });
  }
  return { file: { schema_version: SCHEMA_VERSION, kind: KIND, team_id: teamId, co_min_rounds: CO_MIN_ROUNDS, as_of: asOf, team_context: teamContext, maps }, violations, stats };
}

/**
 * Who a reminder may cover: the team's most recent match before the cutoff, on the maps of the current pool.
 * Pure. Games on or after the cutoff never count. Returns null when the team has no match before the cutoff.
 * @param {object} input
 * @param {string} input.teamId
 * @param {string} input.cutoffUtc  ISO time; only games that STARTED before it count
 * @param {Map<string, {event:string}>} input.series  series id -> event (the stage)
 * @param {{series_id:string, game_id:string, map:string, started_at:string}[]} input.games  every valid game of the league
 * @param {Map<string, {team_id:string, player_id:string}[]>} input.rosters  game id -> roster rows
 * @param {Map<string, {map:string}[]>} input.vetoes  series id -> vetoed or picked maps (partial: only some series have them)
 * @param {string} [input.stage]  the stage (event) to take the pool from; default: the stage of the league's latest game before the cutoff
 */
export function buildContext({ teamId, cutoffUtc, series, games, rosters, vetoes, stage }) {
  const cut = Date.parse(cutoffUtc);
  const before = games.filter((g) => Date.parse(g.started_at) < cut);
  const mine = before.filter((g) => (rosters.get(g.game_id) ?? []).some((r) => r.team_id === teamId));
  if (!mine.length) return null;
  const lastAt = new Map(); // series id -> latest game start of this team
  for (const g of mine) lastAt.set(g.series_id, Math.max(lastAt.get(g.series_id) ?? 0, Date.parse(g.started_at)));
  const [lastSeries] = [...lastAt].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  const lineup = new Set();
  for (const g of mine) {
    if (g.series_id !== lastSeries) continue;
    for (const r of rosters.get(g.game_id) ?? []) if (r.team_id === teamId) lineup.add(r.player_id);
  }
  const latest = before.reduce((a, g) => (!a || Date.parse(g.started_at) > Date.parse(a.started_at) ? g : a), null);
  const stageName = stage ?? series.get(latest.series_id)?.event ?? null;
  const pool = new Set();
  for (const g of before) if (series.get(g.series_id)?.event === stageName) pool.add(g.map);
  for (const [sid, list] of vetoes) {
    if (series.get(sid)?.event !== stageName) continue;
    const ends = before.filter((g) => g.series_id === sid);
    if (!ends.length) continue; // a series that had not started before the cutoff is not known yet
    for (const v of list) pool.add(v.map);
  }
  return { last_series_id: lastSeries, last_lineup: [...lineup].sort(), pool_maps: [...pool].sort(), stage: stageName };
}
