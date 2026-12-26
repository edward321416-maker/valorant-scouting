// Assembles match_path.json for one match from its three match files and the full games/rosters tables.
// Pure: no file or network access.
import { habitKey } from "../reminders/scenes.mjs";
import { crowdOf } from "./crowd.mjs";
import { latestLineup, mapFive, teamGames } from "./five.mjs";
import { pathHabits } from "./habits.mjs";

export const PATH_SCHEMA_VERSION = 1;
export const PATH_KIND = "match_path";

/**
 * Build match_path.json and summary counts for one match.
 * @param {{ prep: any, candidates: any, starts: any, games: any[], rosters: any[] }} p
 */
export function buildMatchPath({ prep, candidates, starts, games, rosters }) {
  const teamId = String(prep.teams.them.team_id);
  const asOf = prep.as_of;
  const targetSeriesId = String(asOf.target_series_id);
  const cutoff = asOf.cutoff_utc;
  const season = asOf.scope.season;

  if (candidates.as_of?.fingerprint !== asOf.fingerprint) {
    throw new Error("reminder_candidates.json as_of fingerprint differs from match_prep.json");
  }
  if (String(candidates.team_id) !== teamId) {
    throw new Error(`reminder_candidates.json team_id (${candidates.team_id}) differs from match_prep.json opponent (${teamId})`);
  }
  if (String(starts.target_series_id) !== targetSeriesId) {
    throw new Error(`match_starts.json target_series_id (${starts.target_series_id}) differs from match_prep.json (${targetSeriesId})`);
  }

  const { games: tg, left_out } = teamGames({
    games,
    rosters,
    teamId,
    season,
    cutoff,
    exceptSeries: targetSeriesId,
  });
  const lineup = latestLineup(tg);

  const maps = {};
  const crowd = {};
  let habitsCount = 0;
  let noPlaced = 0;

  for (const m of prep.maps) {
    const mapName = String(m.map).toLowerCase();
    const mf = mapFive(tg, mapName, lineup);
    const latestFive = mf.recent[0]?.five ?? [];
    const chosen = pathHabits(candidates.candidates, mapName, latestFive);
    const keys = [];
    for (const h of chosen) {
      const key = habitKey(h);
      if (!starts.habits || !Object.hasOwn(starts.habits, key)) {
        throw new Error(`match_starts.json has no entry for chosen habit: ${key}`);
      }
      keys.push(key);
      const summary = crowdOf(h.side, starts.habits[key]);
      crowd[key] = summary;
      habitsCount++;
      if (summary.rounds === 0) noPlaced++;
    }
    maps[mapName] = { ...mf, habits: keys };
  }

  return {
    path: {
      schema_version: PATH_SCHEMA_VERSION,
      kind: PATH_KIND,
      target_series_id: targetSeriesId,
      team_id: teamId,
      as_of: asOf,
      lineup,
      maps,
      crowd,
    },
    stats: {
      maps: Object.keys(maps).length,
      habits: habitsCount,
      noPlaced,
      leftOut: left_out,
    },
  };
}
