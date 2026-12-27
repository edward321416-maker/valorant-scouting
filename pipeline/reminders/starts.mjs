// Where the habit player's four teammates stood when the barriers dropped, in each evidence round of a habit, and
// (attack habits) which site the spike went to. Pure: no file or network access, so it can be tested with invented events.
//
// The `round-ended-freezetime` event carries the game state with every player's position (seriesState, else
// seriesStateDelta). RoundStartReader takes the parsed envelopes of ONE series feed and keeps only the wanted rounds;
// buildStarts turns them into match_starts.json. The spike is the round's first completed plant until the next round
// starts, so a plant after the round was already won (the defenders all dead) counts too: it still shows where the
// attack went. GRID's take-backs count:
// `round-!ended-freezetime` drops that round (a new attempt counts again) and `player-!completed-plantBomb` drops the plant.
// Nothing missing is guessed: a round without all four positions gives no entry, a plant without a position is "?".
// Positions leave this module only as minimap [u, v] ratios.
import { nearestCallout } from "./aggregate.mjs";
import { habitKey } from "./scenes.mjs";

export const STARTS_SCHEMA_VERSION = 1;
export const STARTS_KIND = "match_starts";

/** "A Lobby" -> "A"; "Mid Bottom", "Attacker Cave" -> null. */
export const areaLetter = (area) => /^([ABC]) /.exec(String(area))?.[1] ?? null;

const SITES = new Set(["A Site", "B Site", "C Site"]);
/** The letter of the site callout nearest to a plant; null when the map has no site callouts. */
export function siteOf(callouts, x, y) {
  return nearestCallout(callouts.filter((c) => SITES.has(c.name)), x, y)?.name[0] ?? null;
}

const num = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * The teams of one game at the barrier drop: [{id, side, players: [{id, x, y}]}], x and y null when a player has no
 * position. Looks in seriesState first and uses seriesStateDelta when the state has no positions for that game.
 * Null when neither has the game.
 */
export function freezeEndTeams(e, gameId) {
  const fromState = (st) => {
    const g = st?.games?.find((x) => x?.id === gameId);
    if (!g || !Array.isArray(g.teams)) return null;
    return g.teams.map((t) => ({
      id: String(t.id),
      side: t.side ?? null,
      players: (t.players ?? []).map((p) => {
        const pos = p?.position;
        const ok = pos && num(pos.x) && num(pos.y);
        return { id: String(p.id), x: ok ? pos.x : null, y: ok ? pos.y : null };
      }),
    }));
  };
  const hasPos = (ts) => ts && ts.some((t) => t.players.some((p) => p.x !== null));
  const a = fromState(e.seriesState);
  if (hasPos(a)) return a;
  const b = fromState(e.seriesStateDelta);
  if (hasPos(b)) return b;
  return a ?? b;
}

/**
 * Reads the parsed envelopes of one series feed in order. `wanted`: "gameId:round" keys. A restarted round replaces the
 * earlier attempt (as readSeries does); the plant is the first `player-completed-plantBomb` after the round's barrier
 * drop and before the next round starts (a plant after the last defender died, when the round is already won, still
 * shows where the attack went). A `round-!ended-freezetime` removes the round, a `player-!completed-plantBomb` its plant. result(): Map "game:round" -> {teams, plant: null | {x, y} (null coordinates: no position)}.
 */
