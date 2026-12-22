import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBacktestSignals,
  stageOfEvent,
  wilsonInterval95,
} from "../backtest_map_signals.mjs";

function makeSeries(series_id, event, scheduled_start, stage = "Regular Season") {
  return { series_id, event, stage, scheduled_start, file: `val/${series_id}.jsonl.zst` };
}

function makeGame({
  game_id,
  series_id,
  map,
  started_at,
  team1_id,
  team2_id,
  team1_score,
  team2_score,
  winner_team_id,
  session_valid = "True",
  finished = "True",
}) {
  return {
    title: "val",
    series_id,
    game_id,
    map,
    started_at,
    finished,
    winner_team_id: winner_team_id ?? (team1_score > team2_score ? team1_id : team2_id),
    team1_id,
    team2_id,
    team1_score: String(team1_score),
    team2_score: String(team2_score),
    session_valid,
  };
}

function makeBo3Veto(teamA, teamB, [b1, b2, p1, p2, b3, b4, dec]) {
  return {
    format: "best-of-3",
    has_explicit_veto: true,
    actions: [
      { action: "ban", team_id: teamA, map: b1 },
      { action: "ban", team_id: teamB, map: b2 },
      { action: "pick", team_id: teamA, map: p1 },
      { action: "pick", team_id: teamB, map: p2 },
      { action: "ban", team_id: teamA, map: b3 },
      { action: "ban", team_id: teamB, map: b4 },
      { action: "decider", team_id: null, map: dec },
    ],
  };
}

test("wilsonInterval95 and stageOfEvent compute expected values", () => {
  assert.deepEqual(wilsonInterval95(0, 0), { low: null, high: null });
  const w = wilsonInterval95(50, 100);
  assert.ok(w.low > 0.40 && w.low < 0.41);
  assert.ok(w.high > 0.59 && w.high < 0.60);
  const w1 = wilsonInterval95(10, 10);
  assert.equal(w1.high, 1);
  assert.ok(w1.low > 0.72 && w1.low < 0.73);

  assert.equal(stageOfEvent("VCT Americas - Kickoff 2025"), "Kickoff");
  assert.equal(stageOfEvent("VCT Americas - Stage 1 2025"), "Stage 1");
  assert.equal(stageOfEvent("VCT Americas - Stage 2 2025"), "Stage 2");
});

