// Written by JetBrains Junie.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildMatchPrep } from "../match_prep.mjs";
import * as vetoSummary from "../c9_vct_matchup_summary.mjs";

const asOf = { schema: 1, target_series_id: "target", cutoff_utc: "2025-02-01T00:00:00Z" };
const cli = resolve(import.meta.dirname, "..", "build_match_prep.mjs");

function game(id, overrides = {}) {
  return {
    title: "val", session_valid: "True", finished: "True", series_id: "stats", game_id: id,
    map: "alpha", started_at: "2025-01-01T00:00:00Z", team1_id: "us", team2_id: "them",
    team1_score: "13", team2_score: "7", winner_team_id: "us", ...overrides,
  };
}

function prep(extra = {}) {
  return buildMatchPrep({ asOf, usTeamId: "us", themTeamId: "them", targetStage: "Stage 2", ...extra });
}

function writeData(dir, seriesRows, gameRows) {
  mkdirSync(join(dir, "val"), { recursive: true });
  mkdirSync(join(dir, "meta"), { recursive: true });
  writeFileSync(join(dir, "val", "series.csv"), `series_id,event,scheduled_start,file\n${seriesRows.join("\n")}\n`);
  writeFileSync(join(dir, "meta", "games.csv"), `title,series_id,game_id,map,team1_id,team2_id,team1_score,team2_score,winner_team_id,session_valid,finished\n${gameRows.join("\n")}\n`);
}

test("rows without a map are listed for both teams and do not claim the game id", () => {
  const result = prep({ games: [game("a", { map: "  " }), game("b", { map: null }), game("a")] });
  const expected = [
    { game_id: "a", series_id: "stats", map: "", reason: "no_map" },
    { game_id: "b", series_id: "stats", map: "", reason: "no_map" },
  ];
  assert.deepEqual(result.teams.us.games_left_out, expected);
  assert.deepEqual(result.teams.them.games_left_out, expected);
  assert.equal(result.teams.us.total_maps_before_cutoff, 1);
});

test("CLI checks explicit and full-data stages before writing output", (t) => {
  const work = mkdtempSync(join(tmpdir(), "match-prep-stage-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const view = join(work, "view");
  const full = join(work, "full");
  writeData(view, [], []);
  writeFileSync(join(view, "asof.json"), JSON.stringify(asOf));
  writeData(full, ["target,Imaginary Stage 2,2025-02-01T00:00:00Z,"], ["val,target,g,alpha,us,them,13,7,us,True,True"]);
  for (const [stage, withThem] of [["Stage 1", true], ["Kickoff", false], ["Stage 2", true]]) {
    const out = join(work, `out-${stage.replaceAll(" ", "-")}`);
    const args = [cli, "--us", "us", "--out", out, "--stage", stage, "--full-data", full];
    if (withThem) args.push("--them", "them");
    const result = spawnSync(process.execPath, args, { env: { ...process.env, STL_DATA_DIR: view }, encoding: "utf8" });
    if (stage !== "Stage 2") {
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(stage));
      assert.match(result.stderr, /Stage 2/);
      assert.equal(result.stderr.trim().split(/\r?\n/).length, 1);
      assert.equal(result.stdout, "");
      assert.equal(existsSync(out), false);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(readFileSync(join(out, "match_prep.json"), "utf8")).pool.stage, stage);
      assert.equal(existsSync(join(out, "match_outcome.json")), true);
    }
  }
});

const maps = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta"];

function veto(format = "best-of-3", actors = ["us", "them"], pool = maps) {
  const [a, b] = actors;
  const actions = format === "best-of-3"
    ? [["ban", a], ["ban", b], ["pick", a], ["pick", b], ["ban", a], ["ban", b], ["decider", null]]
    : [["ban", a], ["ban", b], ["pick", a], ["pick", b], ["pick", a], ["pick", b], ["decider", null]];
  return { format, actions: actions.map(([action, team_id], i) => ({ action, team_id, map: pool[i] })) };
}

function classified(rawVeto) {
  return vetoSummary.classifySeriesVeto({ rawVeto });
}

for (const [label, raw, expectedStatus, expected] of [
  ["complete best of 3", veto(), "complete", true],
  ["best of 3 without decider", { ...veto(), actions: veto().actions.slice(0, 6) }, "partial", true],
  ["best of 3 without last ban", { ...veto(), actions: veto().actions.slice(0, 5) }, "partial", false],
  ["best of 3 with one ban", { ...veto(), actions: veto().actions.slice(0, 1) }, "partial", false],
  ["standard best of 5 after bans", { ...veto("best-of-5"), actions: veto("best-of-5").actions.slice(0, 2) }, "partial", true],
  ["standard best of 5 during bans", { ...veto("best-of-5"), actions: veto("best-of-5").actions.slice(0, 1) }, "partial", false],
  ["upper best of 5 after bans", { ...veto("best-of-5", ["us", "us"]), actions: veto("best-of-5", ["us", "us"]).actions.slice(0, 2) }, "partial", true],
  ["upper best of 5 during bans", { ...veto("best-of-5", ["us", "us"]), actions: veto("best-of-5", ["us", "us"]).actions.slice(0, 1) }, "partial", false],
  ["unexpected sequence", { ...veto(), actions: [veto().actions[2]] }, "unexpected", false],
  ["missing", null, "missing", false],
]) {
  test(`allBansRecorded: ${label}`, () => {
    const result = classified(raw);
    assert.equal(result.status, expectedStatus);
    assert.equal(vetoSummary.allBansRecorded(result), expected);
  });
}

