// Written by JetBrains Junie.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { buildMatchPrep } = await import(pathToFileURL(resolve(import.meta.dirname, "..", "match_prep.mjs")));
const cli = resolve(import.meta.dirname, "..", "build_match_prep.mjs");
const asOf = { schema: 1, target_series_id: "target", cutoff_utc: "2025-02-01T00:00:00Z" };

function game(game_id, overrides = {}) {
  return {
    title: "val", session_valid: "True", finished: "True", series_id: "stats", game_id,
    map: "alpha", started_at: "2025-01-01T00:00:00Z", team1_id: "us", team2_id: "other",
    team1_score: "13", team2_score: "7", winner_team_id: "us", ...overrides,
  };
}

function prep(games, extra = {}) {
  return buildMatchPrep({ asOf, usTeamId: "us", themTeamId: "them", targetStage: "Stage 2", games, ...extra });
}

function veto() {
  return {
    format: "best-of-3", has_explicit_veto: true, actions: [
      { action: "ban", team_id: "us", map: "alpha" },
      { action: "ban", team_id: "other", map: "beta" },
      { action: "pick", team_id: "us", map: "gamma" },
      { action: "pick", team_id: "other", map: "delta" },
      { action: "ban", team_id: "us", map: "epsilon" },
      { action: "ban", team_id: "other", map: "zeta" },
      { action: "decider", team_id: null, map: "eta" },
    ],
  };
}

function knownPool(count = 1) {
  const series = Array.from({ length: count }, (_, i) => ({
    series_id: `v${i}`, event: "Imaginary Stage 2", scheduled_start: "2025-01-01T00:00:00Z",
  }));
  return { series, vetoBySeries: Object.fromEntries(series.map((s) => [s.series_id, veto()])) };
}

function writeData(dir, seriesRows, gameRows) {
  mkdirSync(join(dir, "val"), { recursive: true });
  mkdirSync(join(dir, "meta"), { recursive: true });
  writeFileSync(join(dir, "val", "series.csv"), `series_id,event,scheduled_start,file\n${seriesRows.join("\n")}\n`);
  writeFileSync(join(dir, "meta", "games.csv"), `title,series_id,game_id,map,team1_id,team2_id,team1_score,team2_score,winner_team_id,session_valid,finished\n${gameRows.join("\n")}\n`);
}

