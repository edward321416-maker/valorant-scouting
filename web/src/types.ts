// Snapshot formats the app reads from public/data/. Keep in step with docs/data-contract.md.

export type Side = "attack" | "defense";

export interface TeamIndexEntry {
  team_id: string;
  name: string;
  category: string; // the league the team mostly plays in, e.g. "VCT Americas", "Game Changers NA"
  leagues: string[]; // every league it appears in
  n_games: number;
  n_wins: number;
  top_maps: string[];
  last_played: string;
}

export interface TeamIndex {
  schema_version: number;
  is_example: boolean;
  generated_at: string;
  categories: string[]; // display order
  teams: TeamIndexEntry[];
}

export interface Comp {
  agents: string[]; // five lowercase agent names, controller → initiator → duelist → sentinel
  n_games: number;
  n_wins: number;
}

export interface UtilityEntry {
  player_id: string;
  player_name: string;
  agent: string;
  ability: string;
  slot: string;
  side: Side;
  n_casts: number;
  n_rounds: number; // rounds in which the ability was cast at least once
  top_area: string;
  grid: { size: number; cells: [number, number][] }; // sparse [row-major index, count], caster position, minimap-ratio space
  timing: { bin_s: number; counts: number[] }; // seconds since barriers dropped
}

export interface Tendency {
  id: string;
  kind: "utility" | "site" | "pistol" | "comp";
  side: Side | "both";
  text: string;
  n: number;
  of: number;
  player_name?: string;
  agent?: string;
}

export interface MapReport {
  map: string;
  n_games: number;
  n_wins: number;
  rounds: Record<Side, { played: number; won: number }>;
  pistol: { played: number; won: number };
  comps: Comp[];
  plants: {
    n_attack_rounds: number;
    n_plants: number;
    sites: Record<string, number>;
    plant_time_s: { p25: number; median: number; p75: number };
  };
  players: { player_id: string; name: string; agents: { agent: string; n_games: number }[] }[];
  utility: UtilityEntry[];
  tendencies: Tendency[];
}

export interface TeamReport {
  schema_version: number;
  is_example: boolean;
  team_id: string;
  name: string;
  other_names: string[];
  category: string;
  leagues: string[];
  n_games: number;
  n_series: number;
  date_range: { from: string; to: string };
  patches: string[];
  maps: MapReport[];
}