export class RoundStartReader {
  constructor(wanted) {
    this.wanted = wanted;
    this.rounds = new Map();
    this.game = null;
    this.open = null; // key of the round whose barrier dropped last, until the next round starts
  }
  push(env) {
    for (const e of env?.events ?? []) {
      if (e.type === "game-started-round") {
        this.game = e.actor?.id ?? null;
        this.open = null;
      } else if (e.type === "round-ended-freezetime" && this.game) {
        const n = e.actor?.state?.sequenceNumber;
        const key = `${this.game}:${n}`;
        this.open = null;
        if (!this.wanted.has(key)) continue;
        this.rounds.set(key, { teams: freezeEndTeams(e, this.game), plant: null });
        this.open = key;
      } else if (e.type === "round-!ended-freezetime" && this.game) {
        // the round was taken back (a restarted map): its entry goes; if it is played again, that attempt counts
        this.rounds.delete(`${this.game}:${e.actor?.state?.sequenceNumber}`);
        this.open = null;
      } else if (e.type === "round-started-freezetime") {
        this.open = null;
      } else if (e.type === "player-!completed-plantBomb" && this.open) {
        const r = this.rounds.get(this.open);
        if (r) r.plant = null; // taken back: a later real plant counts
      } else if (e.type === "player-completed-plantBomb" && this.open) {
        const r = this.rounds.get(this.open);
        if (r.plant) continue;
        const pos = e.actor?.state?.game?.position;
        r.plant = pos && num(pos.x) && num(pos.y) ? { x: pos.x, y: pos.y } : { x: null, y: null };
      }
    }
  }
  result() {
    return this.rounds;
  }
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * @param {object} p
 * @param {object[]} p.candidates habits as in reminder_candidates.json
 * @param {Record<string, Map<string, {teams: any[]|null, plant: null|{x:number|null, y:number|null}}>>} p.rounds per series id, RoundStartReader results
 * @param {Record<string, {name:string, x:number, y:number}[]>} p.callouts per lower-case map name
 * @param {Record<string, (x:number, y:number) => string|null>} p.areaAt per lower-case map name
 * @param {(map:string, x:number, y:number) => [number, number] | null} p.toUV game units -> minimap ratio
 * @param {string} p.targetSeriesId
 */
export function buildStarts({ candidates, rounds, callouts, areaAt, toUV, targetSeriesId }) {
  const out = { schema_version: STARTS_SCHEMA_VERSION, kind: STARTS_KIND, target_series_id: targetSeriesId, habits: {} };
  const stats = { rounds: 0, entries: 0, noRound: 0, noPositions: 0, noTeam: 0, plants: 0, plantNoPosition: 0, noPlant: 0 };
  for (const h of candidates) {
    const list = [];
    const map = String(h.map).toLowerCase();
    const cs = callouts[map] ?? [];
    const areaOf = areaAt[map] ?? (() => null);
    const letter = areaLetter(h.area);
    const attack = h.side === "attack";
    for (const e of h.evidence) {
      for (const n of e.rounds) {
        stats.rounds++;
        const r = rounds[e.series_id]?.get(`${e.game_id}:${n}`);
        if (!r || !r.teams) {
          stats.noRound++;
          continue;
        }
        const team = r.teams.find((t) => t.players.some((p) => p.id === String(h.player.id)));
        if (!team) {
          stats.noTeam++;
          continue;
        }
        const others = team.players.filter((p) => p.id !== String(h.player.id));
        const uv = others.map((p) => (p.x === null ? null : toUV(map, p.x, p.y)));
        if (others.length !== 4 || uv.some((x) => !x)) {
          stats.noPositions++;
          continue;
        }
        const entry = {
          series: e.series_id,
          game: e.game_number,
          round: n,
          mates: uv.map(([u, v]) => [r3(u), r3(v)]),
          near: letter === null ? null : others.filter((p) => areaLetter(areaOf(p.x, p.y)) === letter).length,
        };
        if (attack) {
          if (!r.plant) {
            entry.spike = null;
            stats.noPlant++;
          } else if (r.plant.x === null) {
            entry.spike = "?";
            stats.plantNoPosition++;
          } else {
            entry.spike = siteOf(cs, r.plant.x, r.plant.y) ?? "?";
            if (entry.spike === "?") stats.plantNoPosition++;
            else stats.plants++;
          }
        }
        list.push(entry);
        stats.entries++;
      }
    }
    out.habits[habitKey(h)] = list;
  }
  return { starts: out, stats };
}
