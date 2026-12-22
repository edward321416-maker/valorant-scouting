import test from "node:test";
import assert from "node:assert/strict";
import {
  C9_GC_TEAM_ID,
  C9_VCT_TEAM_ID,
  buildC9VctMatchupSummary,
  createSeriesFeedExtractor,
  leagueOf,
  seasonOf,
} from "../c9_vct_matchup_summary.mjs";

function makeSeries(series_id, event, stage = "Regular") {
  return { series_id, event, stage, scheduled_start: "2025-04-01T00:00:00Z" };
}

function makeGame({
  game_id,
  series_id,
  map,
  team1_id,
  team2_id,
  winner_team_id,
  team1_side = "defender", // Intentionally opposite of R1 in tests to verify games.csv side is never trusted.
  team2_side = "attacker",
  started_at = "2025-04-01T18:00:00Z",
  patch = "10.04",
  title = "val",
  session_valid = "True",
  finished = "True",
}) {
  return {
    title,
    series_id,
    game_id,
    map,
    patch,
    started_at,
    finished,
    winner_team_id,
    team1_id,
    team1_name: `Team ${team1_id}`,
    team1_side,
    team2_id,
    team2_name: `Team ${team2_id}`,
    team2_side,
    session_valid,
  };
}

const TEAMS = [
  { title: "val", team_id: C9_VCT_TEAM_ID, name: "Cloud9" },
  { title: "val", team_id: C9_GC_TEAM_ID, name: "Cloud9 GC" },
  { title: "val", team_id: "100", name: "Opp Alpha" },
  { title: "val", team_id: "200", name: "Common Beta" },
  { title: "val", team_id: "300", name: "Other Gamma" },
];

