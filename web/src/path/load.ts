// The files of path.html: the list of matches, one match (match_prep.json is required, every other file is optional), the
// table of all teams and one team of it. What was loaded stays in memory for this visit so Back and Forward are instant.
import { readMatchList, type MatchEntry } from "../matchLink";
import { fileUrl, getJson, getOptional } from "../prep/files";
import type { Habit } from "../prep/habit";
import { LoadError } from "../prep/loadState";
import type { MatchPrep } from "../prep/model";
import { readMatchScenes, type MatchScenes } from "../prep/scenes";
import { readAfter, type After } from "./after";
import { readHabits } from "./habits";
import { readExampleLines, type ExampleLine } from "./lines";
import { readMatchPath, type MatchPath } from "./matchPath";
import { readTable, type Table } from "./table";
import { readTeamPath, type TeamPath } from "./teamPath";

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

/** Fetch a file that has to be there; `name` is what the page says when it fails. */
async function get(url: string, name: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new LoadError(name, null, "network");
  }
  return res;
}

/** The matches, newest first. None when there is no match data here (the code as it comes from GitHub): no list, or a page in
 *  its place. Any other failure is one. */
export async function loadMatches(): Promise<readonly MatchEntry[]> {
  const name = "matches.json";
  const res = await get(fileUrl(name), name);
  if (res.status === 404) return [];
  if (!res.ok) throw new LoadError(name, res.status, "status");
  const type = res.headers.get("content-type") ?? "";
  const body = await res.text();
  const list = readMatchList(type, body);
  if (list) return list;
  if (/html/i.test(type) || /^\s*(<|\[\s*\]\s*$)/.test(body)) return [];
  throw new LoadError(name, res.status, "unreadable");
}

let table: Promise<Table> | null = null;

/** The table of all teams, from the committed data/index.json. */
export function loadTable(): Promise<Table> {
  const name = "data/index.json";
  table ??= (async () => {
    const res = await get(`${import.meta.env.BASE_URL}${name}`, name);
    if (!res.ok) throw new LoadError(name, res.status, "status");
    const read = readTable(await res.json().catch(() => null));
    if (!read) throw new LoadError(name, res.status, "unreadable");
    return read;
  })().catch((e: unknown) => {
    table = null; // so that "Try again" does
    throw e;
  });
  return table;
}

const teams = new Map<string, TeamPath>();

/** The fives and habits of a team of the table; null when there is no file for it. Not kept then, so that it is asked for again. */
export async function loadTeam(id: string): Promise<{ team: TeamPath | null }> {
  const hit = teams.get(id);
  if (hit) return { team: hit };
  const team = readTeamPath(await getOptional(`paths/${id}.json`), id);
  if (team) teams.set(id, team);
  return { team };
}
