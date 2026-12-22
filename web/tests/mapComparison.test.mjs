import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  C9_GC_CATEGORY,
  C9_GC_TEAM_ID,
  C9_VCT_2025_CATEGORY,
  C9_VCT_2025_TEAM_ID,
  buildRateMetric,
  checkProvableVct2025Scope,
  compareC9VctFromScopedSummary,
  compareC9VctWithOpponent,
  findC9Vct2025IndexEntry,
  isC9GcTeam,
  isC9Vct2025Team,
} from "../src/analysis/mapComparison.ts";

function makeMap(
  map,
  {
    n_games,
    n_wins,
    atkWon,
    atkPlayed,
    defWon,
    defPlayed,
  },
) {
  return {
    map,
    n_games,
    n_wins,
    rounds: {
      attack: { played: atkPlayed, won: atkWon },
      defense: { played: defPlayed, won: defWon },
    },
    pistol: { played: 0, won: 0 },
    comps: [],
    plants: {
      n_attack_rounds: atkPlayed,
      n_plants: 0,
      sites: { a: 0, b: 0 },
      plant_time_s: { p25: 0, median: 0, p75: 0 },
    },
    players: [],
    utility: [],
    tendencies: [],
  };
}

function makeTeam({ team_id, name, category, maps }) {
  return {
    schema_version: 2,
    is_example: true,
    team_id,
    name,
    other_names: [],
    category,
    leagues: [category],
    n_games: maps.reduce((s, m) => s + m.n_games, 0),
    n_series: maps.length,
    date_range: { from: "2025-01-01", to: "2025-08-30" },
    patches: ["10.00"],
    maps,
  };
}

test("distinguishes Cloud9 VCT 2025 (79) from Cloud9 GC (3429) in synthetic and local index metadata", () => {
  const syntheticIndex = {
    schema_version: 2,
    is_example: true,
    generated_at: "2026-12-22T00:00:00Z",
    categories: [C9_VCT_2025_CATEGORY, C9_GC_CATEGORY],
    teams: [
      {
        team_id: C9_GC_TEAM_ID,
        name: "Cloud9 GC",
        category: C9_GC_CATEGORY,
        leagues: [C9_GC_CATEGORY],
        n_games: 21,
        n_wins: 10,
        top_maps: ["lotus"],
        last_played: "2026-09-03",
      },
      {
        team_id: C9_VCT_2025_TEAM_ID,
        name: "Cloud9",
        category: C9_VCT_2025_CATEGORY,
        leagues: [C9_VCT_2025_CATEGORY],
        n_games: 45,
        n_wins: 23,
        top_maps: ["lotus"],
        last_played: "2025-08-30",
      },
    ],
  };

  const vctEntry = findC9Vct2025IndexEntry(syntheticIndex);
  assert.ok(vctEntry);
  assert.equal(vctEntry.team_id, C9_VCT_2025_TEAM_ID);
  assert.equal(isC9Vct2025Team(vctEntry), true);
  assert.equal(isC9GcTeam(vctEntry), false);

  const gcOnlyIndex = { ...syntheticIndex, teams: [syntheticIndex.teams[0]] };
  assert.equal(findC9Vct2025IndexEntry(gcOnlyIndex), null);
  assert.equal(isC9GcTeam(syntheticIndex.teams[0]), true);
  assert.equal(isC9Vct2025Team(syntheticIndex.teams[0]), false);

  const c9GcReport = makeTeam({
    team_id: C9_GC_TEAM_ID,
    name: "Cloud9 GC",
    category: C9_GC_CATEGORY,
    maps: [makeMap("lotus", { n_games: 2, n_wins: 1, atkWon: 10, atkPlayed: 20, defWon: 12, defPlayed: 20 })],
  });
  const opp = makeTeam({
    team_id: "999999",
    name: "Synthetic Opponent",
    category: C9_VCT_2025_CATEGORY,
    maps: [makeMap("lotus", { n_games: 2, n_wins: 1, atkWon: 9, atkPlayed: 20, defWon: 11, defPlayed: 20 })],
  });
  assert.throws(() => compareC9VctWithOpponent(c9GcReport, opp), /Cloud9 VCT 2025/);

  // Verify constants match the local web/public/data/index.json metadata without loading team dumps.
  const localIndexPath = resolve(import.meta.dirname, "../public/data/index.json");
  const localIndex = JSON.parse(readFileSync(localIndexPath, "utf8"));
  const realVct = findC9Vct2025IndexEntry(localIndex);
  assert.ok(realVct);
  assert.equal(realVct.team_id, C9_VCT_2025_TEAM_ID);
  assert.equal(realVct.category, C9_VCT_2025_CATEGORY);
  const realGc = localIndex.teams.find((t) => t.team_id === C9_GC_TEAM_ID);
  assert.ok(realGc);
  assert.equal(isC9GcTeam(realGc), true);
  assert.equal(isC9Vct2025Team(realGc), false);
});