function cliFixture(t) {
  const work = mkdtempSync(join(tmpdir(), "match-prep-inputs-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const view = join(work, "view");
  const full = join(work, "full");
  const other = join(work, "other");
  writeData(view, ["old,Imaginary Stage 1,2025-01-01T00:00:00Z,"], []);
  writeFileSync(join(view, "asof.json"), JSON.stringify(asOf));
  const targetGame = "val,target,target-game,alpha,us,them,13,7,us,True,True";
  writeData(full, ["target,Imaginary Stage 2,2025-02-01T00:00:00Z,"], [targetGame]);
  writeData(other, ["target,Imaginary final,2025-02-01T00:00:00Z,"], [targetGame]);
  return { work, view, full, other };
}

function runCli(view, out, args) {
  return spawnSync(process.execPath, [cli, "--us", "us", "--out", out, ...args], {
    env: { ...process.env, STL_DATA_DIR: view }, encoding: "utf8",
  });
}

test("CLI refuses an unknown, invalid, or Other target stage without creating output", (t) => {
  const { work, view, other } = cliFixture(t);
  for (const [name, args] of [
    ["missing", ["--them", "them"]],
    ["invalid", ["--them", "them", "--stage", "Stage 3"]],
    ["other", ["--full-data", other]],
  ]) {
    const out = join(work, `out-${name}`);
    const result = runCli(view, out, args);
    assert.equal(result.status, 1, `${name}: ${result.stderr}`);
    assert.match(result.stderr, /stage of the target match is not known/i);
    assert.match(result.stderr, /--stage "<Kickoff\|Stage 1\|Stage 2>"/);
    assert.match(result.stderr, /--full-data <dir>/);
    assert.equal(result.stderr.trim().split(/\r?\n/).length, 1);
    assert.equal(existsSync(out), false);
  }
});

test("CLI accepts an explicit stage and a stage from full data", (t) => {
  const { work, view, full } = cliFixture(t);
  for (const [name, args] of [
    ["explicit", ["--them", "them", "--stage", "Kickoff"]],
    ["full", ["--full-data", full]],
  ]) {
    const out = join(work, `out-${name}`);
    const result = runCli(view, out, args);
    assert.equal(result.status, 0, result.stderr);
    const actual = JSON.parse(readFileSync(join(out, "match_prep.json"), "utf8"));
    assert.equal(actual.pool.stage, name === "explicit" ? "Kickoff" : "Stage 2");
    assert.equal(actual.teams.them.team_id, "them");
  }
});

for (const [label, team1_score, team2_score] of [
  ["empty", "", "7"], ["whitespace", "  ", "7"], ["missing", undefined, "7"],
  ["null", null, "7"], ["not numeric", "abc", "7"], ["negative", "-1", "7"],
  ["fraction", "1.5", "7"], ["zero total", "0", "0"], ["second score", "13", ""],
]) {
  test(`invalid ${label} score is left out`, () => {
    const result = prep([game("bad", { team1_score, team2_score })]);
    assert.equal(result.teams.us.total_maps_before_cutoff, 0);
    assert.deepEqual(result.teams.us.games_left_out, [
      { game_id: "bad", series_id: "stats", map: "alpha", reason: "no_score" },
    ]);
    assert.deepEqual(result.teams.them.games_left_out, []);
  });
}

test("a 13-0 game counts, including in the head-to-head record", () => {
  const result = prep([game("shutout", { team2_id: "them", team2_score: "0" })]);
  assert.equal(result.teams.us.total_maps_before_cutoff, 1);
  assert.equal(result.teams.them.total_maps_before_cutoff, 1);
  assert.equal(result.maps[0].head_to_head.maps, 1);
  assert.equal(result.maps[0].us.rounds_played, 13);
  assert.deepEqual(result.teams.us.games_left_out, []);
  assert.deepEqual(result.teams.them.games_left_out, []);
});

test("excluded games are recorded in row order for each team in both pool shapes", () => {
  const games = [
    game("recover", { team1_score: "" }),
    game("recover"),
    game("recover", { team2_id: "them", series_id: "later", map: " BETA " }),
    game("winner", { team2_id: "them", winner_team_id: "other" }),
    game("their-score", { team1_id: "them", team1_score: "bad" }),
    game("their-winner", { team1_id: "other", team2_id: "them", winner_team_id: "absent" }),
    game("other-teams", { team1_id: "one", team2_id: "two", team1_score: "" }),
    game("wrong-title", { title: "other", team1_score: "" }),
    game("unfinished", { finished: "False", team1_score: "" }),
    game("invalid-session", { session_valid: "False", team1_score: "" }),
    game("same-teams", { team2_id: "us", team1_score: "" }),
  ];
  const us = [
    { game_id: "recover", series_id: "stats", map: "alpha", reason: "no_score" },
    { game_id: "recover", series_id: "later", map: "beta", reason: "repeated_game_id" },
    { game_id: "winner", series_id: "stats", map: "alpha", reason: "no_winner" },
  ];
  const them = [
    us[1], us[2],
    { game_id: "their-score", series_id: "stats", map: "alpha", reason: "no_score" },
    { game_id: "their-winner", series_id: "stats", map: "alpha", reason: "no_winner" },
  ];
  for (const [status, extra] of [["unknown", {}], ["known", knownPool()]]) {
    const result = prep(games, extra);
    assert.equal(result.pool.status, status);
    assert.equal(result.teams.us.total_maps_before_cutoff, 1);
    assert.equal(result.teams.them.total_maps_before_cutoff, 0);
    assert.deepEqual(result.teams.us.games_left_out, us);
    assert.deepEqual(result.teams.them.games_left_out, them);
    assert.equal(Object.keys(result.teams.us).at(-2), "games_left_out");
    assert.equal(Object.keys(result.teams.them).at(-2), "games_left_out");
  }
});

test("known-pool pick reasons distinguish no picks, usual bans, and available picks", () => {
  const pool = knownPool(3);
  const vetoGames = pool.series.map((s, i) => game(`veto-game-${i}`, { series_id: s.series_id, map: "gamma" }));
  const pickGames = [
    game("u1"), game("u2"),
    game("t1", { team1_id: "them", team1_score: "7", team2_score: "13", winner_team_id: "other" }),
    game("t2", { team1_id: "them", team1_score: "7", team2_score: "13", winner_team_id: "other" }),
  ];
  const noPicks = prep([], pool);
  assert.equal(noPicks.pool.status, "known");
  assert.deepEqual(noPicks.orders.pick_order, []);
  assert.deepEqual(noPicks.orders.pick_order_reason, { code: "no_pick_maps" });

  const bannedPicks = prep([...vetoGames, ...pickGames], pool);
  assert.equal(bannedPicks.maps.find((m) => m.map === "alpha").class, "pick");
  assert.deepEqual(bannedPicks.orders.pick_order, []);
  assert.deepEqual(bannedPicks.orders.pick_order_reason, {
    code: "picks_are_our_usual_bans", excluded_pick_maps: ["alpha"], count: 1,
  });

  const neutralPool = knownPool(3);
  for (const raw of Object.values(neutralPool.vetoBySeries)) {
    raw.actions = raw.actions.map((action) => ({
      ...action, team_id: action.team_id === "us" ? "other-a" : action.team_id === "other" ? "other-b" : null,
    }));
  }
  const neutralGames = neutralPool.series.map((s, i) => game(`neutral-game-${i}`, {
    series_id: s.series_id, map: "gamma", team1_id: "other-a", team2_id: "other-b", winner_team_id: "other-a",
  }));
  const availablePicks = prep([...neutralGames, ...pickGames], neutralPool);
  assert.equal(availablePicks.pool.status, "known");
  assert.deepEqual(availablePicks.orders.pick_order.map((p) => p.map), ["alpha"]);
  assert.equal(availablePicks.orders.pick_order_reason, null);
});