test("filters to valid VCT Americas 2025 games and excludes GC, invalid, other leagues, and other seasons", () => {
  const series = [
    makeSeries("s_vct_1", "VCT Americas - Stage 1 2025"),
    makeSeries("s_gc_1", "Game Changers NA - Stage 2 2026"),
    makeSeries("s_masters_1", "Masters Toronto 2025"),
    makeSeries("s_vct_2026", "VCT Americas - Kickoff 2026"),
  ];
  const games = [
    // Valid in-scope C9 VCT 2025 game
    makeGame({ game_id: "g1", series_id: "s_vct_1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID }),
    // Excluded: invalid session
    makeGame({ game_id: "g_bad_sess", series_id: "s_vct_1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100", session_valid: "False" }),
    // Excluded: unfinished
    makeGame({ game_id: "g_unfin", series_id: "s_vct_1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100", finished: "False" }),
    // Excluded: non-val title
    makeGame({ game_id: "g_lol", series_id: "s_vct_1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100", title: "lol" }),
    // Excluded: missing winner
    makeGame({ game_id: "g_nowin", series_id: "s_vct_1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "" }),
    // Excluded: Cloud9 GC in Game Changers 2026
    makeGame({ game_id: "g_gc", series_id: "s_gc_1", map: "lotus", team1_id: C9_GC_TEAM_ID, team2_id: "300", winner_team_id: C9_GC_TEAM_ID, started_at: "2026-08-01T18:00:00Z" }),
    // Excluded: Masters Toronto 2025 (distinct league)
    makeGame({ game_id: "g_masters", series_id: "s_masters_1", map: "lotus", team1_id: "100", team2_id: "200", winner_team_id: "100" }),
    // Excluded: VCT Americas 2026 (distinct season)
    makeGame({ game_id: "g_2026", series_id: "s_vct_2026", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100", started_at: "2026-02-01T18:00:00Z" }),
  ];

  const summary = buildC9VctMatchupSummary({ games, series, teams: TEAMS });
  assert.equal(summary.coverage.in_scope_valid_games, 1);
  assert.equal(summary.c9_baseline.n_games, 1);
  assert.equal(summary.c9_baseline.team_id, C9_VCT_TEAM_ID);
  // Disjoint exclusion totals: every excluded game belongs to exactly ONE primary exclusion bucket.
  const exclusionSum = Object.values(summary.coverage.exclusions).reduce((a, b) => a + b, 0);
  assert.equal(exclusionSum + summary.coverage.in_scope_valid_games, games.length);
  assert.deepEqual(summary.coverage.exclusions, {
    non_val: 1,
    invalid_session: 1,
    unfinished: 1,
    missing_winner: 1,
    invalid_map_or_teams: 0,
    missing_series: 0,
    game_changers: 1,
    c9_gc_non_gc_league: 0,
    other_league: 1,
    other_season: 1,
  });
  // Parent vs subtype counts kept strictly separate.
  assert.deepEqual(summary.coverage.exclusion_subtypes, {
    game_changers_c9_gc: 1,
    game_changers_other_teams: 0,
    c9_gc_total_excluded: 1,
  });
  assert.deepEqual(summary.coverage.other_contexts_excluded, {
    "Game Changers NA|2026": 1,
    "Masters Toronto|2025": 1,
    "VCT Americas|2026": 1,
  });

  // Explicitly rejects GC team or GC league as C9 VCT baseline.
  assert.throws(
    () => buildC9VctMatchupSummary({ games, series, teams: TEAMS, options: { c9TeamId: C9_GC_TEAM_ID } }),
    /Game Changers/,
  );
  assert.throws(
    () => buildC9VctMatchupSummary({ games, series, teams: TEAMS, options: { league: "Game Changers NA" } }),
    /Game Changers/,
  );

  assert.equal(leagueOf("VCT Americas - Stage 2 2025"), "VCT Americas");
  assert.equal(leagueOf("Game Changers NA - Stage 2 2026"), "Game Changers NA");
  assert.equal(seasonOf("VCT Americas - Stage 2 2025", "", ""), "2025");
  assert.equal(seasonOf("No Year Event", "", ""), "unknown");
});

test("computes C9 vs opponent H2H and same-map common opponents with W-L and sample counts without cross-map bleed", () => {
  const series = [
    makeSeries("s1", "VCT Americas - Stage 1 2025"),
    makeSeries("s2", "VCT Americas - Stage 1 2025"),
    makeSeries("s3", "VCT Americas - Stage 2 2025"),
    makeSeries("s4", "VCT Americas - Stage 2 2025"),
  ];
  const games = [
    // Direct H2H C9 vs 100 on lotus: C9 is 0-2 (true zero wins, NOT unknown)
    makeGame({ game_id: "g1", series_id: "s1", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100" }),
    makeGame({ game_id: "g2", series_id: "s2", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100" }),
    // Same-map common opponent 200 on lotus: C9 beat 200 twice (2-0), 100 split with 200 (1-1)
    makeGame({ game_id: "g3", series_id: "s3", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "200", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g4", series_id: "s4", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "200", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g5", series_id: "s3", map: "lotus", team1_id: "100", team2_id: "200", winner_team_id: "100" }),
    makeGame({ game_id: "g6", series_id: "s4", map: "lotus", team1_id: "100", team2_id: "200", winner_team_id: "200" }),
    // Cross-map non-common check: C9 played 300 on haven, 100 played 300 on pearl -> NOT same-map common
    makeGame({ game_id: "g7", series_id: "s3", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "300", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g8", series_id: "s4", map: "pearl", team1_id: "100", team2_id: "300", winner_team_id: "100" }),
  ];

  const summary = buildC9VctMatchupSummary({ games, series, teams: TEAMS });
  const opp100 = summary.opponents.find((o) => o.team_id === "100");
  assert.ok(opp100);
  assert.deepEqual(opp100.head_to_head_overall, {
    status: "available",
    wins: 0,
    losses: 2,
    played: 2,
    rate: 0,
    pct: 0,
  });

  const lotus = opp100.maps.find((m) => m.map === "lotus");
  assert.equal(lotus.coverage, "both");
  assert.equal(lotus.head_to_head.status, "available");
  assert.equal(lotus.head_to_head.wins, 0);
  assert.equal(lotus.head_to_head.losses, 2);
  assert.equal(lotus.head_to_head.played, 2);

  assert.equal(lotus.common_opponents.status, "available");
  assert.equal(lotus.common_opponents.n_common_opponents, 1);
  assert.deepEqual(lotus.common_opponents.c9_vs_common_total, {
    status: "available",
    wins: 2,
    losses: 0,
    played: 2,
    rate: 1,
    pct: 100,
  });
  assert.deepEqual(lotus.common_opponents.opponent_vs_common_total, {
    status: "available",
    wins: 1,
    losses: 1,
    played: 2,
    rate: 0.5,
    pct: 50,
  });
  assert.equal(lotus.common_opponents.opponents[0].team_id, "200");

  // One-sided maps have unknown H2H and unknown common opponents (no cross-map bleed from 300).
  const haven = opp100.maps.find((m) => m.map === "haven");
  assert.equal(haven.coverage, "c9_only");
  assert.equal(haven.opponent.status, "unknown");
  assert.equal(haven.head_to_head.status, "unknown");
  assert.equal(haven.common_opponents.status, "unknown");
  assert.equal(haven.common_opponents.n_common_opponents, 0);

  const pearl = opp100.maps.find((m) => m.map === "pearl");
  assert.equal(pearl.coverage, "opponent_only");
  assert.equal(pearl.c9.status, "unknown");
  assert.equal(pearl.common_opponents.status, "unknown");
});

test("splits attack-start vs defense-start map W-L using verified first regulation side only, never games.csv ending side", () => {
  const series = [makeSeries("s1", "VCT Americas - Stage 1 2025")];
  const games = [
    // games.csv team1_side is "defender" (ending side), verified R1 is "attack" -> C9 won attack-start
    makeGame({ game_id: "g1", series_id: "s1", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID, team1_side: "defender", team2_side: "attacker" }),
    // verified R1 is "attack" -> C9 lost attack-start
    makeGame({ game_id: "g2", series_id: "s1", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100", team1_side: "defender", team2_side: "attacker" }),
    // missing verified R1 -> must be counted as unknown_games, NOT defense-start or attack-start
    makeGame({ game_id: "g3", series_id: "s1", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID, team1_side: "attacker", team2_side: "defender" }),
    // malformed verified R1 (both teams marked attack) -> must be unknown_games
    makeGame({ game_id: "g4", series_id: "s1", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: "100" }),
  ];

  const firstSidesByGame = {
    g1: { [C9_VCT_TEAM_ID]: "attack", "100": "defense" },
    g2: { [C9_VCT_TEAM_ID]: "attack", "100": "defense" },
    g4: { [C9_VCT_TEAM_ID]: "attack", "100": "attack" },
  };

  const summary = buildC9VctMatchupSummary({ games, series, teams: TEAMS, firstSidesByGame });
  const haven = summary.c9_baseline.maps.find((m) => m.map === "haven");
  assert.deepEqual(haven.first_side.coverage, { verified_games: 2, unknown_games: 2, total_games: 4 });
  assert.deepEqual(haven.first_side.attack_start, {
    status: "available",
    wins: 1,
    losses: 1,
    played: 2,
    rate: 0.5,
    pct: 50,
  });
  // C9 had 0 verified defense-start games -> unknown, not 0%.
  assert.equal(haven.first_side.defense_start.status, "unknown");
  assert.equal(haven.first_side.defense_start.wins, null);
  assert.equal(haven.first_side.defense_start.played, 0);

  // Opponent 100 had 2 verified defense-start games (1-1) and 0 verified attack-start games (unknown).
  const opp100Haven = summary.opponents.find((o) => o.team_id === "100").maps.find((m) => m.map === "haven");
  assert.deepEqual(opp100Haven.opponent.first_side.defense_start, {
    status: "available",
    wins: 1,
    losses: 1,
    played: 2,
    rate: 0.5,
    pct: 50,
  });
  assert.equal(opp100Haven.opponent.first_side.attack_start.status, "unknown");
});

test("tracks only observed explicit veto coverage and pick/ban counts and never imputes unplayed as banned", () => {
  const series = [
    makeSeries("s_with_veto", "VCT Americas - Stage 2 2025"),
    makeSeries("s_no_veto", "VCT Americas - Kickoff 2025"),
  ];
  const games = [
    makeGame({ game_id: "g1", series_id: "s_with_veto", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g2", series_id: "s_no_veto", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "200", winner_team_id: C9_VCT_TEAM_ID }),
  ];

  // Explicit veto observed ONLY in s_with_veto; s_no_veto has no veto data.
  const vetoBySeries = {
    s_with_veto: {
      has_explicit_veto: true,
      actions: [
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "abyss" },
        { action: "ban", team_id: "100", map: "pearl" },
        { action: "pick", team_id: C9_VCT_TEAM_ID, map: "lotus" },
        { action: "decider", team_id: null, map: "ascent" },
      ],
    },
  };

  const summary = buildC9VctMatchupSummary({ games, series, teams: TEAMS, vetoBySeries });
  assert.equal(summary.c9_baseline.veto_summary.coverage.total_series, 2);
  assert.equal(summary.c9_baseline.veto_summary.coverage.series_with_explicit_veto, 1);
  assert.equal(summary.c9_baseline.veto_summary.coverage.missing_series, 1);
  assert.equal(summary.c9_baseline.veto_summary.coverage.complete_series, 0);
  assert.equal(summary.c9_baseline.veto_summary.coverage.unexpected_series, 1);
  assert.equal(summary.c9_baseline.veto_summary.unplayed_is_not_ban, true);
  assert.equal(summary.c9_baseline.veto_summary.maps.abyss.bans, 1);
  assert.equal(summary.c9_baseline.veto_summary.maps.pearl.banned_against, 1);
  assert.equal(summary.c9_baseline.veto_summary.maps.lotus.picks, 1);
  assert.equal(summary.c9_baseline.veto_summary.maps.ascent.deciders, 1);
  // Unplayed map "bind" with no explicit ban event is NOT present as banned.
  assert.equal(summary.c9_baseline.veto_summary.maps.bind, undefined);

  // Opponent 200 only played in s_no_veto -> veto status must be "unknown", never 0 bans.
  const opp200 = summary.opponents.find((o) => o.team_id === "200");
  assert.deepEqual(opp200.veto_coverage, {
    total_series: 1,
    series_with_explicit_veto: 0,
    complete_series: 0,
    partial_series: 0,
    unexpected_series: 0,
    missing_series: 1,
  });
  const opp200Haven = opp200.maps.find((m) => m.map === "haven");
  assert.equal(opp200Haven.veto.opponent.status, "unknown");
  assert.equal(opp200Haven.veto.opponent.bans, null);
  assert.equal(opp200Haven.veto.h2h.status, "unknown");
  assert.equal(opp200Haven.veto.h2h.c9_bans, null);

  // Opponent 100 played in s_with_veto -> exact observed H2H veto counts preserved, without claiming complete.
  const opp100Lotus = summary.opponents.find((o) => o.team_id === "100").maps.find((m) => m.map === "lotus");
  assert.equal(opp100Lotus.veto.h2h.status, "observed");
  assert.equal(opp100Lotus.veto.h2h.completeness, "incomplete");
  assert.equal(opp100Lotus.veto.h2h.c9_picks, 1);
  assert.equal(opp100Lotus.veto.h2h.opponent_bans, 0);
});

test("feed extractor handles round-1 restarts and ! cancellation events cleanly", () => {
  const ext = createSeriesFeedExtractor();
  ext.processEnvelope({
    events: [
      { type: "team-banned-map", actor: { id: C9_VCT_TEAM_ID }, target: { state: { name: "Abyss" } } },
      { type: "team-!banned-map", actor: { id: C9_VCT_TEAM_ID }, target: { state: { name: "Abyss" } } },
      { type: "team-banned-map", actor: { id: C9_VCT_TEAM_ID }, target: { state: { name: "Split" } } },
      { type: "game-started-round", actor: { id: "g1" } },
      {
        type: "round-ended-freezetime",
        actor: {
          state: {
            sequenceNumber: 1,
            teams: [
              { id: C9_VCT_TEAM_ID, side: "attacker" },
              { id: "100", side: "defender" },
            ],
          },
        },
      },
      // Round 1 cancelled and restarted with swapped sides
      { type: "game-!started-round", actor: { id: "g1" }, target: { state: { sequenceNumber: 1 } } },
      { type: "game-started-round", actor: { id: "g1" } },
      {
        type: "round-ended-freezetime",
        actor: {
          state: {
            sequenceNumber: 1,
            teams: [
              { id: C9_VCT_TEAM_ID, side: "defender" },
              { id: "100", side: "attacker" },
            ],
          },
        },
      },
      // Round 13 must not overwrite Round 1 side
      {
        type: "round-ended-freezetime",
        actor: {
          state: {
            sequenceNumber: 13,
            teams: [
              { id: C9_VCT_TEAM_ID, side: "attacker" },
              { id: "100", side: "defender" },
            ],
          },
        },
      },
    ],
  });

  const out = ext.finalize();
  assert.deepEqual(out.firstSidesByGame.g1, { [C9_VCT_TEAM_ID]: "defense", "100": "attack" });
  assert.equal(out.veto.has_explicit_veto, true);
  assert.deepEqual(out.veto.actions, [{ action: "ban", team_id: C9_VCT_TEAM_ID, map: "split" }]);
});

test("regression: game-!started-round with missing sequenceNumber must not silently erase verified R1", () => {
  const ext = createSeriesFeedExtractor();
  ext.processEnvelope({
    events: [
      { type: "game-started-round", actor: { id: "g1" } },
      {
        type: "round-ended-freezetime",
        actor: {
          state: {
            sequenceNumber: 1,
            teams: [
              { id: C9_VCT_TEAM_ID, side: "attacker" },
              { id: "100", side: "defender" },
            ],
          },
        },
      },
      // Later cancellation event missing sequenceNumber must NOT erase verified R1.
      { type: "game-!started-round", actor: { id: "g1" }, target: { state: {} } },
    ],
  });
  const out = ext.finalize();
  assert.deepEqual(out.firstSidesByGame.g1, { [C9_VCT_TEAM_ID]: "attack", "100": "defense" });
});

test("regression: deduplicates replayed veto events while respecting cancellations and re-entry", () => {
  const ext = createSeriesFeedExtractor();
  ext.processEnvelope({
    events: [
      { type: "tournament-started-series", target: { state: { format: { nameShortened: "Bo3" } } } },
      { type: "team-banned-map", actor: { id: C9_VCT_TEAM_ID }, target: { state: { name: "abyss" } } },
      // Duplicate replay of same ban -> deduplicated
      { type: "team-banned-map", actor: { id: C9_VCT_TEAM_ID }, target: { state: { name: "abyss" } } },
      // Ban, cancel, then re-ban -> kept once
      { type: "team-banned-map", actor: { id: "100" }, target: { state: { name: "split" } } },
      { type: "team-!banned-map", actor: { id: "100" }, target: { state: { name: "split" } } },
      { type: "team-banned-map", actor: { id: "100" }, target: { state: { name: "split" } } },
    ],
  });
  const out = ext.finalize();
  assert.equal(out.format, "best-of-3");
  assert.equal(out.veto.duplicate_events_deduplicated, 1);
  assert.equal(out.veto.cancellations_applied, 1);
  assert.deepEqual(out.veto.actions, [
    { action: "ban", team_id: C9_VCT_TEAM_ID, map: "abyss" },
    { action: "ban", team_id: "100", map: "split" },
  ]);
});

test("regression: separates veto completeness (missing, partial, unexpected, complete Bo3/Bo5), stage coverage including Kickoff, and avoids fictitious zeros for unobserved maps", () => {
  const series = [
    makeSeries("s_kickoff", "VCT Americas - Kickoff 2025", "Knockouts"),
    makeSeries("s_bo3_complete", "VCT Americas - Stage 1 2025", "Regular Season"),
    makeSeries("s_bo3_partial", "VCT Americas - Stage 1 2025", "Regular Season"),
    makeSeries("s_bo3_odd", "VCT Americas - Stage 2 2025", "Regular Season"),
    makeSeries("s_bo5_std", "VCT Americas - Stage 2 2025", "Playoffs"),
    makeSeries("s_bo5_ub", "VCT Americas - Stage 2 2025", "Playoffs"),
  ];
  const games = [
    makeGame({ game_id: "g_k", series_id: "s_kickoff", map: "haven", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g_c", series_id: "s_bo3_complete", map: "lotus", team1_id: C9_VCT_TEAM_ID, team2_id: "100", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g_p", series_id: "s_bo3_partial", map: "pearl", team1_id: C9_VCT_TEAM_ID, team2_id: "200", winner_team_id: C9_VCT_TEAM_ID }),
    makeGame({ game_id: "g_o", series_id: "s_bo3_odd", map: "ascent", team1_id: C9_VCT_TEAM_ID, team2_id: "200", winner_team_id: "200" }),
    makeGame({ game_id: "g_b5s", series_id: "s_bo5_std", map: "lotus", team1_id: "100", team2_id: "200", winner_team_id: "100" }),
    makeGame({ game_id: "g_b5u", series_id: "s_bo5_ub", map: "haven", team1_id: "100", team2_id: "300", winner_team_id: "100" }),
  ];

  const vetoBySeries = {
    // s_kickoff: missing (no entry)
    s_bo3_complete: {
      format: "best-of-3",
      has_explicit_veto: true,
      actions: [
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "abyss" },
        { action: "ban", team_id: "100", map: "bind" },
        { action: "pick", team_id: C9_VCT_TEAM_ID, map: "lotus" },
        { action: "pick", team_id: "100", map: "haven" },
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "split" },
        { action: "ban", team_id: "100", map: "icebox" },
        { action: "decider", team_id: null, map: "ascent" },
      ],
    },
    s_bo3_partial: {
      format: "best-of-3",
      has_explicit_veto: true,
      actions: [
        // 6-step Bo3 prefix missing decider
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "abyss" },
        { action: "ban", team_id: "200", map: "bind" },
        { action: "pick", team_id: C9_VCT_TEAM_ID, map: "pearl" },
        { action: "pick", team_id: "200", map: "haven" },
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "split" },
        { action: "ban", team_id: "200", map: "icebox" },
      ],
    },
    s_bo3_odd: {
      format: "best-of-3",
      has_explicit_veto: true,
      actions: [
        // Odd Bo3 sequence: 6th action is pick instead of ban (BA-BB-PA-PB-BA-PB-D)
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "abyss" },
        { action: "ban", team_id: "200", map: "bind" },
        { action: "pick", team_id: C9_VCT_TEAM_ID, map: "ascent" },
        { action: "pick", team_id: "200", map: "haven" },
        { action: "ban", team_id: C9_VCT_TEAM_ID, map: "split" },
        { action: "pick", team_id: "200", map: "icebox" },
        { action: "decider", team_id: null, map: "lotus" },
      ],
    },
    s_bo5_std: {
      format: "best-of-5",
      has_explicit_veto: true,
      actions: [
        { action: "ban", team_id: "100", map: "abyss" },
        { action: "ban", team_id: "200", map: "bind" },
        { action: "pick", team_id: "100", map: "lotus" },
        { action: "pick", team_id: "200", map: "haven" },
        { action: "pick", team_id: "100", map: "pearl" },
        { action: "pick", team_id: "200", map: "split" },
        { action: "decider", team_id: null, map: "ascent" },
      ],
    },
    s_bo5_ub: {
      format: "best-of-5",
      has_explicit_veto: true,
      actions: [
        // Upper-bracket 2-ban Bo5 (BA-BA-PA-PB-PA-PB-D)
        { action: "ban", team_id: "100", map: "abyss" },
        { action: "ban", team_id: "100", map: "bind" },
        { action: "pick", team_id: "100", map: "haven" },
        { action: "pick", team_id: "300", map: "lotus" },
        { action: "pick", team_id: "100", map: "pearl" },
        { action: "pick", team_id: "300", map: "split" },
        { action: "decider", team_id: null, map: "ascent" },
      ],
    },
  };

  const summary = buildC9VctMatchupSummary({ games, series, teams: TEAMS, vetoBySeries });
  const ev = summary.coverage.explicit_veto;
  assert.equal(ev.total_series, 6);
  assert.equal(ev.series_with_explicit_veto, 5);
  assert.equal(ev.complete_series, 3); // Bo3 complete + Bo5 std + Bo5 UB
  assert.equal(ev.partial_series, 1);
  assert.equal(ev.unexpected_series, 1);
  assert.equal(ev.missing_series, 1);
  assert.equal(ev.complete_series + ev.partial_series + ev.unexpected_series, ev.series_with_explicit_veto);
  assert.equal(ev.series_with_explicit_veto + ev.missing_series, ev.total_series);

  // Stage coverage includes Kickoff explicitly as 0 complete / 1 missing.
  const kickoff = ev.by_stage["VCT Americas - Kickoff 2025 | Knockouts"];
  assert.deepEqual(kickoff, {
    total_series: 1,
    series_with_explicit_veto: 0,
    complete_series: 0,
    partial_series: 0,
    unexpected_series: 0,
    missing_series: 1,
  });

  // C9 has 4 series: 1 complete, 1 partial, 1 unexpected, 1 missing -> valid observations preserved, not called complete.
  const c9Veto = summary.c9_baseline.veto_summary;
  assert.equal(c9Veto.coverage.complete_series, 1);
  assert.equal(c9Veto.coverage.partial_series, 1);
  assert.equal(c9Veto.coverage.unexpected_series, 1);
  assert.equal(c9Veto.coverage.missing_series, 1);
  // Valid observations preserved across complete + partial + unexpected (abyss banned in all 3).
  assert.equal(c9Veto.maps.abyss.bans, 3);
  assert.equal(c9Veto.maps.abyss.observed_in_complete_series, 1);
  assert.equal(c9Veto.maps.abyss.observed_in_incomplete_series, 2);

  // Unobserved map ("sunset" never in any veto event) must NOT get fictitious zero counts.
  const opp100 = summary.opponents.find((o) => o.team_id === "100");
  const opp100Pearl = opp100.maps.find((m) => m.map === "pearl");
  // In C9 vs 100 H2H (s_kickoff missing + s_bo3_complete), "pearl" was NOT in s_bo3_complete veto -> unobserved, NOT bans: 0!
  assert.equal(opp100Pearl.veto.h2h.status, "unobserved");
  assert.equal(opp100Pearl.veto.h2h.c9_bans, null);
  assert.equal(opp100Pearl.veto.h2h.opponent_bans, null);
});
