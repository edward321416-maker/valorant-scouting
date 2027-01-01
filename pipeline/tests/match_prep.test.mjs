import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zstdCompressSync } from "node:zlib";
import {
  DEFAULT_MATCH_PREP_CONFIG,
  buildMatchPrep,
  classifyMapGapExact,
  isFragile13To7,
} from "../match_prep.mjs";

const TEMP_BASE = tmpdir();
const CLI_PATH = resolve(import.meta.dirname, "..", "build_match_prep.mjs");

function makeTempDir(prefix) {
  mkdirSync(TEMP_BASE, { recursive: true });
  return mkdtempSync(join(TEMP_BASE, prefix));
}

function writeCsv(path, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const LF = String.fromCharCode(10);
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))];
  writeFileSync(path, lines.join(LF) + LF, "utf8");
}

function writeZstdJsonl(path, objects) {
  const LF = String.fromCharCode(10);
  const text = objects.map((o) => JSON.stringify(o)).join(LF) + LF;
  writeFileSync(path, zstdCompressSync(Buffer.from(text, "utf8")));
}

function makeSeries(series_id, event, scheduled_start, stage = "Regular Season") {
  return { series_id, event, stage, scheduled_start, teams: "", file: `val/${series_id}.jsonl.zst`, ability_supplement: "" };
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
}) {
  return {
    title: "val",
    series_id,
    game_id,
    game_number: "1",
    map,
    patch: "11.00",
    started_at,
    finished: "True",
    winner_team_id: winner_team_id ?? (team1_score > team2_score ? team1_id : team2_id),
    team1_id,
    team1_name: `Team ${team1_id}`,
    team1_side: "attacker",
    team1_score: String(team1_score),
    team2_id,
    team2_name: `Team ${team2_id}`,
    team2_side: "defender",
    team2_score: String(team2_score),
    session: "1",
    session_valid: "True",
  };
}

