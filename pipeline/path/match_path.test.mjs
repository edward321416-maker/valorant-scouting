// Full match_path.json assembly and input consistency checks (pipeline/path/match_path.mjs). Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMatchPath } from "./match_path.mjs";

const AS_OF = {
  schema: 1,
  target_series_id: "900001",
  cutoff_utc: "2025-08-20T20:00:00.000Z",
  cutoff_source: "scheduled_start",
  scope: { leagues: ["Test League"], season: 2025 },
  included_series: 2,
  included_games: 2,
  fingerprint: "a".repeat(64),
};

function makeFixture() {
  const prep = {
    as_of: AS_OF,
    teams: {
      us: { team_id: "79", name: "Cloud9" },
      them: { team_id: "10", name: "Red" },
    },
    maps: [{ map: "lotus" }, { map: "bind" }],
  };

  const games = [
    {
      title: "val",
      game_id: "g1",
      series_id: "800009",
      game_number: "1",
      map: "Lotus",
      started_at: "2025-08-15T20:00:00.000Z",
      team1_id: "10",
      team1_name: "Red",
      team2_id: "20",
      team2_name: "Blue",
      session_valid: "True",
    },
    {
      title: "val",
      game_id: "g2",
      series_id: "800010",
      game_number: "1",
      map: "Haven",
      started_at: "2025-08-16T20:00:00.000Z",
      team1_id: "10",
      team1_name: "Red",
      team2_id: "30",
      team2_name: "Green",
      session_valid: "True",
    },
  ];

  const row = (gid, pid, name, agent) => ({
    title: "val",
    game_id: gid,
    team_id: "10",
    player_id: pid,
    player_name: name,
    character_name: agent,
    participation_status: "active",
  });

  const rosters = [
    row("g1", "1", "ann", "Viper"),
    row("g1", "2", "bea", "Omen"),
    row("g1", "3", "cal", "Raze"),
    row("g1", "4", "dan", "Fade"),
    row("g1", "6", "fay", "Cypher"),
    row("g2", "1", "ann", "Viper"),
    row("g2", "2", "bea", "Omen"),
    row("g2", "3", "cal", "Raze"),
    row("g2", "4", "dan", "Fade"),
    row("g2", "5", "eli", "Cypher"),
  ];

  const candidates = {
    schema_version: 1,
    kind: "reminder_candidates",
    team_id: "10",
    as_of: AS_OF,
    candidates: [
      {
        player: { id: "1", name: "ann" },
        agent: "viper",
        map: "lotus",
        side: "attack",
        ability: { key: "snake-bite", slot: "C", name: "Snake Bite" },
        area: "A Lobby",
        window: { index: 0 },
        rate: 0.75,
        eligible_rounds: 20,
        league: { rate: 0.2 },
        kind: "own",
      },
    ],
  };

  const mates = [
    [0.4, 0.8],
    [0.4, 0.7],
    [0.4, 0.6],
    [0.4, 0.5],
  ];
  const starts = {
    schema_version: 1,
    kind: "match_starts",
    target_series_id: "900001",
    habits: {
      "1|lotus|attack|snake-bite|A Lobby|0": [
        { series: "800009", game: 1, round: 20, mates, near: 0, spike: "C" },
      ],
    },
  };

  return { prep, candidates, starts, games, rosters, mates };
}

test("buildMatchPath builds the full match_path structure including a map with no games", () => {
  const { prep, candidates, starts, games, rosters, mates } = makeFixture();
  const { path, stats } = buildMatchPath({ prep, candidates, starts, games, rosters });

  assert.deepEqual(stats, { maps: 2, habits: 1, noPlaced: 0, leftOut: 0 });
  assert.deepEqual(path, {
    schema_version: 1,
    kind: "match_path",
    target_series_id: "900001",
    team_id: "10",
    as_of: AS_OF,
    lineup: {
      date: "2025-08-16T20:00:00.000Z",
      players: [
        { id: "1", name: "ann" },
        { id: "2", name: "bea" },
        { id: "3", name: "cal" },
        { id: "4", name: "dan" },
        { id: "5", name: "eli" },
      ],
    },
    maps: {
      lotus: {
        games: 1,
        in_a_row: 1,
        recent: [
          {
            date: "2025-08-15T20:00:00.000Z",
            series_id: "800009",
            game_number: 1,
            opponent: "Blue",
            five: [
              { id: "1", name: "ann", agent: "viper" },
              { id: "2", name: "bea", agent: "omen" },
              { id: "3", name: "cal", agent: "raze" },
              { id: "4", name: "dan", agent: "fade" },
              { id: "6", name: "fay", agent: "cypher" },
            ],
          },
        ],
        gone: [{ id: "6", name: "fay", last_played: "2025-08-15T20:00:00.000Z" }],
        habits: ["1|lotus|attack|snake-bite|A Lobby|0"],
      },
      bind: {
        games: 0,
        in_a_row: 0,
        recent: [],
        gone: [],
        habits: [],
      },
    },
    crowd: {
      "1|lotus|attack|snake-bite|A Lobby|0": {
        rounds: 1,
        group: "alone",
        n: 1,
        any: 0,
        spike: { A: 0, B: 0, C: 1, none: 0, unknown: 0 },
        example: { series_id: "800009", game_number: 1, round: 20, mates },
      },
    },
  });
});

test("buildMatchPath ignores target-series games before/at cutoff and other-series games after cutoff", () => {
  const base = makeFixture();
  const expected = buildMatchPath(base);

  const leaked = makeFixture();
  const row = (gid, pid, name, agent) => ({
    title: "val",
    game_id: gid,
    team_id: "10",
    player_id: pid,
    player_name: name,
    character_name: agent,
    participation_status: "active",
  });
  const altFive = [
    ["1", "ann", "Killjoy"],
    ["2", "bea", "Astra"],
    ["3", "cal", "Jett"],
    ["4", "dan", "Sova"],
    ["9", "zed", "Breach"],
  ];
  const addGame = (gid, series, at) => {
    leaked.games.push({
      title: "val",
      game_id: gid,
      series_id: series,
      game_number: "1",
      map: "Lotus",
      started_at: at,
      team1_id: "10",
      team1_name: "Red",
      team2_id: "79",
      team2_name: "Cloud9",
      session_valid: "True",
    });
    for (const [pid, name, agent] of altFive) leaked.rosters.push(row(gid, pid, name, agent));
  };

  addGame("g-target-before", "900001", "2025-08-20T19:59:59.000Z"); // target series 1s before cutoff
  addGame("g-target-at", "900001", "2025-08-20T20:00:00.000Z");     // target series at cutoff
  addGame("g-other-after", "900099", "2025-08-20T20:00:01.000Z");   // another series after cutoff

  const actual = buildMatchPath(leaked);
  assert.deepEqual(actual, expected);
});

test("buildMatchPath throws on each of the four input mismatches", () => {
  const f1 = makeFixture();
  f1.candidates.as_of = { ...AS_OF, fingerprint: "b".repeat(64) };
  assert.throws(() => buildMatchPath(f1), /fingerprint/i);

  const f2 = makeFixture();
  f2.candidates.team_id = "99";
  assert.throws(() => buildMatchPath(f2), /team/i);

  const f3 = makeFixture();
  f3.starts.target_series_id = "900002";
  assert.throws(() => buildMatchPath(f3), /target_series_id|series/i);

  const f4 = makeFixture();
  f4.starts.habits = {};
  assert.throws(() => buildMatchPath(f4), /1\|lotus\|attack\|snake-bite\|A Lobby\|0/);
});