test("preserves separate attack/defense denominators, wins, losses, and rates independently", () => {
  const c9 = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("haven", { n_games: 4, n_wins: 3, atkWon: 29, atkPlayed: 48, defWon: 21, defPlayed: 40 }),
    ],
  });
  const opp = makeTeam({
    team_id: "9001",
    name: "Opp A",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("haven", { n_games: 3, n_wins: 1, atkWon: 15, atkPlayed: 36, defWon: 0, defPlayed: 0 }),
    ],
  });

  const res = compareC9VctWithOpponent(c9, opp);
  assert.equal(res.maps.length, 1);
  const haven = res.maps[0];
  assert.equal(haven.coverage, "both");

  assert.equal(haven.c9.status, "available");
  assert.deepEqual(haven.c9.map_record, {
    status: "available",
    wins: 3,
    losses: 1,
    played: 4,
    rate: 0.75,
    pct: 75,
  });
  assert.deepEqual(haven.c9.rounds.attack, {
    status: "available",
    wins: 29,
    losses: 19,
    played: 48,
    rate: 29 / 48,
    pct: 60,
  });
  assert.deepEqual(haven.c9.rounds.defense, {
    status: "available",
    wins: 21,
    losses: 19,
    played: 40,
    rate: 21 / 40,
    pct: 53,
  });

  // Opponent has valid attack rounds but 0 recorded defense rounds -> defense is unknown, not 0% wins.
  assert.equal(haven.opponent.status, "available");
  assert.equal(haven.opponent.rounds.attack.status, "available");
  assert.equal(haven.opponent.rounds.attack.played, 36);
  assert.equal(haven.opponent.rounds.defense.status, "unknown");
  assert.equal(haven.opponent.rounds.defense.wins, null);
  assert.equal(haven.opponent.rounds.defense.rate, null);
});

test("pairs one-sided and missing maps as unknown without inferring veto or first-side outcomes", () => {
  const c9 = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("lotus", { n_games: 5, n_wins: 4, atkWon: 35, atkPlayed: 60, defWon: 30, defPlayed: 55 }),
      makeMap("pearl", { n_games: 3, n_wins: 2, atkWon: 20, atkPlayed: 36, defWon: 18, defPlayed: 33 }),
    ],
  });
  const opp = makeTeam({
    team_id: "9002",
    name: "Opp B",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("lotus", { n_games: 2, n_wins: 1, atkWon: 11, atkPlayed: 24, defWon: 12, defPlayed: 22 }),
      makeMap("ascent", { n_games: 4, n_wins: 3, atkWon: 25, atkPlayed: 45, defWon: 28, defPlayed: 44 }),
    ],
  });

  const res = compareC9VctWithOpponent(c9, opp);
  assert.deepEqual(
    res.maps.map((m) => [m.map, m.coverage]),
    [
      ["lotus", "both"],
      ["pearl", "c9_only"],
      ["ascent", "opponent_only"],
    ],
  );

  const pearl = res.maps.find((m) => m.map === "pearl");
  assert.equal(pearl.c9.status, "available");
  assert.equal(pearl.opponent.status, "unknown");
  assert.equal(pearl.opponent.sample_games, 0);
  assert.equal(pearl.opponent.map_record.status, "unknown");
  assert.equal(pearl.opponent.map_record.wins, null);
  assert.equal(pearl.opponent.map_record.rate, null);
  assert.equal(pearl.opponent.rounds.attack.status, "unknown");
  assert.equal(pearl.opponent.rounds.defense.status, "unknown");

  const ascent = res.maps.find((m) => m.map === "ascent");
  assert.equal(ascent.c9.status, "unknown");
  assert.equal(ascent.c9.map_record.wins, null);
  assert.equal(ascent.opponent.status, "available");

  // Missing metrics remain explicitly unknown, never inferred.
  assert.deepEqual(res.unavailable_metrics, {
    veto: "unknown",
    first_side_map_outcome: "unknown",
    direct_head_to_head: "unknown",
    common_opponents: "unknown",
    comp_matchups: "unknown",
  });
  assert.equal("banned" in pearl.opponent, false);
  assert.equal("first_side" in pearl.c9, false);
});

