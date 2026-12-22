import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zstdCompressSync } from "node:zlib";
import {
  buildAsOfView,
  computeCutoff,
  extractSeriesEndFromEnvelopes,
  parseUtcTimestampMs,
  withTargetTeams,
} from "../match_cutoff.mjs";
import { buildC9VctMatchupSummary, readCsv } from "../c9_vct_matchup_summary.mjs";

const TEMP_BASE = tmpdir();
const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const CLI_PATH = resolve(import.meta.dirname, "..", "match_cutoff.mjs");
const SUMMARY_CLI_PATH = resolve(import.meta.dirname, "..", "c9_vct_matchup_summary.mjs");

function makeTempDir(prefix) {
  mkdirSync(TEMP_BASE, { recursive: true });
  return mkdtempSync(join(TEMP_BASE, prefix));
}

function writeCsv(path, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))];
  writeFileSync(path, lines.join("\n") + "\n", "utf8");
}

function writeZstdJsonl(path, objects) {
  const text = objects.map((o) => JSON.stringify(o)).join("\n") + "\n";
  writeFileSync(path, zstdCompressSync(Buffer.from(text, "utf8")));
}

function createSyntheticGridDir(root) {
  mkdirSync(join(root, "meta"), { recursive: true });
  mkdirSync(join(root, "val"), { recursive: true });
  mkdirSync(join(root, "val-ability-supplements"), { recursive: true });

  // Target series s_target: scheduled 2025-05-10T20:00:00 (zoneless -> UTC!), first valid game started 2025-05-10T19:30:00Z
  // -> cutoff must be 2025-05-10T19:30:00.000Z (first_game_started_at).
  // s_old (>24h before cutoff): ended long ago -> INCLUDED
  // s_recent_done (<24h before cutoff): feed team-won-series at 2025-05-10T18:00:00Z -> INCLUDED
  // s_recent_not_ended (<24h before cutoff): feed team-won-series cancelled then won at 2025-05-10T19:45:00Z (>= cutoff) -> EXCLUDED (not_ended)
  // s_recent_unknown (<24h before cutoff): feed has no end event -> EXCLUDED (unknown_end)
  // s_after: starts after cutoff -> EXCLUDED (after_cutoff)
  // s_invalid: only invalid/unfinished games -> EXCLUDED (invalid)
  // s_gc: Game Changers NA 2025 -> EXCLUDED (out_of_scope for VCT Americas only, INCLUDED when --league repeats)
  const seriesRows = [
    {
      series_id: "s_old",
      event: "VCT Americas - Stage 1 2025",
      stage: "Regular Season",
      scheduled_start: "2025-05-01T18:00:00Z",
      teams: "Cloud9 vs Opp A",
      file: "val/events_s_old_grid.jsonl.zst",
      ability_supplement: "val-ability-supplements/s_old.jsonl.zst",
    },
    {
      series_id: "s_recent_done",
      event: "VCT Americas - Stage 1 2025",
      stage: "Playoffs",
      scheduled_start: "2025-05-10T15:00:00",
      teams: "Opp A vs Opp B",
      file: "val/events_s_recent_done_grid.jsonl.zst",
      ability_supplement: "val-ability-supplements/s_recent_done.jsonl.zst",
    },
    {
      series_id: "s_recent_not_ended",
      event: "VCT Americas - Stage 1 2025",
      stage: "Playoffs",
      scheduled_start: "2025-05-10T17:00:00Z",
      teams: "Opp B vs Opp C",
      file: "val/events_s_recent_not_ended_grid.jsonl.zst",
      ability_supplement: "",
    },
    {
      series_id: "s_recent_unknown",
      event: "VCT Americas - Stage 1 2025",
      stage: "Playoffs",
      scheduled_start: "2025-05-10T16:00:00Z",
      teams: "Opp C vs Opp A",
      file: "val/events_s_recent_unknown_grid.jsonl.zst",
      ability_supplement: "",
    },
    {
      series_id: "s_target",
      event: "VCT Americas - Stage 1 2025",
      stage: "Playoffs",
      scheduled_start: "2025-05-10T20:00:00",
      teams: "Cloud9 vs Opp A",
      file: "val/events_s_target_grid.jsonl.zst",
      ability_supplement: "val-ability-supplements/s_target.jsonl.zst",
    },
    {
      series_id: "s_after",
      event: "VCT Americas - Stage 2 2025",
      stage: "Regular Season",
      scheduled_start: "2025-06-01T18:00:00Z",
      teams: "Cloud9 vs Opp B",
      file: "val/events_s_after_grid.jsonl.zst",
      ability_supplement: "",
    },
    {
      series_id: "s_invalid",
      event: "VCT Americas - Stage 1 2025",
      stage: "Regular Season",
      scheduled_start: "2025-05-02T18:00:00Z",
      teams: "Opp A vs Opp B",
      file: "val/events_s_invalid_grid.jsonl.zst",
      ability_supplement: "",
    },
    {
      series_id: "s_gc",
      event: "Game Changers NA - Stage 1 2025",
      stage: "Regular Season",
      scheduled_start: "2025-05-03T18:00:00Z",
      teams: "Cloud9 GC vs GC Opp",
      file: "val/events_s_gc_grid.jsonl.zst",
      ability_supplement: "",
    },
  ];
  writeCsv(
    join(root, "val", "series.csv"),
    ["series_id", "event", "stage", "scheduled_start", "teams", "file", "ability_supplement"],
    seriesRows,
  );

  const gameHeaders = [
    "title", "series_id", "game_id", "game_number", "map", "patch", "started_at", "finished",
    "winner_team_id", "team1_id", "team1_name", "team1_side", "team1_score",
    "team2_id", "team2_name", "team2_side", "team2_score", "session", "session_valid",
  ];
  const gameRows = [
    {
      title: "val", series_id: "s_old", game_id: "g_old_1", game_number: "1", map: "lotus", patch: "10.04",
      started_at: "2025-05-01T18:05:00Z", finished: "True", winner_team_id: "79",
      team1_id: "79", team1_name: "Cloud9", team1_side: "defender", team1_score: "13",
      team2_id: "100", team2_name: "Opp A OldName", team2_side: "attacker", team2_score: "8",
      session: "1", session_valid: "True",
    },
    {
      title: "val", series_id: "s_recent_done", game_id: "g_rec_1", game_number: "1", map: "haven", patch: "10.04",
      started_at: "2025-05-10T15:10:00", finished: "True", winner_team_id: "100",
      team1_id: "100", team1_name: "Opp A", team1_side: "attacker", team1_score: "13",
      team2_id: "200", team2_name: "Opp B", team2_side: "defender", team2_score: "10",
      session: "1", session_valid: "True",
    },
    {
      title: "val", series_id: "s_recent_not_ended", game_id: "g_ne_1", game_number: "1", map: "bind", patch: "10.04",
      started_at: "2025-05-10T17:10:00Z", finished: "True", winner_team_id: "200",
      team1_id: "200", team1_name: "Opp B", team1_side: "attacker", team1_score: "13",
      team2_id: "300", team2_name: "Opp C", team2_side: "defender", team2_score: "11",
      session: "1", session_valid: "True",
    },
    {
      title: "val", series_id: "s_recent_unknown", game_id: "g_unk_1", game_number: "1", map: "pearl", patch: "10.04",
      started_at: "2025-05-10T16:10:00Z", finished: "True", winner_team_id: "300",
      team1_id: "300", team1_name: "Opp C", team1_side: "attacker", team1_score: "13",
      team2_id: "100", team2_name: "Opp A", team2_side: "defender", team2_score: "9",
      session: "1", session_valid: "True",
    },
    // Target has an invalid earlier game (must NOT pull cutoff earlier!) and a valid game at 19:30Z.
    {
      title: "val", series_id: "s_target", game_id: "g_tgt_bad", game_number: "1", map: "lotus", patch: "10.04",
      started_at: "2025-05-10T12:00:00Z", finished: "False", winner_team_id: "",
      team1_id: "79", team1_name: "Cloud9", team1_side: "attacker", team1_score: "0",
      team2_id: "100", team2_name: "Opp A", team2_side: "defender", team2_score: "0",
      session: "1", session_valid: "False",
    },
    {
      title: "val", series_id: "s_target", game_id: "g_tgt_1", game_number: "1", map: "lotus", patch: "10.04",
      started_at: "2025-05-10T19:30:00Z", finished: "True", winner_team_id: "79",
      team1_id: "79", team1_name: "Cloud9", team1_side: "attacker", team1_score: "13",
      team2_id: "100", team2_name: "Opp A", team2_side: "defender", team2_score: "7",
      session: "2", session_valid: "True",
    },
    {
      title: "val", series_id: "s_after", game_id: "g_after_1", game_number: "1", map: "corrode", patch: "11.00",
      started_at: "2025-06-01T18:05:00Z", finished: "True", winner_team_id: "200",
      team1_id: "79", team1_name: "Cloud9 RenamedFuture", team1_side: "attacker", team1_score: "9",
      team2_id: "200", team2_name: "Opp B", team2_side: "defender", team2_score: "13",
      session: "1", session_valid: "True",
    },
    {
      title: "val", series_id: "s_invalid", game_id: "g_inv_1", game_number: "1", map: "haven", patch: "10.04",
      started_at: "2025-05-02T18:05:00Z", finished: "True", winner_team_id: "100",
      team1_id: "100", team1_name: "Opp A", team1_side: "attacker", team1_score: "13",
      team2_id: "200", team2_name: "Opp B", team2_side: "defender", team2_score: "5",
      session: "1", session_valid: "False",
    },
    {
      title: "val", series_id: "s_gc", game_id: "g_gc_1", game_number: "1", map: "lotus", patch: "10.04",
      started_at: "2025-05-03T18:05:00Z", finished: "True", winner_team_id: "3429",
      team1_id: "3429", team1_name: "Cloud9 GC", team1_side: "attacker", team1_score: "13",
      team2_id: "400", team2_name: "GC Opp", team2_side: "defender", team2_score: "4",
      session: "1", session_valid: "True",
    },
  ];
  writeCsv(join(root, "meta", "games.csv"), gameHeaders, gameRows);

  const rosterHeaders = [
    "title", "series_id", "game_id", "game_number", "team_id", "team_name", "side",
    "player_id", "player_name", "character_id", "character_name", "participation_status", "session",
  ];
  const rosterRows = [
    {
      title: "val", series_id: "s_old", game_id: "g_old_1", game_number: "1",
      team_id: "79", team_name: "Cloud9", side: "defender",
      player_id: "p1", player_name: "PlayerOne", character_id: "c_omen", character_name: "omen",
      participation_status: "active", session: "1",
    },
    {
      title: "val", series_id: "s_recent_done", game_id: "g_rec_1", game_number: "1",
      team_id: "100", team_name: "Opp A", side: "attacker",
      player_id: "p2", player_name: "PlayerTwo", character_id: "c_jett", character_name: "jett",
      participation_status: "active", session: "1",
    },
    // Future transfer in s_after: p1 moves to team 200 and uses future agent "waylay" -> MUST NOT leak!
    {
      title: "val", series_id: "s_after", game_id: "g_after_1", game_number: "1",
      team_id: "200", team_name: "Opp B", side: "defender",
      player_id: "p1", player_name: "PlayerOneFutureAlias", character_id: "c_waylay", character_name: "waylay",
      participation_status: "active", session: "1",
    },
    // Target match roster row -> MUST NOT leak!
    {
      title: "val", series_id: "s_target", game_id: "g_tgt_1", game_number: "1",
      team_id: "79", team_name: "Cloud9", side: "attacker",
      player_id: "p_tgt", player_name: "TargetOnlyPlayer", character_id: "c_raze", character_name: "raze",
      participation_status: "active", session: "2",
    },
  ];
  writeCsv(join(root, "meta", "rosters.csv"), rosterHeaders, rosterRows);

  // Full-dataset summary CSVs deliberately contain future-leaking values!
  writeCsv(
    join(root, "meta", "teams.csv"),
    ["title", "team_id", "name", "other_names", "series_count", "events", "first_seen", "last_seen"],
    [
      {
        title: "val", team_id: "79", name: "Cloud9 RenamedFuture", other_names: "Cloud9",
        series_count: "3", events: "VCT Americas - Stage 1 2025; VCT Americas - Stage 2 2025",
        first_seen: "2025-05-01T18:05:00Z", last_seen: "2025-06-01T18:05:00Z",
      },
      {
        title: "val", team_id: "100", name: "Opp A", other_names: "Opp A OldName",
        series_count: "5", events: "VCT Americas - Stage 1 2025",
        first_seen: "2025-05-01T18:05:00Z", last_seen: "2025-05-10T19:30:00Z",
      },
      {
        title: "val", team_id: "200", name: "Opp B", other_names: "",
        series_count: "3", events: "VCT Americas - Stage 1 2025; VCT Americas - Stage 2 2025",
        first_seen: "2025-05-10T15:10:00Z", last_seen: "2025-06-01T18:05:00Z",
      },
    ],
  );

  writeCsv(
    join(root, "meta", "players.csv"),
    ["title", "player_id", "name", "other_names", "latest_team_id", "latest_team_name", "team_ids", "series_count", "first_seen", "last_seen"],
    [
      {
        title: "val", player_id: "p1", name: "PlayerOneFutureAlias", other_names: "PlayerOne",
        latest_team_id: "200", latest_team_name: "Opp B", team_ids: "79; 200",
        series_count: "2", first_seen: "2025-05-01T18:05:00Z", last_seen: "2025-06-01T18:05:00Z",
      },
      {
        title: "val", player_id: "p2", name: "PlayerTwo", other_names: "",
        latest_team_id: "100", latest_team_name: "Opp A", team_ids: "100",
        series_count: "1", first_seen: "2025-05-10T15:10:00Z", last_seen: "2025-05-10T15:10:00Z",
      },
      {
        title: "val", player_id: "p_tgt", name: "TargetOnlyPlayer", other_names: "",
        latest_team_id: "79", latest_team_name: "Cloud9", team_ids: "79",
        series_count: "1", first_seen: "2025-05-10T19:30:00Z", last_seen: "2025-05-10T19:30:00Z",
      },
    ],
  );

  writeCsv(
    join(root, "meta", "tournaments.csv"),
    ["title", "tournament_id", "tournament_name", "event", "event_tournament_id", "stage", "series_count", "first_scheduled", "last_scheduled"],
    [
      {
        title: "val", tournament_id: "t1", tournament_name: "Stage 1 Reg",
        event: "VCT Americas - Stage 1 2025", event_tournament_id: "et1", stage: "Regular Season",
        series_count: "20", first_scheduled: "2025-05-01T18:00:00Z", last_scheduled: "2025-05-09T18:00:00Z",
      },
      {
        title: "val", tournament_id: "t2", tournament_name: "Stage 1 Playoffs",
        event: "VCT Americas - Stage 1 2025", event_tournament_id: "et1", stage: "Playoffs",
        series_count: "12", first_scheduled: "2025-05-10T15:00:00Z", last_scheduled: "2025-05-15T20:00:00Z",
      },
      {
        title: "val", tournament_id: "t3", tournament_name: "Stage 2 Reg",
        event: "VCT Americas - Stage 2 2025", event_tournament_id: "et2", stage: "Regular Season",
        series_count: "30", first_scheduled: "2025-06-01T18:00:00Z", last_scheduled: "2025-07-01T18:00:00Z",
      },
    ],
  );

  writeCsv(
    join(root, "meta", "characters.csv"),
    ["title", "character_id", "name", "games_played"],
    [
      { title: "val", character_id: "c_omen", name: "omen", games_played: "99" },
      { title: "val", character_id: "c_jett", name: "jett", games_played: "88" },
      { title: "val", character_id: "c_waylay", name: "waylay", games_played: "5" },
      { title: "val", character_id: "c_raze", name: "raze", games_played: "40" },
    ],
  );

  // Feeds & supplements
  writeZstdJsonl(join(root, "val", "events_s_old_grid.jsonl.zst"), [
    {
      occurredAt: "2025-05-01T18:06:00Z",
      events: [
        { type: "game-started-round", actor: { id: "g_old_1" } },
        {
          type: "round-ended-freezetime",
          actor: { state: { sequenceNumber: 1, teams: [{ id: "79", side: "attacker" }, { id: "100", side: "defender" }] } },
        },
      ],
    },
  ]);
  writeZstdJsonl(join(root, "val-ability-supplements", "s_old.jsonl.zst"), [{ ok: true }]);

  writeZstdJsonl(join(root, "val", "events_s_recent_done_grid.jsonl.zst"), [
    {
      occurredAt: "2025-05-10T15:12:00Z",
      events: [
        { type: "game-started-round", actor: { id: "g_rec_1" } },
        {
          type: "round-ended-freezetime",
          actor: { state: { sequenceNumber: 1, teams: [{ id: "100", side: "defender" }, { id: "200", side: "attacker" }] } },
        },
      ],
    },
    {
      occurredAt: "2025-05-10T18:00:00Z",
      events: [{ type: "team-won-series", actor: { id: "100" } }],
    },
  ]);
  writeZstdJsonl(join(root, "val-ability-supplements", "s_recent_done.jsonl.zst"), [{ ok: true }]);

  // Cancelled early win + real win AFTER cutoff (19:45Z >= 19:30Z) -> not_ended!
  writeZstdJsonl(join(root, "val", "events_s_recent_not_ended_grid.jsonl.zst"), [
    { occurredAt: "2025-05-10T18:30:00Z", events: [{ type: "team-won-series", actor: { id: "200" } }] },
    { occurredAt: "2025-05-10T18:31:00Z", events: [{ type: "team-!won-series", actor: { id: "200" } }] },
    { occurredAt: "2025-05-10T19:45:00Z", events: [{ type: "team-won-series", actor: { id: "200" } }] },
  ]);

  // No series-end event at all within 24h -> unknown_end!
  writeZstdJsonl(join(root, "val", "events_s_recent_unknown_grid.jsonl.zst"), [
    { occurredAt: "2025-05-10T16:15:00Z", events: [{ type: "game-started-round", actor: { id: "g_unk_1" } }] },
  ]);

  writeZstdJsonl(join(root, "val", "events_s_target_grid.jsonl.zst"), [{ occurredAt: "2025-05-10T19:30:00Z", events: [] }]);
  writeZstdJsonl(join(root, "val-ability-supplements", "s_target.jsonl.zst"), [{ ok: true }]);
  writeZstdJsonl(join(root, "val", "events_s_after_grid.jsonl.zst"), [{ occurredAt: "2025-06-01T18:05:00Z", events: [] }]);
  writeZstdJsonl(join(root, "val", "events_s_invalid_grid.jsonl.zst"), [{ occurredAt: "2025-05-02T18:05:00Z", events: [] }]);
  writeZstdJsonl(join(root, "val", "events_s_gc_grid.jsonl.zst"), [{ occurredAt: "2025-05-03T18:05:00Z", events: [] }]);
}

