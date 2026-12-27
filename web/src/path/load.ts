// Match loader for path.html: match_prep.json is required; match_path.json, reminder_candidates.json and
// match_scenes.json are optional. Loaded matches stay in memory for this visit so Back and Forward are instant.
import { getJson, getOptional } from "../prep/files";
import type { Habit } from "../prep/habit";
import { LoadError } from "../prep/loadState";
import type { MatchPrep } from "../prep/model";
import { readMatchScenes, type MatchScenes } from "../prep/scenes";
import { readHabits } from "./habits";
import { readExampleLines, type ExampleLine } from "./lines";
import { readMatchPath, type MatchPath } from "./matchPath";

export interface LoadedMatch {
  prep: MatchPrep;
  path: MatchPath | null;
  habits: Habit[];
  scenes: MatchScenes | null;
  example: ExampleLine[];
}

const loaded = new Map<string, LoadedMatch>();
const inFlight = new Map<string, Promise<LoadedMatch>>();

export async function loadMatch(series: string): Promise<LoadedMatch> {
  const hit = loaded.get(series);
  if (hit) return hit;
  const active = inFlight.get(series);
  if (active) return active;
  const run = (async () => {
    const [prep, rawPath, rawHabits, rawScenes, rawExample] = await Promise.all([
      getJson<MatchPrep>(`${series}/match_prep.json`),
      getOptional(`${series}/match_path.json`),
      getOptional(`${series}/reminder_candidates.json`),
      getOptional(`${series}/match_scenes.json`),
      getOptional(`${series}/example_lines.json`),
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
