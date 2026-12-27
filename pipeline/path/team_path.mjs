// Assembles paths/<team id>.json for one team across all matches, in two pure halves:
//   1. planTeamPath()   before event feeds are read (lineup, map fives, candidate habits, chosen habits)
//   2. finishTeamPath() after the needed feeds are read (crowd summaries and video scene timestamps)
// Pure: no file or network access.
import { lastLineupAndPool } from "../reminders/backtest_setups.mjs";
import { candidateRows } from "../reminders/candidates.mjs";
import { buildScenes, habitKey } from "../reminders/scenes.mjs";
import { buildStarts } from "../reminders/starts.mjs";
import { crowdOf } from "./crowd.mjs";
import { latestLineup, mapFive, teamGames } from "./five.mjs";
import { pathHabits } from "./habits.mjs";

export const TEAM_PATH_SCHEMA_VERSION = 1;
export const TEAM_PATH_KIND = "team_path";
export const OWN_TEAMS = new Set(["79", "3429"]); // Cloud9, Cloud9 GC: their own habits never go into a file

/**
 * First half (before feeds are read): team games across all years, latest lineup, per-map fives,
 * usable candidate habits and chosen path habits.
 * @param {{ team: { team_id: string, current_maps?: string[] }, known: ReturnType<import("../reminders/candidates.mjs").knownGames>, games: any[], rosters: any[], names: Record<string, string>, abilityName: Function, toUV: Function }} p
 */
export function planTeamPath({ team, known, games, rosters, names, abilityName, toUV }) {
  const teamId = String(team.team_id);
  if (OWN_TEAMS.has(teamId)) {
    throw new Error(`Refusing to build team path for own team ${teamId}`);
  }

  const { games: tg, left_out } = teamGames({ games, rosters, teamId, season: null });
  const to = tg.length ? tg[0].date : null;
  const from = tg.length ? tg.at(-1).date : null;
  const lineup = latestLineup(tg);

  const mapList = (team.current_maps ?? []).map((m) => String(m).toLowerCase());
  const pool = new Set(mapList);
  const ctx = known ? lastLineupAndPool(known.history, teamId, "") : null;
  const { candidates } = ctx
    ? candidateRows(known, { teamId, lineup: ctx.lineup, pool, names, abilityName, toUV })
    : { candidates: [] };

  const maps = {};
  const habits = [];
  const chosen = [];

  for (const mapName of mapList) {
    const mf = mapFive(tg, mapName, lineup);
    const latestFive = mf.recent[0]?.five ?? [];
    const mapChosen = pathHabits(candidates, mapName, latestFive);
    maps[mapName] = { ...mf, habits: mapChosen.map(habitKey) };
    chosen.push(...mapChosen);

    const agentByPlayer = new Map(latestFive.map((p) => [String(p.id), String(p.agent).toLowerCase()]));
    for (const h of candidates) {
      if (String(h.map).toLowerCase() !== mapName) continue;
      if (agentByPlayer.get(String(h.player.id)) !== String(h.agent).toLowerCase()) continue;
      habits.push(h);
    }
  }

  return { team_id: teamId, from, to, lineup, maps, habits, chosen, left_out };
}

/**
 * Second half (after the needed feeds and cached series are read): builds crowd summaries and scene timestamps
 * for the chosen habits and assembles the final team_path file object.
 */
export function finishTeamPath(plan, { series, rounds, callouts, areaAt, toUV }) {
  const { starts } = buildStarts({ candidates: plan.chosen, rounds, callouts, areaAt, toUV, targetSeriesId: "" });
  const crowd = {};
  let noPlaced = 0;
  for (const h of plan.chosen) {
    const key = habitKey(h);
    const summary = crowdOf(h.side, starts.habits[key] ?? []);
    crowd[key] = summary;
    if (summary.rounds === 0) noPlaced++;
  }

  const { scenes: fullScenes, stats: sceneStats } = buildScenes({
    candidates: plan.chosen,
    series,
    areaAt,
    targetSeriesId: "",
  });

  return {
    file: {
      schema_version: TEAM_PATH_SCHEMA_VERSION,
      kind: TEAM_PATH_KIND,
      team_id: plan.team_id,
      from: plan.from,
      to: plan.to,
      lineup: plan.lineup,
      maps: plan.maps,
      crowd,
      habits: plan.habits,
      scenes: {
        series: fullScenes.series,
        habits: fullScenes.habits,
      },
    },
    stats: {
      habits: plan.chosen.length,
      noPlaced,
      scenes: sceneStats.scenes,
    },
  };
}
