// Typed, hand-made fixtures. Not real observations. Builders take typed overrides, so a test cannot
// smuggle in a wrongly shaped object without the type checker noticing.
import type { MapReport, Tendency, UtilityEntry } from "../src/types.ts";
import type { ReminderAggregates } from "../src/reminders/aggregates.ts";

export function util(o: Partial<UtilityEntry> = {}): UtilityEntry {
  return {
    player_id: "p1",
    player_name: "Fix",
    agent: "tejo",
    ability: "Guided Salvo",
    slot: "ABILITY_2",
    side: "defense",
    n_casts: 40,
    n_rounds: 10,
    top_area: "A Link",
    grid: { size: 24, cells: [] },
    timing: { bin_s: 5, counts: [] },
    ...o,
  };
}

export function tendency(o: Partial<Tendency> = {}): Tendency {
  return {
    id: "t1",
    kind: "utility",
    side: "defense",
    text: "Fix (Tejo) uses Guided Salvo from A Link in the first 20 s",
    n: 6,
    of: 12,
    player_name: "Fix",
    agent: "tejo",
    ...o,
  };
}

export function mapReport(utility: UtilityEntry[], tendencies: Tendency[] = [], players: MapReport["players"] = []): MapReport {
  return {
    map: "fixture",
    n_games: 1,
    n_wins: 1,
    rounds: { attack: { played: 1, won: 1 }, defense: { played: 1, won: 1 } },
    pistol: { played: 0, won: 0 },
    comps: [],
    plants: { n_attack_rounds: 0, n_plants: 0, sites: {}, plant_time_s: { p25: 0, median: 0, p75: 0 } },
    players: players.length
      ? players
      : [...new Map(utility.map((u) => [u.player_id, { player_id: u.player_id, name: u.player_name, agents: [{ agent: u.agent, n_games: 1 }] }])).values()],
    utility,
    tendencies,
  };
}

/** Aggregates for map "fixture", team "T1". */
export function aggregates(players: ReminderAggregates["maps"][number]["players"]): ReminderAggregates {
  return { teamId: "T1", coMinRounds: 2, asOf: null, context: null, maps: [{ map: "fixture", players }], rejected: [] };
}

import type { AggregateAbility, AggregatePlayer } from "../src/reminders/aggregates.ts";
import type { BuildOptions } from "../src/reminders/evidence.ts";

export function aggAbility(o: Partial<AggregateAbility> = {}): AggregateAbility {
  return {
    key: "salvo",
    name: "Guided Salvo",
    slot: "ABILITY_2",
    casts: 40,
    roundsWithCast: 10,
    areas: [
      { area: "A Link", casts: 30, rounds: 9 },
      { area: "A Main", casts: 5, rounds: 3 },
    ],
    co: [
      { area: "B Link", window: 0, rounds: 7, games: 3 },
      { area: "A Link", window: 1, rounds: 4, games: 1 },
    ],
    outsideWindow: { casts: 0, rounds: 0 },
    coDropped: 0,
    areasDropped: 0,
    ...o,
  };
}

export function aggPlayer(eligible = 20, abilities: AggregateAbility[] = [aggAbility()], o: Partial<AggregatePlayer> = {}): AggregatePlayer {
  return { playerId: "p1", agent: "tejo", side: "defense", eligibleRounds: eligible, abilities, ...o };
}

/** Explicit supplemented mode. */
export function supplemented(agg: ReminderAggregates | null, teamId = "T1"): BuildOptions {
  return { supplement: { mode: "supplemented", teamId, aggregates: agg } };
}

/** A valid as-of block as it appears on the wire (snake_case). Synthetic. */
export function asOfWire(o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 1,
    target_series_id: "S-TARGET",
    cutoff_utc: "2025-06-01T18:00:00Z",
    cutoff_source: "scheduled_start",
    scope: { leagues: ["VCT Americas"], season: 2025 },
    included_series: 12,
    included_games: 30,
    fingerprint: "a".repeat(64),
    ...o,
  };
}