test("distinguishes true zero wins (0/N) from unavailable/unknown (0/0 or missing map)", () => {
  const trueZero = buildRateMetric(0, 12);
  assert.deepEqual(trueZero, {
    status: "available",
    wins: 0,
    losses: 12,
    played: 12,
    rate: 0,
    pct: 0,
  });

  const unknownZeroDenom = buildRateMetric(0, 0);
  assert.deepEqual(unknownZeroDenom, {
    status: "unknown",
    wins: null,
    losses: null,
    played: 0,
    rate: null,
    pct: null,
  });

  const c9 = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("bind", { n_games: 2, n_wins: 0, atkWon: 0, atkPlayed: 24, defWon: 10, defPlayed: 20 }),
    ],
  });
  const opp = makeTeam({
    team_id: "9003",
    name: "Opp C",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("bind", { n_games: 0, n_wins: 0, atkWon: 0, atkPlayed: 0, defWon: 0, defPlayed: 0 }),
    ],
  });

  const res = compareC9VctWithOpponent(c9, opp);
  const bind = res.maps[0];
  assert.equal(bind.coverage, "c9_only");
  assert.equal(bind.c9.status, "available");
  assert.equal(bind.c9.map_record.status, "available");
  assert.equal(bind.c9.map_record.wins, 0);
  assert.equal(bind.c9.map_record.losses, 2);
  assert.equal(bind.c9.map_record.pct, 0);
  assert.equal(bind.c9.rounds.attack.status, "available");
  assert.equal(bind.c9.rounds.attack.wins, 0);
  assert.equal(bind.c9.rounds.attack.played, 24);
  assert.equal(bind.c9.rounds.attack.pct, 0);

  assert.equal(bind.opponent.status, "unknown");
  assert.equal(bind.opponent.map_record.status, "unknown");
  assert.equal(bind.opponent.map_record.wins, null);
  assert.equal(bind.opponent.rounds.attack.status, "unknown");
});

test("regression: rejects mixed Masters v2 opponent totals (Lotus 10-4 mixed vs 7-4 league-only) and avoids mixing side rates", () => {
  const c9V2 = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("lotus", { n_games: 8, n_wins: 5, atkWon: 50, atkPlayed: 96, defWon: 44, defPlayed: 88 }),
    ],
  });
  // Anonymous opponent with mixed VCT Americas + Masters Toronto v2 totals (Lotus 10-4 mixed).
  const mixedOppV2 = {
    ...makeTeam({
      team_id: "9100",
      name: "Anonymous Mixed Opp",
      category: C9_VCT_2025_CATEGORY,
      maps: [
        makeMap("lotus", { n_games: 14, n_wins: 10, atkWon: 90, atkPlayed: 160, defWon: 82, defPlayed: 150 }),
        makeMap("icebox", { n_games: 3, n_wins: 2, atkWon: 20, atkPlayed: 36, defWon: 18, defPlayed: 30 }),
      ],
    }),
    leagues: ["VCT Americas", "Masters Toronto"],
  };

  assert.equal(checkProvableVct2025Scope(c9V2).provable, true);
  assert.deepEqual(checkProvableVct2025Scope(mixedOppV2), { provable: false, reason: "mixed_leagues" });

  // Direct v2 comparison must NOT leak mixed 10-4 Lotus record, mixed side rates, or unprovable opponent-only maps.
  const direct = compareC9VctWithOpponent(c9V2, mixedOppV2);
  assert.equal(direct.opponent_scope.status, "unknown");
  assert.equal(direct.opponent_scope.reason, "mixed_leagues");
  assert.deepEqual(direct.maps.map((m) => m.map), ["lotus"]);
  const directLotus = direct.maps[0];
  assert.equal(directLotus.c9.status, "available");
  assert.equal(directLotus.opponent.status, "unknown");
  assert.equal(directLotus.opponent.map_record.wins, null);
  assert.equal(directLotus.opponent.rounds.attack.status, "unknown");
  assert.equal(directLotus.opponent.rounds.defense.status, "unknown");

  // Scoped 2025 VCT Americas summary supplies league-only 7-4 Lotus without mixing v2 side rates.
  const scopedSummary = {
    schema: "c9-vct-map-matchup-summary/v1-draft",
    scope: {
      c9_team_id: C9_VCT_2025_TEAM_ID,
      league: C9_VCT_2025_CATEGORY,
      season: "2025",
      excluded_team_ids: [C9_GC_TEAM_ID],
      excludes_game_changers: true,
    },
    c9_baseline: {
      team_id: C9_VCT_2025_TEAM_ID,
      name: "Cloud9",
      league: C9_VCT_2025_CATEGORY,
      season: "2025",
      n_games: 8,
      n_series: 4,
      date_range: { from: "2025-01-16", to: "2025-08-30" },
      patches: ["10.00"],
      maps: [],
    },
    opponents: [
      {
        team_id: "9100",
        name: "Anonymous Mixed Opp",
        league: C9_VCT_2025_CATEGORY,
        season: "2025",
        n_games: 11,
        n_series: 5,
        maps: [
          {
            map: "lotus",
            coverage: "both",
            c9: {
              status: "available",
              map_record: { status: "available", wins: 5, losses: 3, played: 8, rate: 5 / 8, pct: 63 },
            },
            opponent: {
              status: "available",
              map_record: { status: "available", wins: 7, losses: 4, played: 11, rate: 7 / 11, pct: 64 },
            },
          },
        ],
      },
    ],
  };

  const scoped = compareC9VctFromScopedSummary(scopedSummary, "9100", {
    c9V2Report: c9V2,
    opponentV2Report: mixedOppV2,
  });
  assert.equal(scoped.opponent_scope.status, "provable");
  assert.equal(scoped.opponent_scope.source, "scoped_summary");
  const scopedLotus = scoped.maps[0];
  // League-only 7-4, NOT mixed 10-4!
  assert.equal(scopedLotus.opponent.status, "available");
  assert.equal(scopedLotus.opponent.map_record.wins, 7);
  assert.equal(scopedLotus.opponent.map_record.losses, 4);
  assert.equal(scopedLotus.opponent.map_record.played, 11);
  // C9 v2 is provably pure VCT 2025 -> side rates available; opponent v2 is mixed -> side rates remain unknown!
  assert.equal(scopedLotus.c9.rounds.attack.status, "available");
  assert.equal(scopedLotus.opponent.rounds.attack.status, "unknown");
  assert.equal(scopedLotus.opponent.rounds.defense.status, "unknown");
});