test("parseUtcTimestampMs treats zoneless timestamps as UTC and computeCutoff chooses earlier of scheduled_start vs first valid game", () => {
  assert.equal(parseUtcTimestampMs("2025-05-10T20:00:00"), Date.UTC(2025, 4, 10, 20, 0, 0));
  assert.equal(parseUtcTimestampMs("2025-05-10T20:00:00Z"), Date.UTC(2025, 4, 10, 20, 0, 0));
  assert.equal(parseUtcTimestampMs("2025-05-10 20:00:00.250"), Date.UTC(2025, 4, 10, 20, 0, 0, 250));
  assert.equal(parseUtcTimestampMs(""), null);

  const c1 = computeCutoff(
    { series_id: "s1", scheduled_start: "2025-05-10T20:00:00" },
    [
      { session_valid: "False", started_at: "2025-05-10T12:00:00Z" },
      { session_valid: "True", started_at: "2025-05-10T19:30:00Z" },
    ],
  );
  assert.equal(c1.cutoff_utc, "2025-05-10T19:30:00.000Z");
  assert.equal(c1.cutoff_source, "first_game_started_at");

  const c2 = computeCutoff(
    { series_id: "s2", scheduled_start: "2025-05-10T19:00:00Z" },
    [{ session_valid: "True", started_at: "2025-05-10T19:30:00Z" }],
  );
  assert.equal(c2.cutoff_utc, "2025-05-10T19:00:00.000Z");
  assert.equal(c2.cutoff_source, "scheduled_start");
});