function makeRosterRows(series_id, game_id, team_id, playerIds) {
  return playerIds.map((pid) => ({
    title: "val",
    series_id,
    game_id,
    game_number: "1",
    team_id,
    team_name: `Team ${team_id}`,
    side: "attacker",
    player_id: pid,
    player_name: `Name_${pid}`,
    character_id: `char_${pid}`,
    character_name: "omen",
    participation_status: "active",
    session: "1",
  }));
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

test("exact rational classification boundaries (limits included for practice, no rounding) and 13-7 fragility", () => {
  // Exact +5% (+0.05 = 11/20 - 10/20): MUST be practice (limits included), NOT pick.
  assert.equal(classifyMapGapExact({ usMaps: 2, themMaps: 2, usWon: 11, usPlayed: 20, themWon: 10, themPlayed: 20 }), "practice");
  // Exact -5% (-0.05 = 9/20 - 10/20): MUST be practice (limits included), NOT ban.
  assert.equal(classifyMapGapExact({ usMaps: 2, themMaps: 2, usWon: 9, usPlayed: 20, themWon: 10, themPlayed: 20 }), "practice");
  // +5.01% (5501/10000 vs 5000/10000): pick
  assert.equal(classifyMapGapExact({ usMaps: 2, themMaps: 2, usWon: 5501, usPlayed: 10000, themWon: 5000, themPlayed: 10000 }), "pick");
  // -5.01%: ban
  assert.equal(classifyMapGapExact({ usMaps: 2, themMaps: 2, usWon: 4499, usPlayed: 10000, themWon: 5000, themPlayed: 10000 }), "ban");
  // Either team < 2 maps: hold
  assert.equal(classifyMapGapExact({ usMaps: 1, themMaps: 5, usWon: 13, usPlayed: 15, themWon: 10, themPlayed: 100 }), "hold");

  // Fragile: pick with small margin flips under one 13-7 map for the trailing side (them).
  assert.equal(
    isFragile13To7({ mapClass: "pick", usMaps: 2, themMaps: 2, usWon: 25, usPlayed: 40, themWon: 22, themPlayed: 40 }),
    true,
  );
  // Not fragile: huge margin over many maps stays pick after one 13-7 for them.
  assert.equal(
    isFragile13To7({ mapClass: "pick", usMaps: 6, themMaps: 6, usWon: 90, usPlayed: 120, themWon: 40, themPlayed: 120 }),
    false,
  );
  // Practice: fragile if either 13-7 for us OR 13-7 for them flips it out of practice.
  assert.equal(
    isFragile13To7({ mapClass: "practice", usMaps: 2, themMaps: 2, usWon: 20, usPlayed: 40, themWon: 20, themPlayed: 40 }),
    true,
  );
  // Hold: fragile is false (not classified by gap).
  assert.equal(
    isFragile13To7({ mapClass: "hold", usMaps: 1, themMaps: 3, usWon: 13, usPlayed: 20, themWon: 30, themPlayed: 60 }),
    false,
  );
});

test("buildMatchPrep computes classes, tags, fallback_pick, ban/pick/practice orders, core roster continuity, and data-only reasons", () => {
  // Stage 2 pool: [bind, lotus, haven, icebox, corrode, ascent, sunset]
  // Setup:
  // - bind: us 2-0 (26/38=68.4%), them 2-0 (26/48=54.2%) -> pick (+14.3%), thin_evidence, them_often_bans (2/3)
  // - lotus: us 4-0 (52/80=65.0%), them 4-0 (50/80=62.5%) -> practice (+2.5%, best practice gap -> fallback_pick!), them picked 2x
  // - haven: us 4-0 (50/80=62.5%), them 4-0 (51/80=63.75%) -> practice (-1.25%), them picked 0x
  // - icebox: us 2-2 (40/80=50%), them 4-0 (52/80=65%) -> ban (-15%), them picked 1x -> ban_order #1
  // - corrode: us 2-2 (36/80=45%), them 4-0 (52/80=65%) -> ban (-20%), them picked 0x -> ban_order #2
  // - ascent: us 2-2 (42/80=52.5%), them 4-0 (52/80=65%) -> ban (-12.5%), them picked 0x -> ban_order #3 -> overflows into practice_order!
  // - sunset: us 0 maps, them 2 maps -> hold; them picked 1x? No, let them ban sunset 3/3 (them_often_bans!) and pick 0x.
  const series = [
    makeSeries("s1u", "VCT Americas - Stage 2 2025", "2025-07-01T18:00:00Z"),
    makeSeries("s2u", "VCT Americas - Stage 2 2025", "2025-07-05T18:00:00Z"),
    makeSeries("s3u", "VCT Americas - Stage 2 2025", "2025-07-10T18:00:00Z"),
    makeSeries("s4u", "VCT Americas - Stage 2 2025", "2025-07-15T18:00:00Z"),
    makeSeries("s1t", "VCT Americas - Stage 2 2025", "2025-07-02T18:00:00Z"),
    makeSeries("s2t", "VCT Americas - Stage 2 2025", "2025-07-06T18:00:00Z"),
    makeSeries("s3t", "VCT Americas - Stage 2 2025", "2025-07-11T18:00:00Z"),
    makeSeries("s4t", "VCT Americas - Stage 2 2025", "2025-07-12T18:00:00Z"),
  ];

  const games = [
    // bind (2 maps each)
    makeGame({ game_id: "g_b1", series_id: "s1u", map: "bind", started_at: "2025-07-01T18:05:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 6 }),
    makeGame({ game_id: "g_b2", series_id: "s4u", map: "bind", started_at: "2025-07-15T18:05:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 6 }),
    makeGame({ game_id: "g_b3", series_id: "s4t", map: "bind", started_at: "2025-07-12T19:05:00Z", team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 11 }),
    makeGame({ game_id: "g_b4", series_id: "s4t", map: "bind", started_at: "2025-07-12T20:05:00Z", team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 11 }),
    // lotus (4 maps each, including 1 H2H!)
    makeGame({ game_id: "g_l1", series_id: "s1u", map: "lotus", started_at: "2025-07-01T18:10:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "g_l2", series_id: "s2u", map: "lotus", started_at: "2025-07-05T18:10:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "g_l3", series_id: "s3u", map: "lotus", started_at: "2025-07-10T18:10:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "g_l4", series_id: "s4u", map: "lotus", started_at: "2025-07-15T18:10:00Z", team1_id: "79", team2_id: "97", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "g_l5", series_id: "s1t", map: "lotus", started_at: "2025-07-02T19:10:00Z", team1_id: "97", team2_id: "200", team1_score: 14, team2_score: 6 }),
    makeGame({ game_id: "g_l6", series_id: "s2t", map: "lotus", started_at: "2025-07-06T19:10:00Z", team1_id: "97", team2_id: "200", team1_score: 14, team2_score: 6 }),
    makeGame({ game_id: "g_l7", series_id: "s3t", map: "lotus", started_at: "2025-07-11T19:10:00Z", team1_id: "97", team2_id: "200", team1_score: 15, team2_score: 5 }),
    // haven (4 maps each)
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_hu${i}`, series_id: `s${i}u`, map: "haven", started_at: `2025-07-0${i}T18:20:00Z`, team1_id: "79", team2_id: "200", team1_score: 12, team2_score: 8 })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_ht${i}`, series_id: "s4t", map: "haven", started_at: `2025-07-12T1${i}:20:00Z`, team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 })),
    // icebox, corrode, ascent (ban maps)
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_iu${i}`, series_id: `s${i}u`, map: "icebox", started_at: `2025-07-0${i}T18:25:00Z`, team1_id: "79", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "79" })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_it${i}`, series_id: i <= 3 ? `s${i}t` : "s4t", map: "icebox", started_at: `2025-07-0${i}T19:25:00Z`, team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_cu${i}`, series_id: `s${i}u`, map: "corrode", started_at: `2025-07-0${i}T18:30:00Z`, team1_id: "79", team2_id: "200", team1_score: 9, team2_score: 11 })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_ct${i}`, series_id: i <= 3 ? `s${i}t` : "s4t", map: "corrode", started_at: `2025-07-0${i}T19:30:00Z`, team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_au${i}`, series_id: `s${i}u`, map: "ascent", started_at: `2025-07-0${i}T18:35:00Z`, team1_id: "79", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "200" })),
    ...[1, 2, 3, 4].map((i) => makeGame({ game_id: `g_at${i}`, series_id: "s4t", map: "ascent", started_at: `2025-07-12T1${i}:35:00Z`, team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 })),
    // sunset (hold: us 0, them 2)
    makeGame({ game_id: "g_s1", series_id: "s4t", map: "sunset", started_at: "2025-07-12T19:40:00Z", team1_id: "97", team2_id: "200", team1_score: 8, team2_score: 13 }),
    makeGame({ game_id: "g_s2", series_id: "s4t", map: "sunset", started_at: "2025-07-12T20:40:00Z", team1_id: "97", team2_id: "200", team1_score: 8, team2_score: 13 }),
  ];

  // Roster continuity check on bind for team 79:
  // Latest game for 79 is g_l4 (2025-07-15T18:10Z) with roster [p1,p2,p3,p4,p5].
  // On bind: g_b1 has only 3/5 shared [p1,p2,p3,old1,old2] (NOT core), g_b2 has 4/5 shared [p1,p2,p3,p4,sub1] (core!).
  const rosters = [
    ...makeRosterRows("s4u", "g_l4", "79", ["p1", "p2", "p3", "p4", "p5"]),
    ...makeRosterRows("s1u", "g_b1", "79", ["p1", "p2", "p3", "old1", "old2"]),
    ...makeRosterRows("s4u", "g_b2", "79", ["p1", "p2", "p3", "p4", "sub1"]),
  ];

  // 3 complete Stage 2 vetoes for opponent 97 (only picked/decider maps played in s1t/s2t/s3t):
  // s1t: 97 bans sunset, bind; picks lotus (corrode, icebox played/decider)
  // s2t: 97 bans sunset, bind; picks lotus
  // s3t: 97 bans sunset, haven; picks icebox
  const vetoBySeries = {
    s1t: makeBo3Veto("97", "200", ["sunset", "ascent", "lotus", "corrode", "bind", "haven", "icebox"]),
    s2t: makeBo3Veto("97", "200", ["sunset", "ascent", "lotus", "corrode", "bind", "haven", "icebox"]),
    s3t: makeBo3Veto("97", "200", ["sunset", "ascent", "icebox", "corrode", "haven", "bind", "lotus"]),
  };

  const asOf = {
    schema: 1,
    target_series_id: "s_target",
    cutoff_utc: "2025-07-20T18:00:00.000Z",
    cutoff_source: "scheduled_start",
    scope: { leagues: ["VCT Americas"], season: 2025 },
    included_series: 8,
    included_games: games.length,
    fingerprint: "abc",
  };

  const prep = buildMatchPrep({
    asOf,
    usTeamId: "79",
    themTeamId: "97",
    targetStage: "Stage 2",
    games,
    series,
    rosters,
    teams: [
      { title: "val", team_id: "79", name: "Cloud9" },
      { title: "val", team_id: "97", name: "NRG" },
    ],
    vetoBySeries,
  });

  assert.deepEqual(prep.config, DEFAULT_MATCH_PREP_CONFIG);
  assert.equal(prep.pool.status, "known");
  assert.equal(prep.pool.maps.length, 7);
  assert.equal(prep.pool.source_series_id, "s3t");

  const byMap = Object.fromEntries(prep.maps.map((m) => [m.map, m]));
  assert.equal(byMap.bind.class, "pick");
  assert.ok(byMap.bind.tags.includes("them_often_bans"));
  assert.ok(byMap.bind.tags.includes("thin_evidence"));
  // Roster continuity: only 1 of 2 bind maps had >= 4/5 from latest match g_l4!
  assert.equal(byMap.bind.us.core_roster_maps, 1);

  // H2H on lotus: 1 game (g_l4), C9 won 13-7
  assert.equal(byMap.lotus.head_to_head.maps, 1);
  assert.equal(byMap.lotus.head_to_head.us_wins, 1);

  // Orders:
  // pick_order = [bind], and because ALL pick maps are tagged them_often_bans -> fallback_pick = lotus (best practice gap)!
  assert.deepEqual(prep.orders.pick_order.map((x) => x.map), ["bind"]);
  assert.equal(prep.orders.fallback_pick.map, "lotus");

  // ban_order: icebox (them picked 1x) -> corrode (-20% gap) -> ascent (-15% gap)
  assert.deepEqual(prep.orders.ban_order.map((x) => x.map), ["icebox", "corrode", "ascent"]);

  // practice_order: lotus (practice, not often banned, picked 2x) -> ascent (ban beyond first 2) -> haven (practice, tagged them_often_bans 1/3 -> LAST!)
  assert.deepEqual(prep.orders.practice_order.map((x) => x.map), ["lotus", "ascent", "haven"]);
  assert.ok(prep.orders.practice_order[2].reasons.some((r) => r.code === "them_often_bans"));

  // Every reason is structured data (code + numbers/codes), never a prose sentence.
  for (const m of prep.maps) {
    assert.ok(Array.isArray(m.reasons) && m.reasons.length > 0);
    for (const r of m.reasons) {
      assert.equal(typeof r.code, "string");
      assert.equal("text" in r, false);
    }
  }
});

test("handles first match of stage (no announcement or complete veto -> unknown pool, <3 vetoes -> unknown habit) and empty map record without crash", () => {
  const asOf = {
    schema: 1,
    target_series_id: "s_stage_opener",
    cutoff_utc: "2025-06-26T18:00:00.000Z",
    cutoff_source: "scheduled_start",
    scope: { leagues: ["VCT Americas"], season: 2025 },
    included_series: 0,
    included_games: 0,
    fingerprint: "empty",
  };

  const prep = buildMatchPrep({
    asOf,
    usTeamId: "79",
    themTeamId: "97",
    targetStage: "Stage 2",
    games: [],
    series: [],
    rosters: [],
    teams: [],
    vetoBySeries: {},
  });

  assert.equal(prep.pool.status, "unknown");
  assert.deepEqual(prep.pool.maps, []);
  assert.deepEqual(prep.maps, []);
  assert.deepEqual(prep.orders.pick_order, []);
  assert.equal(prep.orders.pick_order_reason.code, "pool_unknown");
  assert.equal(prep.orders.fallback_pick, null);
  assert.equal(prep.orders.fallback_pick_reason.code, "pool_unknown");
  assert.deepEqual(prep.orders.ban_order, []);
  assert.deepEqual(prep.orders.practice_order, []);
  assert.deepEqual(prep.orders.likely_banned, []);
  assert.deepEqual(prep.orders.our_usual_bans, []);
  assert.deepEqual(prep.orders.reason, { code: "pool_unknown" });
});

test("revisions: us_often_bans moves out of pick/fallback/practice into our_usual_bans, picks_are_our_usual_bans reason, likely_banned, and pool_unknown", () => {
  // Stage 2 scenario with 3 complete vetoes for us (79) and 3 for them (97):
  // - bind: pick (+26.5% gap), tagged us_often_bans (2/3) -> stays class "pick", EXCLUDED from pick_order, enters our_usual_bans!
  // - haven: pick (+10% gap), untagged -> sole entry in pick_order!
  // - lotus: practice (+2.5% gap), tagged us_often_bans (1/3) -> EXCLUDED from practice_order & fallback_pick, enters our_usual_bans!
  // - pearl: practice (+0% gap), tagged them_often_bans (1/3) -> skipped by fallback_pick, stays last in practice_order
  // - sunset: hold (them picked 1x), tagged by BOTH teams (us 3/3, them 2/3) -> leaves practice_order into likely_banned AND our_usual_bans!
  // - ascent: ban, tagged by BOTH teams (us 1/3? no, us banned sunset 3/3, bind 2/3, lotus 1/3 -> let's also have ban map in ban_order + our_usual_bans + likely_banned!)
  const series = [
    makeSeries("u1", "VCT Americas - Stage 2 2025", "2025-07-01T18:00:00Z"),
    makeSeries("u2", "VCT Americas - Stage 2 2025", "2025-07-03T18:00:00Z"),
    makeSeries("u3", "VCT Americas - Stage 2 2025", "2025-07-05T18:00:00Z"),
    makeSeries("t1", "VCT Americas - Stage 2 2025", "2025-07-02T18:00:00Z"),
    makeSeries("t2", "VCT Americas - Stage 2 2025", "2025-07-04T18:00:00Z"),
    makeSeries("t3", "VCT Americas - Stage 2 2025", "2025-07-06T18:00:00Z"),
    makeSeries("extra", "VCT Americas - Stage 2 2025", "2025-07-07T18:00:00Z"),
  ];
  const games = [
    // bind: us 2-0 (26/34=76.5%), them 2-0 (20/40=50%) -> pick (+26.5%), us_often_bans (2/3)
    makeGame({ game_id: "gb1", series_id: "extra", map: "bind", started_at: "2025-07-07T18:00:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 4 }),
    makeGame({ game_id: "gb2", series_id: "extra", map: "bind", started_at: "2025-07-07T18:10:00Z", team1_id: "79", team2_id: "200", team1_score: 13, team2_score: 4 }),
    makeGame({ game_id: "gb3", series_id: "extra", map: "bind", started_at: "2025-07-07T18:20:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    makeGame({ game_id: "gb4", series_id: "extra", map: "bind", started_at: "2025-07-07T18:30:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    // haven: us 2-0 (24/40=60%), them 2-0 (20/40=50%) -> pick (+10%), untagged
    makeGame({ game_id: "gh1", series_id: "u1", map: "haven", started_at: "2025-07-01T18:05:00Z", team1_id: "79", team2_id: "200", team1_score: 12, team2_score: 8 }),
    makeGame({ game_id: "gh2", series_id: "u2", map: "haven", started_at: "2025-07-03T18:05:00Z", team1_id: "79", team2_id: "200", team1_score: 12, team2_score: 8 }),
    makeGame({ game_id: "gh3", series_id: "t1", map: "haven", started_at: "2025-07-02T18:05:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    makeGame({ game_id: "gh4", series_id: "t2", map: "haven", started_at: "2025-07-04T18:05:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    // lotus: practice (+2.5%), us_often_bans (1/3)
    makeGame({ game_id: "gl1", series_id: "u1", map: "lotus", started_at: "2025-07-01T19:05:00Z", team1_id: "79", team2_id: "200", team1_score: 11, team2_score: 9 }),
    makeGame({ game_id: "gl2", series_id: "u2", map: "lotus", started_at: "2025-07-03T19:05:00Z", team1_id: "79", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "79" }),
    makeGame({ game_id: "gl3", series_id: "t1", map: "lotus", started_at: "2025-07-02T19:05:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    makeGame({ game_id: "gl4", series_id: "t2", map: "lotus", started_at: "2025-07-04T19:05:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    // pearl: practice (+0%), them_often_bans (1/3)
    makeGame({ game_id: "gp1", series_id: "u3", map: "pearl", started_at: "2025-07-05T18:05:00Z", team1_id: "79", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "79" }),
    makeGame({ game_id: "gp2", series_id: "extra", map: "pearl", started_at: "2025-07-07T18:40:00Z", team1_id: "79", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "79" }),
    makeGame({ game_id: "gp3", series_id: "extra", map: "pearl", started_at: "2025-07-07T18:45:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    makeGame({ game_id: "gp4", series_id: "extra", map: "pearl", started_at: "2025-07-07T18:50:00Z", team1_id: "97", team2_id: "200", team1_score: 10, team2_score: 10, winner_team_id: "97" }),
    // sunset: ban (us 14/40=35% vs them 26/40=65% -> -30%!), tagged by BOTH teams (us 3/3, them 2/3) -> in ban_order, our_usual_bans, AND likely_banned simultaneously!
    makeGame({ game_id: "gs0", series_id: "extra", map: "sunset", started_at: "2025-07-07T19:05:00Z", team1_id: "79", team2_id: "200", team1_score: 7, team2_score: 13 }),
    makeGame({ game_id: "gs0b", series_id: "extra", map: "sunset", started_at: "2025-07-07T19:15:00Z", team1_id: "79", team2_id: "200", team1_score: 7, team2_score: 13 }),
    makeGame({ game_id: "gs1", series_id: "t3", map: "sunset", started_at: "2025-07-06T19:05:00Z", team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 }),
    makeGame({ game_id: "gs2", series_id: "extra", map: "sunset", started_at: "2025-07-07T19:00:00Z", team1_id: "97", team2_id: "200", team1_score: 13, team2_score: 7 }),
  ];

  // u1..u3 (us=79 vs 200): us bans sunset 3/3, bind 2/3, lotus 1/3
  // t1..t3 (them=97 vs 200): them bans sunset 2/3, pearl 1/3, ascent 2/3, corrode 1/3; picks sunset in t3
  const vetoBySeries = {
    u1: makeBo3Veto("79", "200", ["sunset", "ascent", "haven", "lotus", "bind", "corrode", "pearl"]),
    u2: makeBo3Veto("79", "200", ["sunset", "ascent", "haven", "lotus", "bind", "corrode", "pearl"]),
    u3: makeBo3Veto("79", "200", ["sunset", "ascent", "pearl", "haven", "lotus", "corrode", "bind"]),
    t1: makeBo3Veto("97", "200", ["sunset", "bind", "haven", "lotus", "ascent", "corrode", "pearl"]),
    t2: makeBo3Veto("97", "200", ["sunset", "bind", "haven", "lotus", "ascent", "corrode", "pearl"]),
    t3: makeBo3Veto("97", "200", ["pearl", "bind", "sunset", "lotus", "corrode", "ascent", "haven"]),
  };

  const asOf = {
    schema: 1,
    target_series_id: "s_rev",
    cutoff_utc: "2025-07-10T18:00:00.000Z",
    cutoff_source: "scheduled_start",
    scope: { leagues: ["VCT Americas"], season: 2025 },
    included_series: 7,
    included_games: games.length,
    fingerprint: "rev",
  };

  const prep = buildMatchPrep({
    asOf,
    usTeamId: "79",
    themTeamId: "97",
    targetStage: "Stage 2",
    games,
    series,
    rosters: [],
    teams: [],
    vetoBySeries,
  });

  const byMap = Object.fromEntries(prep.maps.map((m) => [m.map, m]));
  // bind keeps class "pick", tagged us_often_bans (2/3), NEVER appears in pick_order, goes to our_usual_bans!
  assert.equal(byMap.bind.class, "pick");
  assert.ok(byMap.bind.tags.includes("us_often_bans"));
  assert.deepEqual(prep.orders.pick_order.map((x) => x.map), ["haven"]);
  assert.equal(prep.orders.pick_order_reason, null);

  // lotus (practice, us_often_bans 1/3) NEVER appears in practice_order! Only pearl stays in practice_order.
  assert.deepEqual(prep.orders.practice_order.map((x) => x.map), ["pearl"]);

  // our_usual_bans lists sunset (3/3), bind (2/3, class="pick", positive gap!), lotus (1/3) with class, gap, and both counts!
  assert.deepEqual(prep.orders.our_usual_bans.map((x) => x.map), ["sunset", "bind", "lotus"]);
  const bindUsual = prep.orders.our_usual_bans.find((x) => x.map === "bind");
  assert.equal(bindUsual.class, "pick");
  assert.ok(bindUsual.gap > 0.05);
  assert.equal(bindUsual.us_banned, 2);
  assert.equal(bindUsual.us_vetoes_seen, 3);
  assert.equal(bindUsual.them_banned, 0);
  assert.equal(bindUsual.them_vetoes_seen, 3);

  // sunset is simultaneously in ban_order, our_usual_bans, AND likely_banned!
  assert.ok(prep.orders.ban_order.some((x) => x.map === "sunset"));
  assert.ok(prep.orders.our_usual_bans.some((x) => x.map === "sunset"));
  assert.ok(prep.orders.likely_banned.some((x) => x.map === "sunset"));

  // Per-map tag counts present in reasons.
  const sunsetUsReason = byMap.sunset.reasons.find((r) => r.code === "us_often_bans");
  const sunsetThemReason = byMap.sunset.reasons.find((r) => r.code === "them_often_bans");
  assert.equal(sunsetUsReason.banned, 3);
  assert.equal(sunsetUsReason.vetoes_seen, 3);
  assert.equal(sunsetThemReason.banned, 2);
  assert.equal(sunsetThemReason.vetoes_seen, 3);

  // When haven is removed, bind (class "pick", us_often_bans) is the ONLY pick-class map ->
  // pick_order is [] with pick_order_reason.code === "picks_are_our_usual_bans", and fallback_pick is null ("no_untagged_practice_maps").
  const noHavenGames = games.filter((g) => g.map !== "haven");
  const prepAllUsualPicks = buildMatchPrep({
    asOf,
    usTeamId: "79",
    themTeamId: "97",
    targetStage: "Stage 2",
    games: noHavenGames,
    series,
    rosters: [],
    teams: [],
    vetoBySeries,
  });
  assert.deepEqual(prepAllUsualPicks.orders.pick_order, []);
  assert.equal(prepAllUsualPicks.orders.pick_order_reason.code, "picks_are_our_usual_bans");
  assert.equal(prepAllUsualPicks.orders.fallback_pick, null);
  assert.equal(prepAllUsualPicks.orders.fallback_pick_reason.code, "no_untagged_practice_maps");

  // Unknown pool leaves all orders (including our_usual_bans) empty with pool_unknown while preserving per-map records.
  const prepUnknownPool = buildMatchPrep({
    asOf,
    usTeamId: "79",
    themTeamId: "97",
    targetStage: "Stage 3",
    games,
    series,
    rosters: [],
    teams: [],
    vetoBySeries,
  });
  assert.equal(prepUnknownPool.pool.status, "unknown");
  assert.ok(prepUnknownPool.maps.length > 0);
  assert.deepEqual(prepUnknownPool.orders.pick_order, []);
  assert.equal(prepUnknownPool.orders.pick_order_reason.code, "pool_unknown");
  assert.deepEqual(prepUnknownPool.orders.ban_order, []);
  assert.deepEqual(prepUnknownPool.orders.practice_order, []);
  assert.deepEqual(prepUnknownPool.orders.likely_banned, []);
  assert.deepEqual(prepUnknownPool.orders.our_usual_bans, []);
  assert.equal(prepUnknownPool.orders.fallback_pick, null);
  assert.equal(prepUnknownPool.orders.fallback_pick_reason.code, "pool_unknown");
  assert.deepEqual(prepUnknownPool.orders.reason, { code: "pool_unknown" });
});

test("CLI refuses to run without asof.json and proves changing match outcome cannot change match_prep.json", () => {
  const work = makeTempDir("match-prep-cli-");
  try {
    const viewNoAsof = join(work, "view-no-asof");
    mkdirSync(join(viewNoAsof, "meta"), { recursive: true });
    mkdirSync(join(viewNoAsof, "val"), { recursive: true });
    writeCsv(join(viewNoAsof, "val", "series.csv"), ["series_id", "event", "stage", "scheduled_start", "teams", "file", "ability_supplement"], []);
    writeCsv(join(viewNoAsof, "meta", "games.csv"), ["title", "series_id", "game_id", "map", "started_at", "finished", "winner_team_id", "team1_id", "team1_score", "team2_id", "team2_score", "session_valid"], []);
    writeCsv(join(viewNoAsof, "meta", "rosters.csv"), ["title", "series_id", "game_id", "team_id", "player_id"], []);
    writeCsv(join(viewNoAsof, "meta", "teams.csv"), ["title", "team_id", "name"], []);

    // Must refuse to run without asof.json!
    assert.throws(() => {
      execFileSync(process.execPath, [CLI_PATH, "--us", "79", "--them", "97", "--stage", "Stage 2", "--out", join(work, "out-fail")], {
        env: { ...process.env, STL_DATA_DIR: viewNoAsof },
        stdio: "pipe",
      });
    });

    // Valid as-of view + two different full-data folders with opposite outcomes for target series s_tgt.
    const view = join(work, "view");
    mkdirSync(join(view, "meta"), { recursive: true });
    mkdirSync(join(view, "val"), { recursive: true });
    writeFileSync(
      join(view, "asof.json"),
      JSON.stringify({
        schema: 1,
        target_series_id: "s_tgt",
        cutoff_utc: "2025-07-20T18:00:00.000Z",
        cutoff_source: "scheduled_start",
        scope: { leagues: ["VCT Americas"], season: 2025 },
        included_series: 1,
        included_games: 2,
        fingerprint: "fp1",
      }),
      "utf8",
    );
    writeCsv(
      join(view, "val", "series.csv"),
      ["series_id", "event", "stage", "scheduled_start", "teams", "file", "ability_supplement"],
      [makeSeries("s_prev", "VCT Americas - Stage 2 2025", "2025-07-10T18:00:00Z")],
    );
    writeCsv(
      join(view, "meta", "games.csv"),
      ["title", "series_id", "game_id", "game_number", "map", "patch", "started_at", "finished", "winner_team_id", "team1_id", "team1_name", "team1_side", "team1_score", "team2_id", "team2_name", "team2_side", "team2_score", "session", "session_valid"],
      [
        makeGame({ game_id: "gp1", series_id: "s_prev", map: "lotus", started_at: "2025-07-10T18:05:00Z", team1_id: "79", team2_id: "97", team1_score: 13, team2_score: 8 }),
        makeGame({ game_id: "gp2", series_id: "s_prev", map: "lotus", started_at: "2025-07-10T19:05:00Z", team1_id: "79", team2_id: "97", team1_score: 13, team2_score: 9 }),
      ],
    );
    writeCsv(
      join(view, "meta", "rosters.csv"),
      ["title", "series_id", "game_id", "game_number", "team_id", "team_name", "side", "player_id", "player_name", "character_id", "character_name", "participation_status", "session"],
      [
        ...makeRosterRows("s_prev", "gp1", "79", ["u1", "u2", "u3", "u4", "u5"]),
        ...makeRosterRows("s_prev", "gp2", "79", ["u1", "u2", "u3", "u4", "u5"]),
      ],
    );
    writeCsv(
      join(view, "meta", "teams.csv"),
      ["title", "team_id", "name"],
      [
        { title: "val", team_id: "79", name: "Cloud9" },
        { title: "val", team_id: "97", name: "NRG" },
      ],
    );
    writeZstdJsonl(join(view, "val", "s_prev.jsonl.zst"), [
      {
        occurredAt: "2025-07-10T18:00:00Z",
        events: [
          { type: "tournament-started-series", target: { state: { format: { nameShortened: "Bo3" } } } },
          { type: "team-banned-map", actor: { id: "79" }, target: { state: { name: "sunset" } } },
          { type: "team-banned-map", actor: { id: "97" }, target: { state: { name: "bind" } } },
          { type: "team-picked-map", actor: { id: "79" }, target: { state: { name: "lotus" } } },
          { type: "team-picked-map", actor: { id: "97" }, target: { state: { name: "haven" } } },
          { type: "team-banned-map", actor: { id: "79" }, target: { state: { name: "icebox" } } },
          { type: "team-banned-map", actor: { id: "97" }, target: { state: { name: "corrode" } } },
          { type: "series-picked-map", actor: { id: "s_prev" }, target: { state: { name: "ascent" } } },
          { type: "series-started-game", actor: { id: "s_prev" } },
        ],
      },
    ]);

    const makeFullDir = (name, winnerId, score1, score2, pickedMap) => {
      const fd = join(work, name);
      mkdirSync(join(fd, "meta"), { recursive: true });
      mkdirSync(join(fd, "val"), { recursive: true });
      writeCsv(
        join(fd, "val", "series.csv"),
        ["series_id", "event", "stage", "scheduled_start", "teams", "file", "ability_supplement"],
        [makeSeries("s_tgt", "VCT Americas - Stage 2 2025", "2025-07-20T18:00:00Z")],
      );
      writeCsv(
        join(fd, "meta", "games.csv"),
        ["title", "series_id", "game_id", "game_number", "map", "patch", "started_at", "finished", "winner_team_id", "team1_id", "team1_name", "team1_side", "team1_score", "team2_id", "team2_name", "team2_side", "team2_score", "session", "session_valid"],
        [makeGame({ game_id: "gt1", series_id: "s_tgt", map: pickedMap, started_at: "2025-07-20T18:05:00Z", team1_id: "79", team2_id: "97", team1_score: score1, team2_score: score2, winner_team_id: winnerId })],
      );
      writeZstdJsonl(join(fd, "val", "s_tgt.jsonl.zst"), [
        {
          occurredAt: "2025-07-20T18:00:00Z",
          events: [
            { type: "tournament-started-series", target: { state: { format: { nameShortened: "Bo3" } } } },
            { type: "team-picked-map", actor: { id: "79" }, target: { state: { name: pickedMap } } },
            { type: "series-started-game", actor: { id: "s_tgt" } },
          ],
        },
      ]);
      return fd;
    };

    const fullA = makeFullDir("fullA", "79", 13, 2, "lotus");
    const fullB = makeFullDir("fullB", "97", 4, 13, "haven");
    const outA = join(work, "outA");
    const outB = join(work, "outB");

    execFileSync(process.execPath, [CLI_PATH, "--us", "79", "--out", outA, "--full-data", fullA], {
      env: { ...process.env, STL_DATA_DIR: view },
    });
    execFileSync(process.execPath, [CLI_PATH, "--us", "79", "--out", outB, "--full-data", fullB], {
      env: { ...process.env, STL_DATA_DIR: view },
    });

    // Changing the real outcome MUST NOT change match_prep.json by a single byte!
    assert.equal(readFileSync(join(outA, "match_prep.json"), "utf8"), readFileSync(join(outB, "match_prep.json"), "utf8"));
    // Separate match_outcome.json DOES capture the different outcomes.
    const outcomeA = JSON.parse(readFileSync(join(outA, "match_outcome.json"), "utf8"));
    const outcomeB = JSON.parse(readFileSync(join(outB, "match_outcome.json"), "utf8"));
    assert.equal(outcomeA.maps[0].winner_team_id, "79");
    assert.equal(outcomeB.maps[0].winner_team_id, "97");
    assert.equal(existsSync(join(outA, "match_prep.json")), true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
