import type { MapReport, Side, TeamIndex, TeamIndexEntry, TeamReport } from "../types";

// Actual GRID IDs and league categories from web/public/data/index.json (schema_version 2).
export const C9_VCT_2025_TEAM_ID = "79";
export const C9_VCT_2025_CATEGORY = "VCT Americas";
export const C9_VCT_2025_SEASON = "2025";
export const C9_GC_TEAM_ID = "3429";
export const C9_GC_CATEGORY = "Game Changers NA";

const ISO_DATE_RE = /^(20\d{2})-\d{2}-\d{2}$/;

export interface AvailableRateMetric {
  status: "available";
  wins: number;
  losses: number;
  played: number;
  rate: number;
  pct: number;
}

export interface UnknownRateMetric {
  status: "unknown";
  wins: null;
  losses: null;
  played: 0;
  rate: null;
  pct: null;
}

export type RateMetric = AvailableRateMetric | UnknownRateMetric;

export interface AvailableTeamMapRecord {
  status: "available";
  sample_games: number;
  map_record: AvailableRateMetric;
  rounds: Record<Side, RateMetric>;
}

export interface UnknownTeamMapRecord {
  status: "unknown";
  sample_games: 0;
  map_record: UnknownRateMetric;
  rounds: Record<Side, UnknownRateMetric>;
}

export type TeamMapRecord = AvailableTeamMapRecord | UnknownTeamMapRecord;

export type MapPairingCoverage = "both" | "c9_only" | "opponent_only";

export type UnprovableScopeReason =
  | "game_changers"
  | "mixed_leagues"
  | "other_league"
  | "other_season"
  | "unprovable_scope";

export type ScopeCheckResult =
  | { provable: true; reason: null }
  | { provable: false; reason: UnprovableScopeReason };

export type TeamScopeStatus =
  | {
      status: "provable";
      league: string;
      season: string;
      source: "v2_team_report" | "scoped_summary";
    }
  | {
      status: "unknown";
      reason: UnprovableScopeReason;
      leagues: string[];
      date_range: { from: string; to: string } | null;
    };

export interface TeamIdentitySummary {
  team_id: string;
  name: string;
  category: string;
  leagues: string[];
  n_games: number;
  n_series: number;
  date_range: { from: string; to: string };
  patches: string[];
}

export interface MapComparisonRow {
  map: string;
  coverage: MapPairingCoverage;
  c9: TeamMapRecord;
  opponent: TeamMapRecord;
}

export interface UnavailableComparisonMetrics {
  veto: "unknown";
  first_side_map_outcome: "unknown";
  direct_head_to_head: "unknown";
  common_opponents: "unknown";
  comp_matchups: "unknown";
}

export interface TeamMapComparison {
  c9_scope: TeamScopeStatus;
  opponent_scope: TeamScopeStatus;
  c9: TeamIdentitySummary;
  opponent: TeamIdentitySummary;
  maps: MapComparisonRow[];
  unavailable_metrics: UnavailableComparisonMetrics;
}

export interface ScopedMapRecordInput {
  status: "available" | "unknown";
  map_record: RateMetric;
  rounds?: Record<Side, RateMetric>;
}

export interface ScopedOpponentMapRowInput {
  map: string;
  coverage: MapPairingCoverage;
  c9: ScopedMapRecordInput;
  opponent: ScopedMapRecordInput;
}

export interface ScopedOpponentSummaryInput {
  team_id: string;
  name: string;
  league: string;
  season: string;
  n_games: number;
  n_series: number;
  maps: ScopedOpponentMapRowInput[];
}

export interface ScopedMatchupSummaryInput {
  schema: string;
  scope: {
    c9_team_id: string;
    league: string;
    season: string;
    excluded_team_ids: string[];
    excludes_game_changers: boolean;
  };
  c9_baseline: {
    team_id: string;
    name: string;
    league: string;
    season: string;
    n_games: number;
    n_series: number;
    date_range: { from: string | null; to: string | null };
    patches: string[];
  };
  opponents: ScopedOpponentSummaryInput[];
}

const COVERAGE_ORDER: Record<MapPairingCoverage, number> = {
  both: 0,
  c9_only: 1,
  opponent_only: 2,
};

function makeUnknownRateMetric(): UnknownRateMetric {
  return {
    status: "unknown",
    wins: null,
    losses: null,
    played: 0,
    rate: null,
    pct: null,
  };
}

function makeUnknownTeamMapRecord(): UnknownTeamMapRecord {
  return {
    status: "unknown",
    sample_games: 0,
    map_record: makeUnknownRateMetric(),
    rounds: {
      attack: makeUnknownRateMetric(),
      defense: makeUnknownRateMetric(),
    },
  };
}

