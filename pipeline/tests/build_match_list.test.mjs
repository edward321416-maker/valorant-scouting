// The list of matches for match prep, and how build_opponents.mjs finds and builds them. Synthetic data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMatchList, lastPlayed, matchEntry, writeMatchList } from "../build_match_list.mjs";
import { latestPerOpponent, stepsFor } from "../build_opponents.mjs";

const prep = (series, cutoff, them = { team_id: "97", name: "NRG", total_maps_before_cutoff: 39 }) => ({
  as_of: { target_series_id: series, cutoff_utc: cutoff, scope: { leagues: ["VCT Americas"], season: 2025 } },
  teams: { us: { team_id: "79", name: "Cloud9", total_maps_before_cutoff: 42 }, them },
  pool: { status: "known", stage: "Stage 2", maps: ["bind", "haven"] },
  maps: [{ map: "bind" }, { map: "Haven" }],
});
const cands = (n) => ({ candidates: Array.from({ length: n }, () => ({})) });

test("an entry has only what the app uses: teams, cutoff, league, season, stage, lowercase maps, habits", () => {
  const e = matchEntry("2843069", { prep: prep("2843069", "2025-08-29T23:21:10.842Z"), cands: cands(24) });
  assert.deepEqual(e, {
    series: "2843069",
    us: { id: "79", name: "Cloud9", maps: 42 },
    them: { id: "97", name: "NRG", maps: 39, last: null },
    cutoff_utc: "2025-08-29T23:21:10.842Z",
    league: "VCT Americas",
    season: 2025,
    stage: "Stage 2",
    maps: ["bind", "haven"],
    habits: 24,
  });
});

test("the opponent's last match comes from the as-of view: its latest game, and the stage of that series", () => {
  const games = [
    { series_id: "1", started_at: "2025-04-18T20:00:00Z", team1_id: "99", team2_id: "5" },
    { series_id: "1", started_at: "2025-04-18T21:00:00Z", team1_id: "5", team2_id: "99" },
    { series_id: "0", started_at: "2025-03-01T20:00:00Z", team1_id: "99", team2_id: "6" },
    { series_id: "2", started_at: "2025-07-01T20:00:00Z", team1_id: "5", team2_id: "6" },
  ];
  const series = [
    { series_id: "0", event: "VCT Americas - Kickoff 2025" },
    { series_id: "1", event: "VCT Americas - Stage 1 2025" },
    { series_id: "2", event: "VCT Americas - Stage 2 2025" },
  ];
  assert.deepEqual(lastPlayed("99", games, series), { series: "1", date: "2025-04-18T21:00:00Z", stage: "Stage 1" });
  assert.equal(lastPlayed("42", games, series), null);
});

test("the list is newest first, leaves out unfinished folders, and is written in one step", () => {
  const dir = mkdtempSync(join(tmpdir(), "match-list-"));
  try {
    const put = (s, cutoff, n) => {
      mkdirSync(join(dir, s));
      writeFileSync(join(dir, s, "match_prep.json"), JSON.stringify(prep(s, cutoff)));
      writeFileSync(join(dir, s, "reminder_candidates.json"), JSON.stringify(cands(n)));
      writeFileSync(join(dir, s, "match_outcome.json"), "{}");
      writeFileSync(join(dir, s, "reminder_outcome.json"), "{}");
    };
    put("100", "2025-04-01T00:00:00Z", 1);
    put("300", "2025-08-01T00:00:00Z", 3);
    put("200", "2025-06-01T00:00:00Z", 2);
    mkdirSync(join(dir, "400")); // no files yet
    mkdirSync(join(dir, "500.building"));
    const said = [];
    const list = buildMatchList(dir, null, (s) => said.push(s));
    assert.deepEqual(list.map((m) => m.series), ["300", "200", "100"]);
    assert.match(said.join("\n"), /400: left out/);
    writeMatchList(dir, list);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "matches.json"), "utf8")).map((m) => m.habits), [3, 2, 1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("build_opponents takes the latest series against each opponent in the league and season, newest first", () => {
  const series = [
    { series_id: "a", event: "VCT Americas - Stage 1 2025" },
    { series_id: "b", event: "VCT Americas - Stage 2 2025" },
    { series_id: "c", event: "VCT Americas - Stage 2 2025" },
    { series_id: "m", event: "Masters Toronto 2025" },
    { series_id: "old", event: "VCT Americas - Stage 2 2024" },
  ];
  const g = (series_id, started_at, t1, t2) => ({ series_id, started_at, team1_id: t1, team1_name: `T${t1}`, team2_id: t2, team2_name: `T${t2}` });
  const games = [
    g("a", "2025-04-01T20:00:00Z", "79", "97"),
    g("b", "2025-08-01T20:00:00Z", "97", "79"),
    g("b", "2025-08-01T21:00:00Z", "97", "79"),
    g("c", "2025-07-01T20:00:00Z", "79", "99"),
    g("m", "2025-09-01T20:00:00Z", "79", "97"), // another league
    g("old", "2024-09-01T20:00:00Z", "79", "5"), // another season
    g("c", "2025-07-01T20:00:00Z", "5", "6"), // without us
  ];
  assert.deepEqual(latestPerOpponent({ series, games, us: "79", league: "VCT Americas", season: "2025" }), [
    { series: "b", them: "97", name: "T97", start: "2025-08-01T20:00:00Z" },
    { series: "c", them: "99", name: "T99", start: "2025-07-01T20:00:00Z" },
  ]);
});

test("build_opponents runs the steps in the order of calc.sh, each on the right data", () => {
  const steps = stepsFor({ series: "1", us: "79", them: "97", league: "VCT Americas", season: 2025, data: "F", meta: "M", view: "V", dir: "O" });
  assert.deepEqual(steps.map((s) => s.name), ["as-of view", "match prep", "habits", "scenes", "starts", "path"]);
  assert.equal(steps[0].env.STL_DATA_DIR, "F");
  assert.equal(steps[1].env.STL_DATA_DIR, "V");
  assert.ok(steps[2].args.includes("97=reminder_candidates.json") && steps[2].args.includes("79=own_habits.json"));
  assert.deepEqual(steps[2].args.slice(-4), ["--outcome-data", "F", "--outcome-team", "97"]);
  // The value that follows a flag, for one step.
  const after = (step, flag) => {
    const i = step.args.indexOf(flag);
    return i < 0 ? undefined : step.args[i + 1];
  };
  // Match prep reads the as-of view, and the full data only to know when this match was.
  assert.equal(after(steps[1], "--full-data"), "F");
  // Habits, scenes and starts read only the as-of view.
  for (const i of [2, 3, 4]) {
    assert.equal(after(steps[i], "--data"), "V", steps[i].name);
    assert.equal(steps[i].env.STL_DATA_DIR, undefined, steps[i].name);
  }
  // The full data (F) appears nowhere else: anywhere else it would let later matches into the preparation.
  // Path uses --full-data because international events are not in the as-of view of one league, and five.mjs drops
  // every game that did not start before the cutoff.
  const uses = steps.flatMap((step) => [
    ...Object.entries(step.env).filter(([, v]) => v === "F").map(([k]) => `${step.name} env ${k}`),
    ...step.args.flatMap((a, i) => (a === "F" ? [`${step.name} ${step.args[i - 1]}`] : [])),
  ]);
  assert.deepEqual(uses, ["as-of view env STL_DATA_DIR", "match prep --full-data", "habits --outcome-data", "path --full-data"]);
});
