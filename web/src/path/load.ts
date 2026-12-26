// Match loader for path.html: match_prep.json is required, every other file is optional. Loaded matches stay in memory for
// this visit so Back and Forward are instant.
import { getJson, getOptional } from "../prep/files";
import type { Habit } from "../prep/habit";
import { LoadError } from "../prep/loadState";
import type { MatchPrep } from "../prep/model";
import { readMatchScenes, type MatchScenes } from "../prep/scenes";
import { readAfter, type After } from "./after";
import { readHabits } from "./habits";
import { readExampleLines, type ExampleLine } from "./lines";
import { readMatchPath, type MatchPath } from "./matchPath";

export interface LoadedMatch {
  prep: MatchPrep;
  path: MatchPath | null;
  habits: Habit[];
  scenes: MatchScenes | null;
  example: ExampleLine[];
  /** How the match went. Only for the screens after the match. */
  after: After | null;
}

const loaded = new Map<string, LoadedMatch>();
const inFlight = new Map<string, Promise<LoadedMatch>>();

export async function loadMatch(series: string): Promise<LoadedMatch> {
  const hit = loaded.get(series);
  if (hit) return hit;
  const active = inFlight.get(series);
  if (active) return active;
  const run = (async () => {
    const [prep, rawPath, rawHabits, rawScenes, rawExample, rawOutcome, rawResults] = await Promise.all([
      getJson<MatchPrep>(`${series}/match_prep.json`),
      getOptional(`${series}/match_path.json`),
      getOptional(`${series}/reminder_candidates.json`),
      getOptional(`${series}/match_scenes.json`),
      getOptional(`${series}/example_lines.json`),
      getOptional(`${series}/match_outcome.json`),
      getOptional(`${series}/reminder_outcome.json`),
    ]);
    // Never show one match under another match's address.
    if (prep.as_of.target_series_id && prep.as_of.target_series_id !== series) {
      throw new LoadError(`${series}/match_prep.json`, null, "unreadable");
    }
    const result: LoadedMatch = {
      prep,
      path: readMatchPath(rawPath, series),
      habits: readHabits(rawHabits, series),
      scenes: readMatchScenes(rawScenes, series),
      example: readExampleLines(rawExample, series),
      after: readAfter(rawOutcome, rawResults, series, prep.teams.us.team_id, prep.teams.them.team_id),
    };
    loaded.set(series, result);
    return result;
  })();
  inFlight.set(series, run);
  try {
    return await run;
  } finally {
    inFlight.delete(series);
  }
}