test("regression: blocks GC, other-season, and unprovable scope on both teams and detects duplicate normalized map keys", () => {
  const c9Pure = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [makeMap("lotus", { n_games: 2, n_wins: 1, atkWon: 12, atkPlayed: 24, defWon: 10, defPlayed: 20 })],
  });
  const c9Mixed = { ...c9Pure, leagues: ["VCT Americas", "Masters Toronto"] };
  const oppPure = makeTeam({
    team_id: "9200",
    name: "Pure VCT Opp",
    category: C9_VCT_2025_CATEGORY,
    maps: [makeMap("lotus", { n_games: 2, n_wins: 1, atkWon: 11, atkPlayed: 24, defWon: 11, defPlayed: 20 })],
  });
  assert.throws(() => compareC9VctWithOpponent(c9Mixed, oppPure), /provable.*VCT Americas.*2025/i);

  const oppGc = makeTeam({
    team_id: C9_GC_TEAM_ID,
    name: "Cloud9 GC",
    category: C9_GC_CATEGORY,
    maps: [makeMap("lotus", { n_games: 2, n_wins: 2, atkWon: 15, atkPlayed: 20, defWon: 11, defPlayed: 20 })],
  });
  const gcRes = compareC9VctWithOpponent(c9Pure, oppGc);
  assert.equal(gcRes.opponent_scope.status, "unknown");
  assert.equal(gcRes.opponent_scope.reason, "game_changers");
  assert.equal(gcRes.maps[0].opponent.status, "unknown");

  const opp2026 = {
    ...oppPure,
    team_id: "9201",
    date_range: { from: "2026-01-15", to: "2026-05-01" },
  };
  const seasonRes = compareC9VctWithOpponent(c9Pure, opp2026);
  assert.equal(seasonRes.opponent_scope.status, "unknown");
  assert.equal(seasonRes.opponent_scope.reason, "other_season");
  assert.equal(seasonRes.maps[0].opponent.status, "unknown");

  // Duplicate map keys after normalization must throw rather than silently drop.
  const c9DupMap = makeTeam({
    team_id: C9_VCT_2025_TEAM_ID,
    name: "Cloud9",
    category: C9_VCT_2025_CATEGORY,
    maps: [
      makeMap("Lotus", { n_games: 2, n_wins: 1, atkWon: 10, atkPlayed: 20, defWon: 10, defPlayed: 20 }),
      makeMap(" lotus ", { n_games: 3, n_wins: 2, atkWon: 15, atkPlayed: 30, defWon: 15, defPlayed: 30 }),
    ],
  });
  assert.throws(() => compareC9VctWithOpponent(c9DupMap, oppPure), /duplicate.*map.*lotus/i);
});
