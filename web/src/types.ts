// Snapshot formats the app reads from public/data/. Keep in step with docs/data-contract.md.

export type Side = "attack" | "defense";

export interface TeamIndex {
  schema_version: number;
  is_example: boolean;
  generated_at: string;
  note?: string;
  teams: { team_id: string; name: string; n_games: number; last_played: string }[];
}

export interface Comp {
  agents: string[]; // five lowercase agent names
  n_games: number;
  n_wins: number;
}

export interface UtilityEntry {
  player_id: string;
  player_name: string;
  agent: string;
  ability: string;
  side: Side;
  n_casts: number;
  n_rounds: number; // rounds in which the ability was cast at least once
  top_area: string;
  grid: { size: number; counts: number[] }; // row-major, minimap-ratio space, caster position
  timing: { bin_s: number; counts: number[] }; // seconds since the round started (barrier down)
}

export interface Tendency {
  id: string;
  kind: "utility" | "site" | "comp" | "opening";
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
  n_games: number;
  n_series: number;
  date_range: { from: string; to: string };
  patches: string[];
  maps: MapReport[];
}