test("future and not-yet-ended matches never count, same-series games never leak, and ties are excluded", () => {
  const series = [
    makeSeries("s1", "VCT Americas - Stage 1 2025", "2025-04-01T18:00:00Z"),
    makeSeries("s2", "VCT Americas - Stage 1 2025", "2025-04-03T18:00:00Z"),
    // s3 starts at 2025-04-05T18:00Z; s_same_day starts 16:00Z but ends 18:30Z (>= s3 cutoff) -> MUST NOT count for s3!
    makeSeries("s_same_day", "VCT Americas - Stage 1 2025", "2025-04-05T16:00:00Z"),
    makeSeries("s3", "VCT Americas - Stage 1 2025", "2025-04-05T18:00:00Z"),
    // s_future starts after s3 -> MUST NOT count for s3!
    makeSeries("s_future", "VCT Americas - Stage 1 2025", "2025-04-10T18:00:00Z"),
  ];

  const games = [
    // s1 (Apr 1): T1 beats T3 on lotus 13-7 (T1: 1-0, 13/20 = 65%)
    makeGame({ game_id: "g1", series_id: "s1", map: "lotus", started_at: "2025-04-01T18:05:00Z", team1_id: "T1", team2_id: "T3", team1_score: 13, team2_score: 7 }),
    // s2 (Apr 3): T2 beats T3 on lotus 13-7 (T2: 1-0, 13/20 = 65%) -> EXACT TIE with T1 on map WR and round WR!
    makeGame({ game_id: "g2", series_id: "s2", map: "lotus", started_at: "2025-04-03T18:05:00Z", team1_id: "T2", team2_id: "T3", team1_score: 13, team2_score: 7 }),
    // s_same_day (Apr 5 16:00, ends 18:30 AFTER s3 18:00): T1 loses to T4 0-13 -> if leaked, would break tie!
    makeGame({ game_id: "g_sd", series_id: "s_same_day", map: "lotus", started_at: "2025-04-05T16:05:00Z", team1_id: "T1", team2_id: "T4", team1_score: 0, team2_score: 13 }),
    // s3 (Apr 5 18:00): T1 vs T2 on lotus twice (game 1 and game 2) -> both must see exact tie (excluded from 1a/1b)
    // and game 1 must NOT create an H2H record for game 2!
    makeGame({ game_id: "g3a", series_id: "s3", map: "lotus", started_at: "2025-04-05T18:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 10 }),
    makeGame({ game_id: "g3b", series_id: "s3", map: "lotus", started_at: "2025-04-05T19:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 11 }),
    // s_future (Apr 10): T1 vs T2 on haven -> now T1 leads H2H 2-0 from s3, and T1 wins -> H2H k=1 hit!
    makeGame({ game_id: "g4", series_id: "s_future", map: "haven", started_at: "2025-04-10T18:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 5 }),
  ];

  const seriesEndMs = {
    s_same_day: Date.UTC(2025, 3, 5, 18, 30, 0), // ends AFTER s3 cutoff (18:00Z)
    s3: Date.UTC(2025, 3, 5, 20, 0, 0),
  };

  const res = computeBacktestSignals({ games, series, vetoBySeries: {}, seriesEndMs });
  // Neither s_same_day nor s_future leaked into s3, so T1 vs T2 on lotus in s3 are exact ties -> n = 0 for 1a/1b k=1.
  assert.equal(res.measure1a[1].n, 0);
  assert.equal(res.measure1b[1].n, 0);
  // Only s_future (g4) has prior H2H between T1 and T2 (2-0 from s3, never g3a->g3b): 1/1 hit!
  assert.equal(res.measure3[1].hits, 1);
  assert.equal(res.measure3[1].n, 1);
  assert.equal(res.measure3[3].n, 0);
});

test("ban habit: first-in-time tie-break, favourite left as last map is a miss (not exclusion), opponent early ban excludes 4a and hits 4b, and stages stay apart", () => {
  const series = [
    // Stage 1: T1 builds 2 earlier 7-action vetoes
    makeSeries("s1", "VCT Americas - Stage 1 2025", "2025-04-01T18:00:00Z"),
    makeSeries("s2", "VCT Americas - Stage 1 2025", "2025-04-03T18:00:00Z"),
    // Stage 1 s3: T1's favourite ("abyss", tied 1-1 with "split" & "bind", but banned FIRST in time in s1!)
    // is left over as the DECIDER (last map) -> MUST be a MISS in 4a and 4b, NOT an exclusion!
    makeSeries("s3", "VCT Americas - Stage 1 2025", "2025-04-06T18:00:00Z"),
    // Stage 1 s4: Opponent T2 bans "abyss" BEFORE T1's first ban -> 4a excluded (unavailable at T1's first ban), 4b HIT!
    makeSeries("s4", "VCT Americas - Stage 1 2025", "2025-04-09T18:00:00Z"),
    // Stage 2 s5: First match of Stage 2 -> MUST NOT inherit Stage 1 ban/pick history (0 earlier Stage 2 vetoes)!
    makeSeries("s5", "VCT Americas - Stage 2 2025", "2025-06-01T18:00:00Z"),
  ];

  const games = [
    makeGame({ game_id: "g1", series_id: "s1", map: "lotus", started_at: "2025-04-01T18:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 8 }),
    makeGame({ game_id: "g2", series_id: "s2", map: "lotus", started_at: "2025-04-03T18:05:00Z", team1_id: "T1", team2_id: "T3", team1_score: 13, team2_score: 9 }),
    makeGame({ game_id: "g3", series_id: "s3", map: "lotus", started_at: "2025-04-06T18:05:00Z", team1_id: "T1", team2_id: "T4", team1_score: 13, team2_score: 10 }),
    makeGame({ game_id: "g4", series_id: "s4", map: "lotus", started_at: "2025-04-09T18:05:00Z", team1_id: "T2", team2_id: "T1", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "g5", series_id: "s5", map: "lotus", started_at: "2025-06-01T18:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 6 }),
  ];

  const vetoBySeries = {
    // s1: T1 bans abyss (1st in time), split (2nd); picks lotus
    s1: makeBo3Veto("T1", "T2", ["abyss", "pearl", "lotus", "haven", "split", "ascent", "bind"]),
    // s2: T1 bans bind, icebox (all 4 maps tied at count 1, so "abyss" is favourite because banned first in s1; top2 = [abyss, split]); picks lotus
    s2: makeBo3Veto("T1", "T3", ["bind", "pearl", "lotus", "haven", "icebox", "ascent", "split"]),
    // s3: T1 acts first, does NOT ban abyss -> bans split (2nd most banned -> 4c HIT!), pearl; abyss is left as DECIDER (last map -> 4a MISS, 4b MISS)!
    // T1 picks lotus (available at idx=2, 5 maps available, T1's #1 pick -> Measure 6 HIT, k=1 available picked map -> random 1/5 = 0.2)
    s3: makeBo3Veto("T1", "T4", ["split", "bind", "lotus", "haven", "pearl", "ascent", "abyss"]),
    // s4: T2 acts first and bans abyss -> now T1's favourite is split (count 2 > abyss count 1)! Wait:
    // After s1+s2+s3, T1 bans are: split=2, abyss=1, bind=1, icebox=1, pearl=1 -> favourite is "split"!
    // Let T2 ban "split" at step 0 BEFORE T1 acts -> unavailable at T1's first ban (4a excluded!), banned by either team (4b HIT!).
    // T1 bans "abyss" (#2 most-banned -> 4c HIT!) at step 1.
    s4: makeBo3Veto("T2", "T1", ["split", "abyss", "lotus", "haven", "bind", "pearl", "ascent"]),
    // s5 (Stage 2): T1 has 0 earlier Stage 2 vetoes -> MUST NOT be counted in 4a/4b/4c or Stage 2 4a!
    s5: makeBo3Veto("T1", "T2", ["abyss", "pearl", "lotus", "haven", "split", "ascent", "bind"]),
  };

  const res = computeBacktestSignals({ games, series, vetoBySeries });

  // Measure 4a: only T1 in s3 qualifies (available at first ban, left as decider -> 0/1 MISS); T1 in s4 excluded (T2 banned split first); s5 excluded (new stage).
  assert.equal(res.measure4a.hits, 0);
  assert.equal(res.measure4a.n, 1);

  // Measure 4b: T1 in s3 (abyss left as decider -> MISS) + T1 in s4 (T2 banned split -> HIT) = 1/2!
  assert.equal(res.measure4b.hits, 1);
  assert.equal(res.measure4b.n, 2);

  // Measure 4c: T1 in s3 banned split (in [abyss, split] -> HIT) + T1 in s4 banned abyss (in [split, abyss] -> HIT) = 2/2!
  assert.equal(res.measure4c.hits, 2);
  assert.equal(res.measure4c.n, 2);

  // Stage separation: Stage 1 has n=1 for 4a; Stage 2 has n=0!
  assert.equal(res.byStage["Stage 1"].measure4a.n, 1);
  assert.equal(res.byStage["Stage 2"].measure4a.n, 0);
  assert.equal(res.byStage["Kickoff"].measure4a.n, 0);

  // Measure 6 (pick habit vs random baseline): T1 in s3 picked lotus (idx=2, 5 available, 1 previously picked available -> hit, random 1/5).
  // T1 in s4 picked haven (idx=3, 4 available; T1's only prior Stage 1 pick "lotus" was already picked by T2 at idx=2 -> 0 previously picked available).
  assert.equal(res.measure6.hits, 1);
  assert.equal(res.measure6.n, 1);
  assert.ok(Math.abs(res.measure6.random_baseline - 0.2) < 1e-9);
});

test("measure 2 (overall round WR >= 6 maps) and measure 5a/5b (picks & split by picker round WR >= 2 maps)", () => {
  const series = [
    makeSeries("s1", "VCT Americas - Stage 1 2025", "2025-04-01T18:00:00Z"),
    makeSeries("s2", "VCT Americas - Stage 1 2025", "2025-04-03T18:00:00Z"),
    makeSeries("s3", "VCT Americas - Stage 1 2025", "2025-04-05T18:00:00Z"),
    makeSeries("s4", "VCT Americas - Stage 1 2025", "2025-04-08T18:00:00Z"),
  ];
  const games = [
    // Give T1 and T2 each 6 earlier maps (including 2 on lotus, 2 on haven) before s4.
    // On lotus: T1 won 13-5 & 13-5 (26/36 = 72.2%), T2 won 13-11 & 10-13 (23/47 = 48.9%) -> T1 higher on lotus.
    // On haven: T1 lost 5-13 & 5-13 (10/36 = 27.8%), T2 won 13-5 & 13-5 (26/36 = 72.2%) -> T2 higher on haven.
    // Plus 2 bind maps each so overall >= 6 maps (T1 overall > T2 overall).
    makeGame({ game_id: "g1a", series_id: "s1", map: "lotus", started_at: "2025-04-01T18:05:00Z", team1_id: "T1", team2_id: "T3", team1_score: 13, team2_score: 5 }),
    makeGame({ game_id: "g1b", series_id: "s1", map: "haven", started_at: "2025-04-01T19:05:00Z", team1_id: "T1", team2_id: "T3", team1_score: 5, team2_score: 13 }),
    makeGame({ game_id: "g1c", series_id: "s1", map: "bind", started_at: "2025-04-01T20:05:00Z", team1_id: "T1", team2_id: "T3", team1_score: 13, team2_score: 2 }),
    makeGame({ game_id: "g2a", series_id: "s2", map: "lotus", started_at: "2025-04-03T18:05:00Z", team1_id: "T1", team2_id: "T4", team1_score: 13, team2_score: 5 }),
    makeGame({ game_id: "g2b", series_id: "s2", map: "haven", started_at: "2025-04-03T19:05:00Z", team1_id: "T1", team2_id: "T4", team1_score: 5, team2_score: 13 }),
    makeGame({ game_id: "g2c", series_id: "s2", map: "bind", started_at: "2025-04-03T20:05:00Z", team1_id: "T1", team2_id: "T4", team1_score: 13, team2_score: 2 }),

    makeGame({ game_id: "g3a", series_id: "s1", map: "lotus", started_at: "2025-04-01T18:10:00Z", team1_id: "T2", team2_id: "T5", team1_score: 13, team2_score: 11 }),
    makeGame({ game_id: "g3b", series_id: "s1", map: "haven", started_at: "2025-04-01T19:10:00Z", team1_id: "T2", team2_id: "T5", team1_score: 13, team2_score: 5 }),
    makeGame({ game_id: "g3c", series_id: "s1", map: "bind", started_at: "2025-04-01T20:10:00Z", team1_id: "T2", team2_id: "T5", team1_score: 5, team2_score: 13 }),
    makeGame({ game_id: "g4a", series_id: "s2", map: "lotus", started_at: "2025-04-03T18:10:00Z", team1_id: "T2", team2_id: "T6", team1_score: 10, team2_score: 13 }),
    makeGame({ game_id: "g4b", series_id: "s2", map: "haven", started_at: "2025-04-03T19:10:00Z", team1_id: "T2", team2_id: "T6", team1_score: 13, team2_score: 5 }),
    makeGame({ game_id: "g4c", series_id: "s2", map: "bind", started_at: "2025-04-03T20:10:00Z", team1_id: "T2", team2_id: "T6", team1_score: 5, team2_score: 13 }),

    // s4: T1 picks lotus (higher -> wins), T2 picks haven (higher -> loses) -> wait, let's test picker_higher AND picker_lower!
    // T1 picks haven (T1 is LOWER on haven -> T1 loses -> picker_lower 0/1), T2 picks lotus (T2 is LOWER on lotus -> T2 wins -> picker_lower 1/1)?
    // Let's make T1 pick lotus (T1 HIGHER -> T1 wins: picker_higher 1/1) and T1? No, in Bo3 T1 picks lotus (higher -> wins), T2 picks haven (higher -> loses)?
    // Even better: s4 T1 picks lotus (T1 higher -> T1 wins); s3 has T2 picking lotus (T2 lower -> T2 loses). Let's do s4:
    // T1 picks lotus (T1 higher on lotus -> T1 wins 13-8), T2 picks bind (T2 LOWER on bind: 10/36 vs T1 26/30 -> T2 loses 7-13).
    makeGame({ game_id: "g5a", series_id: "s4", map: "lotus", started_at: "2025-04-08T18:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 8 }),
    makeGame({ game_id: "g5b", series_id: "s4", map: "bind", started_at: "2025-04-08T19:05:00Z", team1_id: "T1", team2_id: "T2", team1_score: 13, team2_score: 7 }),
  ];

  const vetoBySeries = {
    s4: makeBo3Veto("T1", "T2", ["abyss", "pearl", "lotus", "bind", "split", "ascent", "haven"]),
  };

  const res = computeBacktestSignals({ games, series, vetoBySeries });
  // Measure 2: both T1 and T2 have 6 earlier maps before s4; T1 overall RWR > T2; T1 won both g5a and g5b -> 2/2!
  assert.equal(res.measure2.hits, 2);
  assert.equal(res.measure2.n, 2);

  // Measure 5a: 2 picks played in s4 -> T1 won lotus (hit), T2 lost bind (miss) -> 1/2!
  assert.equal(res.measure5a.hits, 1);
  assert.equal(res.measure5a.n, 2);

  // Measure 5b: picker_higher (T1 on lotus -> 1/1), picker_lower (T2 on bind -> 0/1)!
  assert.equal(res.measure5b.picker_higher.hits, 1);
  assert.equal(res.measure5b.picker_higher.n, 1);
  assert.equal(res.measure5b.picker_lower.hits, 0);
  assert.equal(res.measure5b.picker_lower.n, 1);
  assert.equal(res.byStage["Stage 1"].measure5b.picker_higher.hits, 1);
  assert.equal(res.byStage["Stage 1"].measure5b.picker_lower.n, 1);
});
