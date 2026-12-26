// Reader of paths/<team id>.json (built outside the repo by pipeline/build_team_paths.mjs): the fives, the habits and the
// clips of one team of the table, over all its games. Pure.
import type { Habit } from "../prep/habit.ts";
import { readMatchScenes, type MatchScenes } from "../prep/scenes.ts";
import { habitRows } from "./habits.ts";
import type { PathMap, PathParts } from "./matchPath.ts";

export interface TeamPath {
  path: PathParts;
  habits: Habit[];
  scenes: MatchScenes | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The file of this team; a wrong or malformed file counts as missing (null). A map without a known five is left out. */
export function readTeamPath(v: unknown, team: string): TeamPath | null {
  if (!isObj(v) || v.kind !== "team_path" || v.schema_version !== 1 || v.team_id !== team) return null;
  if (!isObj(v.maps) || !isObj(v.crowd)) return null;
  const maps = Object.fromEntries(Object.entries(v.maps as Record<string, PathMap>).filter(([, m]) => isObj(m) && m.games > 0 && m.recent?.length > 0));
  return {
    path: { lineup: v.lineup, maps, crowd: v.crowd } as PathParts,
    habits: habitRows(v.habits),
    // The same format as match_scenes.json, checked by the same reader.
    scenes: isObj(v.scenes) ? readMatchScenes({ ...v.scenes, kind: "match_scenes", schema_version: 1, target_series_id: team }, team) : null,
  };
}