function isGameChangersString(value: string | undefined | null): boolean {
  return String(value ?? "").startsWith("Game Changers");
}

export function isC9Vct2025Team(team: Pick<TeamIndexEntry | TeamReport, "team_id" | "category">): boolean {
  return team.team_id === C9_VCT_2025_TEAM_ID && team.category === C9_VCT_2025_CATEGORY;
}

export function isC9GcTeam(team: Pick<TeamIndexEntry | TeamReport, "team_id" | "category">): boolean {
  return team.team_id === C9_GC_TEAM_ID && team.category === C9_GC_CATEGORY;
}

export function checkProvableVct2025Scope(
  team: Pick<TeamReport, "team_id" | "category" | "leagues" | "date_range">,
): ScopeCheckResult {
  const leagues = Array.isArray(team.leagues)
    ? [...new Set(team.leagues.map((l) => String(l ?? "").trim()).filter(Boolean))]
    : [];

  if (
    team.team_id === C9_GC_TEAM_ID ||
    isGameChangersString(team.category) ||
    leagues.some((l) => isGameChangersString(l))
  ) {
    return { provable: false, reason: "game_changers" };
  }
  if (leagues.length === 0) {
    return { provable: false, reason: "unprovable_scope" };
  }
  if (leagues.length > 1) {
    return { provable: false, reason: "mixed_leagues" };
  }
  if (leagues[0] !== C9_VCT_2025_CATEGORY || team.category !== C9_VCT_2025_CATEGORY) {
    return { provable: false, reason: "other_league" };
  }

  const fromMatch = String(team.date_range?.from ?? "").match(ISO_DATE_RE);
  const toMatch = String(team.date_range?.to ?? "").match(ISO_DATE_RE);
  if (!fromMatch || !toMatch) {
    return { provable: false, reason: "unprovable_scope" };
  }
  if (fromMatch[1] !== C9_VCT_2025_SEASON || toMatch[1] !== C9_VCT_2025_SEASON) {
    return { provable: false, reason: "other_season" };
  }
  return { provable: true, reason: null };
}

export function findC9Vct2025IndexEntry(index: TeamIndex): TeamIndexEntry | null {
  return index.teams.find((t) => isC9Vct2025Team(t)) ?? null;
}

export function findTeamIndexEntryById(index: TeamIndex, teamId: string): TeamIndexEntry | null {
  return index.teams.find((t) => t.team_id === teamId) ?? null;
}

export function buildRateMetric(wins: number, played: number): RateMetric {
  if (!Number.isFinite(played) || !Number.isFinite(wins) || played <= 0 || wins < 0 || wins > played) {
    return makeUnknownRateMetric();
  }
  const rate = wins / played;
  return {
    status: "available",
    wins,
    losses: played - wins,
    played,
    rate,
    pct: Math.round(rate * 100),
  };
}

export function buildTeamMapRecord(report: MapReport | null | undefined): TeamMapRecord {
  if (!report) return makeUnknownTeamMapRecord();
  const mapRecord = buildRateMetric(report.n_wins, report.n_games);
  if (mapRecord.status === "unknown") return makeUnknownTeamMapRecord();
  return {
    status: "available",
    sample_games: mapRecord.played,
    map_record: mapRecord,
    rounds: {
      attack: buildRateMetric(report.rounds.attack.won, report.rounds.attack.played),
      defense: buildRateMetric(report.rounds.defense.won, report.rounds.defense.played),
    },
  };
}

function summarizeTeam(team: TeamReport): TeamIdentitySummary {
  return {
    team_id: team.team_id,
    name: team.name,
    category: team.category,
    leagues: [...team.leagues],
    n_games: team.n_games,
    n_series: team.n_series,
    date_range: { from: team.date_range.from, to: team.date_range.to },
    patches: [...team.patches],
  };
}