test("extractSeriesEndFromEnvelopes handles team-won-series, series-ended-game, and ! cancellations", () => {
  const cancelledOnly = extractSeriesEndFromEnvelopes(
    [
      { occurredAt: "2025-05-10T18:00:00Z", events: [{ type: "team-won-series", actor: { id: "100" } }] },
      { occurredAt: "2025-05-10T18:01:00Z", events: [{ type: "team-!won-series", actor: { id: "100" } }] },
    ],
    ["g1"],
  );
  assert.equal(cancelledOnly.end_ms, null);

  const gameEndedFallback = extractSeriesEndFromEnvelopes(
    [
      { occurredAt: "2025-05-10T17:40:00Z", events: [{ type: "series-ended-game", target: { id: "g1" } }] },
      { occurredAt: "2025-05-10T18:10:00Z", events: [{ type: "series-ended-game", target: { id: "g2" } }] },
      { occurredAt: "2025-05-10T18:11:00Z", events: [{ type: "series-!ended-game", target: { id: "g2" } }] },
      { occurredAt: "2025-05-10T18:25:00Z", events: [{ type: "series-ended-game", target: { id: "g2" } }] },
    ],
    ["g1", "g2"],
  );
  assert.equal(gameEndedFallback.end_ms, Date.UTC(2025, 4, 10, 18, 25, 0));
  assert.equal(gameEndedFallback.source, "series-ended-game");
});