function seriesFixture(rows) {
  const series = [];
  const games = [];
  const vetoBySeries = {};
  for (const [id, day, raw, overrides = {}] of rows) {
    const date = `2025-01-${String(day).padStart(2, "0")}T00:00:00Z`;
    series.push({ series_id: id, event: overrides.event ?? "Imaginary Stage 2", scheduled_start: date });
    if (!overrides.noGame) games.push(game(`game-${id}`, { series_id: id, map: overrides.map ?? "gamma", started_at: date, ...overrides.game }));
    if (raw != null) vetoBySeries[id] = raw;
  }
  return { series, games, vetoBySeries };
}

test("a veto missing only its decider counts on every stage-pool map", () => {
  const partial = { ...veto(), actions: veto().actions.slice(0, 6) };
  const result = prep(seriesFixture([
    ["partial", 1, partial],
    ["source", 2, veto("best-of-3", ["other-a", "other-b"]), { noGame: true }],
  ]));
  assert.equal(result.pool.source_series_id, "source");
  assert.deepEqual(result.pool.maps, [...maps].sort());
  for (const map of result.maps) {
    assert.equal(map.veto_this_stage.us.vetoes_seen, 1, map.map);
    assert.equal(map.veto_this_stage.them.vetoes_seen, 1, map.map);
  }
  const alpha = result.maps.find((m) => m.map === "alpha");
  assert.deepEqual(alpha.veto_this_stage.us, { vetoes_seen: 1, banned: 1, picked: 0, banned_against_us: 0, ban_habit: "unknown" });
  assert.deepEqual(alpha.veto_this_stage.them, { vetoes_seen: 1, banned: 0, picked: 0, banned_against_them: 1, ban_habit: "unknown" });
  assert.deepEqual(result.teams.us.vetoes_left_out, []);
  assert.deepEqual(result.teams.them.vetoes_left_out, []);
  assert.equal(Object.keys(result.teams.us).at(-1), "vetoes_left_out");
  assert.equal(Object.keys(result.teams.them).at(-1), "vetoes_left_out");
});

test("unfinished bans, unexpected vetoes and missing vetoes are excluded oldest first", () => {
  const incomplete = { ...veto(), actions: veto().actions.slice(0, 4) };
  const unexpected = { ...veto(), actions: [veto().actions[2]] };
  const result = prep(seriesFixture([
    ["missing", 3, null], ["partial", 1, incomplete], ["unexpected", 2, unexpected],
    ["other-stage", 4, null, { event: "Imaginary Stage 1" }],
    ["source", 5, veto("best-of-3", ["other-a", "other-b"]), { noGame: true }],
  ]));
  const expected = [
    { series_id: "partial", status: "partial", reason: "truncated_prefix" },
    { series_id: "unexpected", status: "unexpected", reason: "unexpected_sequence" },
    { series_id: "missing", status: "missing", reason: null },
  ];
  assert.deepEqual(result.teams.us.vetoes_left_out, expected);
  assert.deepEqual(result.teams.them.vetoes_left_out, expected);
  for (const map of result.maps) {
    for (const team of ["us", "them"]) {
      assert.equal(map.veto_this_stage[team].vetoes_seen, 0);
      assert.equal(map.veto_this_stage[team].banned, 0);
      assert.equal(map.veto_this_stage[team].picked, 0);
    }
  }
});

