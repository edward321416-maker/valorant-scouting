// Pure counting for the scouting snapshots (build_web_snapshots.mjs): utility set up before the round
// (`maps[].setup_utility[]`) and in how many games each repeated pattern was seen (`n_games`, `of_games`).
// No file or network access, so it can be tested with invented input (pipeline/tests/snapshot_patterns.test.mjs).

import { keptSetupCasts } from "./reminders/setup_rules.mjs";

export const MIN_SETUP_CASTS = 5; // same floor as the utility[] rows
export const MAX_SETUP_AREAS = 5;
export const TENDENCY_CAP = 12; // the first 12 patterns, as before
export const MIN_PATTERN_GAMES = 3; // patterns seen in this many games are kept beyond the cap

const gameOf = (roundKey) => roundKey.slice(0, roundKey.lastIndexOf(":"));

/** Games ("<game>:<round>" keys -> distinct games). */
export const gamesOf = (roundKeys) => new Set([...roundKeys].map(gameOf));

/**
 * One row per player x agent x ability x side with at least MIN_SETUP_CASTS kept setup casts.
 * @param {object} a
 * @param {[string, number, string, string, string, number, number, number][]} a.casts setup casts of this map's games, any team
 * @param {string} a.team team id
 * @param {Map<string, {agent:string, team:string, name:string}>} a.who "<game>|<player>" -> roster entry
 * @param {Map<string, string>} a.sideOf "<game>:<round>" -> this team's side (rounds with a winner only)
 * @param {Map<string, number>} a.ofRounds "<player>|<agent>|<side>" -> rounds played with a start event
 * @param {(x:number, y:number) => string} a.place nearest callout name
 * @param {(x:number, y:number) => number} a.cell grid index, or -1 off the grid
 * @param {(agent:string, slot:string, ability:string) => string} a.abilityName display name
 * @param {number} a.gridSize
 */
export function setupUtilityRows({ casts, team, who, sideOf, ofRounds, place, cell, abilityName, gridSize }) {
  const groups = new Map();
  for (const c of keptSetupCasts(casts)) {
    const [gid, n, pid, ability, slot, x, y] = c;
    const pl = who.get(`${gid}|${pid}`);
    if (!pl || pl.team !== team) continue;
    const round = `${gid}:${n}`;
    const side = sideOf.get(round);
    if (!side) continue;
    const k = `${pid}|${pl.agent}|${ability}|${side}`;
    if (!groups.has(k)) groups.set(k, { player_id: pid, player_name: pl.name, agent: pl.agent, ability: abilityName(pl.agent, slot, ability), slot, side, casts: [] });
    groups.get(k).casts.push({ round, x, y });
  }
  const rows = [];
  for (const g of groups.values()) {
    if (g.casts.length < MIN_SETUP_CASTS) continue;
    const cells = new Map();
    const areaRounds = new Map(); // callout -> Set(rounds): a place counts once per round
    for (const c of g.casts) {
      const i = cell(c.x, c.y);
      if (i >= 0) cells.set(i, (cells.get(i) ?? 0) + 1);
      const area = place(c.x, c.y) ?? "?";
      if (!areaRounds.has(area)) areaRounds.set(area, new Set());
      areaRounds.get(area).add(c.round);
    }
    const areas = [...areaRounds]
      .map(([area, rs]) => [area, rs.size])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_SETUP_AREAS);
    rows.push({
      player_id: g.player_id,
      player_name: g.player_name,
      agent: g.agent,
      ability: g.ability,
      slot: g.slot,
      side: g.side,
      n_casts: g.casts.length,
      n_rounds: new Set(g.casts.map((c) => c.round)).size,
      of_rounds: ofRounds.get(`${g.player_id}|${g.agent}|${g.side}`) ?? 0,
      top_area: areas[0][0],
      areas,
      grid: { size: gridSize, cells: [...cells.entries()].sort((a, b) => a[0] - b[0]) },
    });
  }
  return rows.sort((a, b) => b.n_casts - a.n_casts);
}

/**
 * Rounds each player played on each agent and side, and in which games; `ofRounds` leaves out rounds whose start
 * event is missing (no setup cast can be placed in them). `missingStart` counts those rounds once each, per team.
 * @param {{game_id:string}[]} games this team's games on the map
 * @param {(gid:string) => {n:number, fs:number|null}[]} roundsOf
 * @param {(gid:string) => {player_id:string, character_name:string}[]} playersOf this team's players in a game
 * @param {Map<string, string>} sideOf "<game>:<round>" -> side
 */
export function eligibleRounds(games, roundsOf, playersOf, sideOf) {
  const rounds = new Map(); // "<player>|<agent>|<side>" -> rounds (all), as before
  const ofRounds = new Map(); // same, rounds with a start event
  const games_ = new Map(); // same key -> Set(games)
  let missingStart = 0;
  for (const g of games) {
    const list = roundsOf(g.game_id);
    for (const r of list) if (sideOf.has(`${g.game_id}:${r.n}`) && r.fs == null) missingStart++;
    for (const p of playersOf(g.game_id)) {
      for (const r of list) {
        const side = sideOf.get(`${g.game_id}:${r.n}`);
        if (!side) continue;
        const k = `${p.player_id}|${p.character_name.toLowerCase()}|${side}`;
        rounds.set(k, (rounds.get(k) ?? 0) + 1);
        if (r.fs != null) ofRounds.set(k, (ofRounds.get(k) ?? 0) + 1);
        if (!games_.has(k)) games_.set(k, new Set());
        games_.get(k).add(g.game_id);
      }
    }
  }
  return { rounds, ofRounds, games: games_, missingStart };
}

/**
 * The patterns a map keeps: the first TENDENCY_CAP of `sorted` with ids 1..12, as before; then, in the same order,
 * the ones the cap cut that were seen in at least MIN_PATTERN_GAMES games, with the next ids.
 */
export function capTendencies(sorted, mapName) {
  const head = sorted.slice(0, TENDENCY_CAP);
  const tail = sorted.slice(TENDENCY_CAP).filter((t) => t.n_games >= MIN_PATTERN_GAMES);
  return [...head, ...tail].map((t, i) => ({ id: `${mapName}-${i + 1}`, ...t }));
}

// In how many games a pattern happened at least once (`n_games`) and could have (`of_games`), per kind.

/** utility: the games of the rounds that showed it / games with an eligible round of that player, agent and side. */
export const utilityGames = (roundKeys, eligibleGames) => ({ n_games: gamesOf(roundKeys).size, of_games: eligibleGames?.size ?? 0 });

/** site and pistol: games with a plant on `site` / games with any such plant. `plants`: [{game, site}]. */
export const plantGames = (plants, site) => ({
  n_games: new Set(plants.filter((p) => p.site === site).map((p) => p.game)).size,
  of_games: new Set(plants.map((p) => p.game)).size,
});

/** comp: games with that lineup / games on the map. `lineups`: [{game, key}] (games with five players). */
export const compGames = (lineups, key, mapGames) => ({
  n_games: new Set(lineups.filter((l) => l.key === key).map((l) => l.game)).size,
  of_games: mapGames,
});
