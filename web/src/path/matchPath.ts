// Types and validation for match_path.json (built outside the repo by pipeline/build_match_path.mjs).

export interface PathPlayer {
  id: string;
  name: string;
  agent: string;
}

export interface PathGame {
  date: string;
  series_id: string;
  game_number: number;
  opponent: string;
  five: PathPlayer[];
}

export interface PathGone {
  id: string;
  name: string;
  last_played: string;
}

export interface PathMap {
  games: number;
  in_a_row: number;
  recent: PathGame[];
  gone: PathGone[];
  habits: string[];
}

export type CrowdGroup = "alone" | "one_or_two" | "most" | "one" | "two_or_more";

export interface PathCrowdExample {
  series_id: string;
  game_number: number;
  round: number;
  mates: [number, number][];
}

export interface PathCrowd {
  rounds: number;
  group: CrowdGroup | null;
  n: number | null;
  any: number | null;
  spike?: { A: number; B: number; C: number; none: number; unknown: number };
  example: PathCrowdExample | null;
}

export interface MatchPath {
  schema_version: 1;
  kind: "match_path";
  target_series_id: string;
  team_id: string;
  as_of: Record<string, unknown>;
  lineup: { date: string | null; players: { id: string; name: string }[] } | null;
  maps: Record<string, PathMap>;
  crowd: Record<string, PathCrowd>;
}

/** What the screens of the five and of a habit read: the same for a match and for a team of the table. */
export type PathParts = Pick<MatchPath, "lineup" | "maps" | "crowd">;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Validate a fetched match_path.json for this series; a wrong or malformed file counts as missing (null). */
export function readMatchPath(v: unknown, series: string): MatchPath | null {
  if (!isObj(v)) return null;
  if (v.kind !== "match_path" || v.schema_version !== 1 || v.target_series_id !== series) return null;
  if (!isObj(v.maps) || !isObj(v.crowd)) return null;
  return v as unknown as MatchPath;
}
