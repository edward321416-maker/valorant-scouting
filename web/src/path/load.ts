// Match loader for path.html: match_prep.json is required, match_path.json is optional.
// Loaded matches stay in memory for this visit so Back and Forward are instant.
import { getJson, getOptional } from "../prep/files";
import { LoadError } from "../prep/loadState";
import type { MatchPrep } from "../prep/model";
import { readMatchPath, type MatchPath } from "./matchPath";

export interface LoadedMatch {
  prep: MatchPrep;
  path: MatchPath | null;
}

const loaded = new Map<string, LoadedMatch>();

export async function loadMatch(series: string): Promise<LoadedMatch> {
  const hit = loaded.get(series);
  if (hit) return hit;
  const [prep, rawPath] = await Promise.all([
    getJson<MatchPrep>(`${series}/match_prep.json`),
    getOptional(`${series}/match_path.json`),
  ]);
  // Never show one match under another match's address.
  if (prep.as_of.target_series_id && prep.as_of.target_series_id !== series) {
    throw new LoadError(`${series}/match_prep.json`, null, "unreadable");
  }
  const result: LoadedMatch = { prep, path: readMatchPath(rawPath, series) };
  loaded.set(series, result);
  return result;
}