test("builds drop-in as-of view with hard links, anti-leak CSV recomputation, exact asof.json, and TZ=UTC vs TZ=Asia/Seoul identity", async () => {
  const work = makeTempDir("match-cutoff-test-");
  try {
    const src = join(work, "src");
    const outUtc = join(work, "out-utc");
    const outKst = join(work, "out-kst");
    createSyntheticGridDir(src);

    const runWithTz = (tz, outDir) => {
      const stdout = execFileSync(
        process.execPath,
        [CLI_PATH, "--target-series", "s_target", "--league", "VCT Americas", "--season", "2025", "--out", outDir],
        { env: { ...process.env, STL_DATA_DIR: src, TZ: tz }, encoding: "utf8" },
      );
      return JSON.parse(stdout);
    };

    const diagUtc = runWithTz("UTC", outUtc);
    const diagKst = runWithTz("Asia/Seoul", outKst);

    // Byte-for-byte identical asof.json and filtered CSVs under UTC and KST.
    assert.equal(readFileSync(join(outUtc, "asof.json"), "utf8"), readFileSync(join(outKst, "asof.json"), "utf8"));
    for (const rel of [
      "val/series.csv",
      "meta/games.csv",
      "meta/rosters.csv",
      "meta/teams.csv",
      "meta/players.csv",
      "meta/tournaments.csv",
      "meta/characters.csv",
    ]) {
      assert.equal(readFileSync(join(outUtc, rel), "utf8"), readFileSync(join(outKst, rel), "utf8"), `mismatch in ${rel}`);
    }

    // Exact asof.json schema and sha256 fingerprint.
    const asof = JSON.parse(readFileSync(join(outUtc, "asof.json"), "utf8"));
    const expectedFp = createHash("sha256")
      .update(["s_target", "2025-05-10T19:30:00.000Z", "g_old_1", "g_rec_1"].join("\n"), "utf8")
      .digest("hex");
    assert.deepEqual(asof, {
      schema: 1,
      target_series_id: "s_target",
      cutoff_utc: "2025-05-10T19:30:00.000Z",
      cutoff_source: "first_game_started_at",
      scope: { leagues: ["VCT Americas"], season: 2025 },
      included_series: 2,
      included_games: 2,
      fingerprint: expectedFp,
    });

    // Exact disjoint exclusion counts by reason.
    assert.deepEqual(diagUtc.exclusions, {
      target: 1,
      out_of_scope: 1,
      after_cutoff: 1,
      not_ended: 1,
      unknown_end: 1,
      invalid: 1,
    });
    assert.deepEqual(diagUtc.unknown_end_series, ["s_recent_unknown"]);
    assert.deepEqual(diagUtc.exclusions, diagKst.exclusions);

    // Hard links ONLY (same inode, never symlink), and excluded feeds must not exist.
    const srcFeed = join(src, "val", "events_s_old_grid.jsonl.zst");
    const dstFeed = join(outUtc, "val", "events_s_old_grid.jsonl.zst");
    assert.equal(lstatSync(dstFeed).isSymbolicLink(), false);
    assert.equal(statSync(dstFeed).ino, statSync(srcFeed).ino);
    assert.equal(existsSync(join(outUtc, "val-ability-supplements", "s_old.jsonl.zst")), true);
    assert.equal(existsSync(join(outUtc, "val", "events_s_target_grid.jsonl.zst")), false);
    assert.equal(existsSync(join(outUtc, "val", "events_s_after_grid.jsonl.zst")), false);

    // Zero future leaks in recomputed CSVs!
    const players = readCsv(join(outUtc, "meta", "players.csv"));
    assert.deepEqual(players.map((p) => p.player_id), ["p1", "p2"]);
    const p1 = players.find((p) => p.player_id === "p1");
    assert.equal(p1.name, "PlayerOne");
    assert.equal(p1.latest_team_id, "79");
    assert.equal(p1.latest_team_name, "Cloud9");
    assert.equal(p1.team_ids, "79");
    assert.equal(p1.series_count, "1");
    assert.equal(p1.last_seen, "2025-05-01T18:05:00Z");

    const teams = readCsv(join(outUtc, "meta", "teams.csv"));
    const c9 = teams.find((t) => t.team_id === "79");
    assert.equal(c9.name, "Cloud9");
    assert.equal(c9.other_names, "");
    assert.equal(c9.series_count, "1");
    assert.equal(c9.last_seen, "2025-05-01T18:05:00Z");

    const tours = readCsv(join(outUtc, "meta", "tournaments.csv"));
    assert.equal(tours.some((t) => t.event.includes("Stage 2")), false);
    const tPlayoffs = tours.find((t) => t.stage === "Playoffs");
    assert.equal(tPlayoffs.series_count, "1");
    assert.equal(tPlayoffs.last_scheduled, "2025-05-10T15:00:00");

    const chars = readCsv(join(outUtc, "meta", "characters.csv"));
    assert.deepEqual(chars.map((c) => c.name).sort(), ["jett", "omen"]);

    // c9_vct_matchup_summary.mjs consumes the as-of view as STL_DATA_DIR and copies asof.json to "as_of".
    const summaryOut = join(work, "summary.json");
    execFileSync(process.execPath, [SUMMARY_CLI_PATH, "--out", summaryOut], {
      env: { ...process.env, STL_DATA_DIR: outUtc },
      encoding: "utf8",
    });
    const summary = JSON.parse(readFileSync(summaryOut, "utf8"));
    assert.deepEqual(summary.as_of, asof);
    assert.equal(summary.coverage.in_scope_valid_games, 2);

    // Without asof.json, buildC9VctMatchupSummary outputs as_of: null.
    const noAsof = buildC9VctMatchupSummary({ games: [], series: [], teams: [] });
    assert.equal(noAsof.as_of, null);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("enforces path safety guards, supports repeatable --league, and handles first-match-of-season (0 included) without crash", async () => {
  const work = makeTempDir("match-cutoff-guards-");
  try {
    const src = join(work, "src");
    createSyntheticGridDir(src);

    // 1. Refuse writing inside repo
    await assert.rejects(
      () =>
        buildAsOfView({
          inputDir: src,
          outDir: join(REPO_ROOT, "pipeline", "out", "forbidden-view"),
          targetSeriesId: "s_target",
          leagues: ["VCT Americas"],
          season: 2025,
        }),
      /inside.*repo/i,
    );

    // 2. Refuse writing inside STL_DATA_DIR
    await assert.rejects(
      () =>
        buildAsOfView({
          inputDir: src,
          outDir: join(src, "nested-view"),
          targetSeriesId: "s_target",
          leagues: ["VCT Americas"],
          season: 2025,
        }),
      /STL_DATA_DIR/i,
    );

    // 3. Refuse writing into an unrelated non-empty directory
    const nonEmpty = join(work, "non-empty");
    mkdirSync(nonEmpty, { recursive: true });
    writeFileSync(join(nonEmpty, "unrelated.txt"), "keep me", "utf8");
    await assert.rejects(
      () =>
        buildAsOfView({
          inputDir: src,
          outDir: nonEmpty,
          targetSeriesId: "s_target",
          leagues: ["VCT Americas"],
          season: 2025,
        }),
      /non-empty/i,
    );

    // 4. Repeatable --league includes Game Changers NA when explicitly requested
    const multiOut = join(work, "out-multi");
    const multiDiag = await buildAsOfView({
      inputDir: src,
      outDir: multiOut,
      targetSeriesId: "s_target",
      leagues: ["VCT Americas", "Game Changers NA"],
      season: 2025,
    });
    assert.equal(multiDiag.as_of.included_series, 3);
    assert.deepEqual(multiDiag.as_of.scope, { leagues: ["VCT Americas", "Game Changers NA"], season: 2025 });

    // 5. First match of the season (s_old) -> 0 included series/games, valid empty view, no crash
    const zeroOut = join(work, "out-zero");
    const zeroDiag = await buildAsOfView({
      inputDir: src,
      outDir: zeroOut,
      targetSeriesId: "s_old",
      leagues: ["VCT Americas"],
      season: 2025,
    });
    assert.equal(zeroDiag.as_of.included_series, 0);
    assert.equal(zeroDiag.as_of.included_games, 0);
    assert.equal(readCsv(join(zeroOut, "meta", "games.csv")).length, 0);
    const zeroSummaryOut = join(work, "zero-summary.json");
    execFileSync(process.execPath, [SUMMARY_CLI_PATH, "--out", zeroSummaryOut], {
      env: { ...process.env, STL_DATA_DIR: zeroOut },
      encoding: "utf8",
    });
    const zeroSummary = JSON.parse(readFileSync(zeroSummaryOut, "utf8"));
    assert.equal(zeroSummary.c9_baseline.n_games, 0);
    assert.equal(zeroSummary.as_of.included_games, 0);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("withTargetTeams adds a target team with no earlier match (id and name only) and leaves known teams alone", () => {
  const known = [{ title: "val", team_id: "79", name: "Cloud9", other_names: "", series_count: "3", events: "E", first_seen: "a", last_seen: "b" }];
  const target = [{ team1_id: "96", team1_name: "G2 Esports", team2_id: "79", team2_name: "Cloud9 renamed" }];
  const rows = withTargetTeams(known, target);
  assert.deepEqual(rows, [
    known[0],
    { title: "val", team_id: "96", name: "G2 Esports", other_names: "", series_count: "0", events: "", first_seen: "", last_seen: "" },
  ]);
  // Both teams known: the very same rows come back, so such views stay byte-identical.
  assert.equal(withTargetTeams(rows, target), rows);
  // No target games yet: nothing to add.
  assert.equal(withTargetTeams(known, []), known);
});