function indexPlayedMaps(team: TeamReport): Map<string, MapReport> {
  const seenKeys = new Set<string>();
  const byMap = new Map<string, MapReport>();
  for (const m of team.maps) {
    const key = m.map.trim().toLowerCase();
    if (!key) continue;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate normalized map key "${key}" in team "${team.team_id}".`);
    }
    seenKeys.add(key);
    if (!Number.isFinite(m.n_games) || m.n_games <= 0) continue;
    byMap.set(key, m);
  }
  return byMap;
}

function sortComparisonRows(maps: MapComparisonRow[]): void {
  maps.sort(
    (a, b) =>
      COVERAGE_ORDER[a.coverage] - COVERAGE_ORDER[b.coverage] ||
      b.c9.sample_games + b.opponent.sample_games - (a.c9.sample_games + a.opponent.sample_games) ||
      a.map.localeCompare(b.map),
  );
}

const DEFAULT_UNAVAILABLE: UnavailableComparisonMetrics = {
  veto: "unknown",
  first_side_map_outcome: "unknown",
  direct_head_to_head: "unknown",
  common_opponents: "unknown",
  comp_matchups: "unknown",
};

export function compareTeamMaps(c9Team: TeamReport, opponentTeam: TeamReport): TeamMapComparison {
  const c9ScopeCheck = checkProvableVct2025Scope(c9Team);
  const oppScopeCheck = checkProvableVct2025Scope(opponentTeam);

  const c9ByMap = indexPlayedMaps(c9Team);
  // Always validate duplicate normalized map keys even if opponent scope is unprovable.
  const oppByMap = indexPlayedMaps(opponentTeam);

  const c9Scope: TeamScopeStatus = c9ScopeCheck.provable
    ? { status: "provable", league: C9_VCT_2025_CATEGORY, season: C9_VCT_2025_SEASON, source: "v2_team_report" }
    : {
        status: "unknown",
        reason: c9ScopeCheck.reason,
        leagues: [...(c9Team.leagues ?? [])],
        date_range: c9Team.date_range ? { ...c9Team.date_range } : null,
      };

  const opponentScope: TeamScopeStatus = oppScopeCheck.provable
    ? { status: "provable", league: C9_VCT_2025_CATEGORY, season: C9_VCT_2025_SEASON, source: "v2_team_report" }
    : {
        status: "unknown",
        reason: oppScopeCheck.reason,
        leagues: [...(opponentTeam.leagues ?? [])],
        date_range: opponentTeam.date_range ? { ...opponentTeam.date_range } : null,
      };

  const c9Usable = c9ScopeCheck.provable ? c9ByMap : new Map<string, MapReport>();
  const oppUsable = oppScopeCheck.provable ? oppByMap : new Map<string, MapReport>();
  const allMaps = new Set<string>([...c9Usable.keys(), ...oppUsable.keys()]);

  const maps: MapComparisonRow[] = [];
  for (const mapName of allMaps) {
    const c9 = buildTeamMapRecord(c9Usable.get(mapName) ?? null);
    const opponent = buildTeamMapRecord(oppUsable.get(mapName) ?? null);
    if (c9.status === "unknown" && opponent.status === "unknown") continue;

    const coverage: MapPairingCoverage =
      c9.status === "available" && opponent.status === "available"
        ? "both"
        : c9.status === "available"
          ? "c9_only"
          : "opponent_only";

    maps.push({ map: mapName, coverage, c9, opponent });
  }

  sortComparisonRows(maps);

  return {
    c9_scope: c9Scope,
    opponent_scope: opponentScope,
    c9: summarizeTeam(c9Team),
    opponent: summarizeTeam(opponentTeam),
    maps,
    unavailable_metrics: { ...DEFAULT_UNAVAILABLE },
  };
}

export function compareC9VctWithOpponent(c9VctTeam: TeamReport, opponentTeam: TeamReport): TeamMapComparison {
  if (!isC9Vct2025Team(c9VctTeam)) {
    throw new Error(
      `Expected Cloud9 VCT 2025 (team_id="${C9_VCT_2025_TEAM_ID}", category="${C9_VCT_2025_CATEGORY}"), ` +
        `received team_id="${c9VctTeam.team_id}", category="${c9VctTeam.category}".`,
    );
  }
  const c9Check = checkProvableVct2025Scope(c9VctTeam);
  if (!c9Check.provable) {
    throw new Error(
      `Cloud9 VCT 2025 baseline must have provable VCT Americas 2025 scope; rejected (${c9Check.reason}).`,
    );
  }
  if (opponentTeam.team_id === c9VctTeam.team_id) {
    throw new Error(`Opponent team_id ("${opponentTeam.team_id}") must differ from Cloud9 VCT 2025.`);
  }
  return compareTeamMaps(c9VctTeam, opponentTeam);
}

function buildRecordFromScoped(
  scopedRec: ScopedMapRecordInput,
  provableV2Map: MapReport | null,
): TeamMapRecord {
  if (scopedRec.status !== "available" || scopedRec.map_record.status !== "available") {
    return makeUnknownTeamMapRecord();
  }
  const mapRecord = buildRateMetric(scopedRec.map_record.wins, scopedRec.map_record.played);
  if (mapRecord.status === "unknown") return makeUnknownTeamMapRecord();

  const rounds: Record<Side, RateMetric> = scopedRec.rounds
    ? {
        attack:
          scopedRec.rounds.attack.status === "available"
            ? buildRateMetric(scopedRec.rounds.attack.wins, scopedRec.rounds.attack.played)
            : makeUnknownRateMetric(),
        defense:
          scopedRec.rounds.defense.status === "available"
            ? buildRateMetric(scopedRec.rounds.defense.wins, scopedRec.rounds.defense.played)
            : makeUnknownRateMetric(),
      }
    : provableV2Map
      ? {
          attack: buildRateMetric(provableV2Map.rounds.attack.won, provableV2Map.rounds.attack.played),
          defense: buildRateMetric(provableV2Map.rounds.defense.won, provableV2Map.rounds.defense.played),
        }
      : {
          attack: makeUnknownRateMetric(),
          defense: makeUnknownRateMetric(),
        };

  return {
    status: "available",
    sample_games: mapRecord.played,
    map_record: mapRecord,
    rounds,
  };
}

export function compareC9VctFromScopedSummary(
  summary: ScopedMatchupSummaryInput,
  opponentId: string,
  options?: { c9V2Report?: TeamReport | null; opponentV2Report?: TeamReport | null },
): TeamMapComparison {
  if (
    summary.scope.c9_team_id !== C9_VCT_2025_TEAM_ID ||
    summary.scope.league !== C9_VCT_2025_CATEGORY ||
    summary.scope.season !== C9_VCT_2025_SEASON ||
    !summary.scope.excludes_game_changers
  ) {
    throw new Error("Scoped summary must prove 2025 VCT Americas scope for Cloud9 (79) with Game Changers excluded.");
  }
  if (opponentId === C9_VCT_2025_TEAM_ID || opponentId === C9_GC_TEAM_ID) {
    throw new Error(`Invalid opponentId ("${opponentId}") for Cloud9 VCT 2025 comparison.`);
  }

  const oppSummary = summary.opponents.find((o) => o.team_id === opponentId);
  if (!oppSummary || oppSummary.league !== C9_VCT_2025_CATEGORY || oppSummary.season !== C9_VCT_2025_SEASON) {
    throw new Error(`Opponent "${opponentId}" not found with matching 2025 VCT Americas scope in scoped summary.`);
  }

  // Only attach v2 attack/defense round rates for a team whose v2 TeamReport is provably pure 2025 VCT Americas.
  const c9V2 = options?.c9V2Report ?? null;
  const oppV2 = options?.opponentV2Report ?? null;
  const c9V2Maps =
    c9V2 && c9V2.team_id === C9_VCT_2025_TEAM_ID && checkProvableVct2025Scope(c9V2).provable
      ? indexPlayedMaps(c9V2)
      : null;
  const oppV2Maps =
    oppV2 && oppV2.team_id === opponentId && checkProvableVct2025Scope(oppV2).provable
      ? indexPlayedMaps(oppV2)
      : null;

  const seenMaps = new Set<string>();
  const maps: MapComparisonRow[] = [];
  for (const row of oppSummary.maps) {
    const key = row.map.trim().toLowerCase();
    if (!key) continue;
    if (seenMaps.has(key)) {
      throw new Error(`Duplicate normalized map key "${key}" in scoped summary for opponent "${opponentId}".`);
    }
    seenMaps.add(key);

    const c9 = buildRecordFromScoped(row.c9, c9V2Maps?.get(key) ?? null);
    const opponent = buildRecordFromScoped(row.opponent, oppV2Maps?.get(key) ?? null);
    if (c9.status === "unknown" && opponent.status === "unknown") continue;

    const coverage: MapPairingCoverage =
      c9.status === "available" && opponent.status === "available"
        ? "both"
        : c9.status === "available"
          ? "c9_only"
          : "opponent_only";

    maps.push({ map: key, coverage, c9, opponent });
  }

  sortComparisonRows(maps);

  return {
    c9_scope: {
      status: "provable",
      league: C9_VCT_2025_CATEGORY,
      season: C9_VCT_2025_SEASON,
      source: "scoped_summary",
    },
    opponent_scope: {
      status: "provable",
      league: C9_VCT_2025_CATEGORY,
      season: C9_VCT_2025_SEASON,
      source: "scoped_summary",
    },
    c9: {
      team_id: summary.c9_baseline.team_id,
      name: summary.c9_baseline.name,
      category: summary.c9_baseline.league,
      leagues: [summary.c9_baseline.league],
      n_games: summary.c9_baseline.n_games,
      n_series: summary.c9_baseline.n_series,
      date_range: {
        from: summary.c9_baseline.date_range.from ?? "",
        to: summary.c9_baseline.date_range.to ?? "",
      },
      patches: [...summary.c9_baseline.patches],
    },
    opponent: {
      team_id: oppSummary.team_id,
      name: oppSummary.name,
      category: oppSummary.league,
      leagues: [oppSummary.league],
      n_games: oppSummary.n_games,
      n_series: oppSummary.n_series,
      date_range: { from: "", to: "" },
      patches: [],
    },
    maps,
    unavailable_metrics: { ...DEFAULT_UNAVAILABLE },
  };
}
