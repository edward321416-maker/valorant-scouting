// Loads series (with per-player detail) for the reminder and team-path pipelines.
import { join } from "node:path";
import { aggregateGame } from "./backtest_setups.mjs";
import { cachedSeries, firstOfEachGame, readCsv } from "./io.mjs";

/** Series (with per-player detail) for the given series ids of one data folder. */
export async function loadSeries(dir, wantIds, meta, cacheDir) {
  const series = readCsv(join(dir, "val", "series.csv"));
  const byId = new Map(series.map((s) => [s.series_id, s]));
  const { games, repeated } = firstOfEachGame(
    readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True" && byId.has(g.series_id) && (!wantIds || wantIds.has(g.series_id))),
  );
  const rosterRows = readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val");
  const rosterByGame = new Map();
  const names = {};
  for (const r of rosterRows) {
    if (!rosterByGame.has(r.game_id)) rosterByGame.set(r.game_id, []);
    rosterByGame.get(r.game_id).push({ team_id: r.team_id, player_id: r.player_id, character_name: r.character_name });
    names[r.player_id] = r.player_name; // the latest row wins: rosters.csv is in match order
  }
  const out = [];
  for (const sid of new Set(games.map((g) => g.series_id))) {
    const sr = byId.get(sid);
    const data = await cachedSeries(cacheDir, dir, sr);
    const gs = games.filter((g) => g.series_id === sid).sort((a, b) => Number(a.game_number) - Number(b.game_number));
    out.push({
      id: sid,
      event: sr.event,
      vetoes: data.vetoes.map(([, , map]) => map),
      games: gs.map((g) => {
        const roster = rosterByGame.get(g.game_id) ?? [];
        const rounds = data.rounds.filter((r) => r.g === g.game_id);
        const casts = data.casts.filter((c) => c[0] === g.game_id);
        const setupCasts = data.setup.filter((c) => c[0] === g.game_id);
        const players = aggregateGame(g, rounds, casts, roster, meta.areaAt[g.map.toLowerCase()] ?? (() => null), { detail: true, setupCasts });
        return { game_id: g.game_id, game_number: Number(g.game_number), map: g.map, started_at: g.started_at, teams: { [g.team1_id]: g.team1_name, [g.team2_id]: g.team2_name }, players };
      }),
    });
  }
  return { series: out, names, repeated };
}