test("a newly added map uses its own veto denominator and the three-veto threshold", () => {
  const newMaps = ["theta", "beta", "gamma", "delta", "epsilon", "zeta", "eta"];
  const swapped = ["beta", "theta", "gamma", "delta", "epsilon", "zeta", "eta"];
  const rows = [
    ["old1", 1, veto()], ["old2", 2, veto()], ["old3", 3, veto()],
    ["new1", 4, veto("best-of-3", ["us", "them"], newMaps)],
    ["new2", 5, veto("best-of-3", ["us", "them"], swapped)],
    ["new3", 6, veto("best-of-3", ["us", "them"], newMaps)],
  ];
  const before = prep(seriesFixture(rows.slice(0, 5)));
  const after = prep(seriesFixture(rows));
  assert.equal(before.pool.source_series_id, "new2");
  assert.equal(after.pool.source_series_id, "new3");
  const early = before.maps.find((m) => m.map === "theta");
  assert.equal(early.veto_this_stage.us.vetoes_seen, 2);
  assert.equal(early.veto_this_stage.them.vetoes_seen, 2);
  assert.equal(early.veto_this_stage.us.ban_habit, "unknown");
  assert.equal(early.veto_this_stage.them.ban_habit, "unknown");
  assert.equal(early.tags.includes("us_often_bans"), false);
  assert.equal(early.tags.includes("them_often_bans"), false);
  assert.equal(before.maps.find((m) => m.map === "gamma").veto_this_stage.us.vetoes_seen, 5);
  const later = after.maps.find((m) => m.map === "theta");
  assert.equal(later.veto_this_stage.us.vetoes_seen, 3);
  assert.equal(later.veto_this_stage.them.vetoes_seen, 3);
  assert.equal(later.veto_this_stage.us.banned, 2);
  assert.equal(later.veto_this_stage.them.banned, 1);
  assert.equal(later.tags.includes("us_often_bans"), true);
  assert.equal(later.tags.includes("them_often_bans"), true);
  for (const team of ["us", "them"]) {
    const reason = later.reasons.find((r) => r.code === `${team}_often_bans`);
    assert.equal(reason.vetoes_seen, later.veto_this_stage[team].vetoes_seen);
    assert.equal(reason.banned, later.veto_this_stage[team].banned);
  }
  const usual = after.orders.our_usual_bans.find((m) => m.map === "theta");
  const likely = after.orders.likely_banned.find((m) => m.map === "theta");
  for (const entry of [usual, likely]) {
    assert.equal(entry.us_vetoes_seen, 3);
    assert.equal(entry.them_vetoes_seen, 3);
    assert.equal(entry.us_banned, 2);
    assert.equal(entry.them_banned, 1);
  }
});

test("unknown pools list excluded vetoes separately for each team", () => {
  const partial = { ...veto(), actions: veto().actions.slice(0, 6) };
  const usVeto = veto("best-of-3", ["us", "other"]);
  const incomplete = { ...usVeto, actions: usVeto.actions.slice(0, 5) };
  const fixture = seriesFixture([
    ["missing-them", 3, null, { game: { team1_id: "them", team2_id: "other", winner_team_id: "them" } }],
    ["partial-us", 1, incomplete, { game: { team2_id: "other" } }],
    ["counted", 2, partial],
  ]);
  fixture.games.push(game("unrecorded-map", { series_id: "counted", map: "eta" }));
  const result = prep(fixture);
  assert.equal(result.pool.status, "unknown");
  assert.deepEqual(result.teams.us.vetoes_left_out, [{ series_id: "partial-us", status: "partial", reason: "truncated_prefix" }]);
  assert.deepEqual(result.teams.them.vetoes_left_out, [{ series_id: "missing-them", status: "missing", reason: null }]);
  assert.equal(Object.keys(result.teams.us).at(-1), "vetoes_left_out");
  assert.equal(Object.keys(result.teams.them).at(-1), "vetoes_left_out");
  const gamma = result.maps.find((m) => m.map === "gamma");
  assert.equal(gamma.veto_this_stage.us.vetoes_seen, 1);
  assert.equal(gamma.veto_this_stage.them.vetoes_seen, 1);
  const eta = result.maps.find((m) => m.map === "eta");
  assert.equal(eta.veto_this_stage.us.vetoes_seen, 0);
  assert.equal(eta.veto_this_stage.them.vetoes_seen, 0);
});

test("excluded vetoes are ordered by series start even when matches overlap", () => {
  const fixture = seriesFixture([["first", 1, null], ["second", 2, null]]);
  fixture.games.push(game("first-late-map", { series_id: "first", started_at: "2025-01-03T00:00:00Z" }));
  const result = prep(fixture);
  for (const team of ["us", "them"]) {
    assert.deepEqual(result.teams[team].vetoes_left_out.map((v) => v.series_id), ["first", "second"]);
  }
});

test("series with only excluded game rows still list a team's missing veto", () => {
  const fixture = seriesFixture([["missing-map", 1, null, { map: "" }]]);
  const result = prep(fixture);
  for (const team of ["us", "them"]) {
    assert.deepEqual(result.teams[team].vetoes_left_out, [{ series_id: "missing-map", status: "missing", reason: null }]);
  }
});

test("series without game rows count for neither team and are listed for neither", () => {
  const partial = { ...veto(), actions: veto().actions.slice(0, 6) };
  const incomplete = { ...veto(), actions: veto().actions.slice(0, 5) };
  const result = prep(seriesFixture([
    ["incomplete", 1, incomplete, { noGame: true }],
    ["counted", 2, partial, { noGame: true }],
    ["source", 3, veto("best-of-3", ["other-a", "other-b"]), { noGame: true }],
  ]));
  assert.equal(result.pool.source_series_id, "source");
  assert.equal(result.maps.length, maps.length);
  for (const team of ["us", "them"]) {
    assert.deepEqual(result.teams[team].vetoes_left_out, []);
    for (const map of result.maps) {
      assert.equal(map.veto_this_stage[team].vetoes_seen, 0, map.map);
      assert.equal(map.veto_this_stage[team].banned, 0, map.map);
      assert.equal(map.veto_this_stage[team].picked, 0, map.map);
    }
  }
});
