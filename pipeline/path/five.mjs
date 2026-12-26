// Which games count for a team in a season, its latest line-up, and the five agents it played per map.
// Pure: no file or network access, and no knowledge of "a match" (cutoff and exceptSeries are optional).
import { playedRows, validGames } from "../team_index.mjs";

const PLACEHOLDER_NAME = /^Player \d+$/;

const newerFirst = (a, b) => {
  const ta = Date.parse(a.date);
  const tb = Date.parse(b.date);
  if (ta !== tb) return tb - ta;
  return b.game_number - a.game_number;
};

const compKey = (five) =>
  five
    .map((p) => p.agent)
    .sort()
    .join("|");

/**
 * Valid games of one team in a calendar year (UTC), optionally before a cutoff and excluding one series.
 * All leagues count. A game without exactly five active players with an agent and a real name is left out.
 * @returns {{ games: Array<{date:string, series_id:string, game_id:string, game_number:number, map:string, opponent:string, five:Array<{id:string, name:string, agent:string}>}>, left_out: number }}
 */
export function teamGames({ games, rosters, teamId, season, cutoff = null, exceptSeries = null }) {
  const tid = String(teamId);
  const yr = season == null ? null : Number(season);
  const cutoffMs = cutoff == null ? null : Date.parse(cutoff);
  const skipSeries = exceptSeries == null ? null : String(exceptSeries);

  const valid = validGames(games);
  const gameById = new Map();
  for (const g of valid) {
    if (!gameById.has(g.game_id)) gameById.set(g.game_id, g);
  }
  const rows = playedRows(rosters, gameById);
  const byGame = new Map();
  for (const r of rows) {
    if (String(r.team_id) !== tid) continue;
    if (!byGame.has(r.game_id)) byGame.set(r.game_id, []);
    byGame.get(r.game_id).push(r);
  }

  const out = [];
  let left_out = 0;
  for (const g of gameById.values()) {
    const isT1 = String(g.team1_id) === tid;
    const isT2 = String(g.team2_id) === tid;
    if (!isT1 && !isT2) continue;
    const ms = Date.parse(g.started_at);
    if (!Number.isFinite(ms)) continue;
    if (yr !== null && new Date(ms).getUTCFullYear() !== yr) continue;
    if (skipSeries !== null && String(g.series_id) === skipSeries) continue;
    if (cutoffMs !== null && !(ms < cutoffMs)) continue;

    const rs = byGame.get(g.game_id) ?? [];
    const uniqueIds = new Set(rs.map((r) => String(r.player_id)));
    const ok =
      rs.length === 5 &&
      uniqueIds.size === 5 &&
      rs.every((r) => {
        const name = String(r.player_name ?? "").trim();
        const agent = String(r.character_name ?? "").trim();
        return name !== "" && !PLACEHOLDER_NAME.test(name) && agent !== "";
      });
    if (!ok) {
      left_out++;
      continue;
    }

    const five = rs
      .map((r) => ({
        id: String(r.player_id),
        name: String(r.player_name).trim(),
        agent: String(r.character_name).trim().toLowerCase(),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    out.push({
      date: g.started_at,
      series_id: String(g.series_id),
      game_id: String(g.game_id),
      game_number: Number(g.game_number),
      map: String(g.map).toLowerCase(),
      opponent: isT1 ? g.team2_name : g.team1_name,
      five,
    });
  }

  out.sort(newerFirst);
  return { games: out, left_out };
}

/** Players of the newest counted game on any map, or null when there is no counted game. */
export function latestLineup(games) {
  if (!games.length) return null;
  const g = games[0];
  return {
    date: g.date,
    players: g.five.map(({ id, name }) => ({ id, name })),
  };
}

/** Recent five and streak on one map, plus players of the newest game on this map who left `lineup`. */
export function mapFive(games, map, lineup) {
  const m = String(map).toLowerCase();
  const onMap = games.filter((g) => g.map === m);
  if (!onMap.length) return { games: 0, in_a_row: 0, recent: [], gone: [] };

  const latestComp = compKey(onMap[0].five);
  let in_a_row = 0;
  for (const g of onMap) {
    if (compKey(g.five) === latestComp) in_a_row++;
    else break;
  }

  const recent = onMap.slice(0, 5).map(({ date, series_id, game_number, opponent, five }) => ({
    date,
    series_id,
    game_number,
    opponent,
    five,
  }));

  const current = new Set((lineup?.players ?? []).map((p) => p.id));
  const gone = [];
  for (const p of onMap[0].five) {
    if (current.has(p.id)) continue;
    const last = games.find((g) => g.five.some((x) => x.id === p.id));
    gone.push({ id: p.id, name: p.name, last_played: last ? last.date : onMap[0].date });
  }

  return { games: onMap.length, in_a_row, recent, gone };
}
