// Team games, latest line-up and map five (pipeline/path/five.mjs). Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { latestLineup, mapFive, teamGames } from "./five.mjs";

const game = ({
  id,
  series = "S1",
  num = "1",
  map = "Lotus",
  at = "2025-05-01T20:00:00.000Z",
  t1 = "10",
  t1Name = "Red",
  t2 = "20",
  t2Name = "Blue",
  valid = "True",
  title = "val",
}) => ({
  title,
  game_id: id,
  series_id: series,
  game_number: String(num),
  map,
  started_at: at,
  team1_id: t1,
  team1_name: t1Name,
  team2_id: t2,
  team2_name: t2Name,
  session_valid: valid,
});

const roster = (gameId, teamId, players) =>
  players.map(([id, name, agent, status = "active"]) => ({
    title: "val",
    game_id: gameId,
    team_id: teamId,
    player_id: id,
    player_name: name,
    character_name: agent,
    participation_status: status,
  }));

const FIVE_A = [
  ["1", "ann", "Viper"],
  ["2", "bea", "Omen"],
  ["3", "cal", "Raze"],
  ["4", "dan", "Fade"],
  ["5", "eli", "Cypher"],
];

test("cutoff and target series: 1s before counts, at or after cutoff and target series do not", () => {
  const cutoff = "2025-08-20T20:00:00.000Z";
  const games = [
    game({ id: "g-before", series: "800001", map: "Lotus", at: "2025-08-20T19:59:59.000Z", t1: "10", t2: "20", t2Name: "Blue" }),
    game({ id: "g-target", series: "900001", map: "Lotus", at: cutoff, t1: "10", t2: "30", t2Name: "Green" }),
    game({ id: "g-at", series: "800002", map: "Lotus", at: cutoff, t1: "10", t2: "30", t2Name: "Green" }),
    game({ id: "g-after", series: "800003", map: "Lotus", at: "2025-08-20T20:00:01.000Z", t1: "10", t2: "30", t2Name: "Green" }),
  ];
  const altFive = [
    ["1", "ann", "Killjoy"],
    ["2", "bea", "Astra"],
    ["3", "cal", "Jett"],
    ["4", "dan", "Sova"],
    ["9", "zed", "Breach"],
  ];
  const rosters = [
    ...roster("g-before", "10", FIVE_A),
    ...roster("g-target", "10", altFive),
    ...roster("g-at", "10", altFive),
    ...roster("g-after", "10", altFive),
  ];

  const res = teamGames({ games, rosters, teamId: "10", season: 2025, cutoff, exceptSeries: "900001" });
  assert.equal(res.left_out, 0);
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-before"]);

  const lineup = latestLineup(res.games);
  assert.deepEqual(lineup, {
    date: "2025-08-20T19:59:59.000Z",
    players: [
      { id: "1", name: "ann" },
      { id: "2", name: "bea" },
      { id: "3", name: "cal" },
      { id: "4", name: "dan" },
      { id: "5", name: "eli" },
    ],
  });

  const mf = mapFive(res.games, "lotus", lineup);
  assert.equal(mf.games, 1);
  assert.equal(mf.in_a_row, 1);
  assert.deepEqual(mf.gone, []);
  assert.deepEqual(mf.recent, [
    {
      date: "2025-08-20T19:59:59.000Z",
      series_id: "800001",
      game_number: 1,
      opponent: "Blue",
      five: [
        { id: "1", name: "ann", agent: "viper" },
        { id: "2", name: "bea", agent: "omen" },
        { id: "3", name: "cal", agent: "raze" },
        { id: "4", name: "dan", agent: "fade" },
        { id: "5", name: "eli", agent: "cypher" },
      ],
    },
  ]);
});

test("left_out counts placeholder name, four players, empty agent; invalid, last year ignored; inactive extra player ok", () => {
  const games = [
    game({ id: "g-placeholder", series: "S1", at: "2025-03-01T10:00:00.000Z" }),
    game({ id: "g-four", series: "S2", at: "2025-03-02T10:00:00.000Z" }),
    game({ id: "g-noagent", series: "S3", at: "2025-03-03T10:00:00.000Z" }),
    game({ id: "g-invalid", series: "S4", at: "2025-03-04T10:00:00.000Z", valid: "False" }),
    game({ id: "g-2024", series: "S5", at: "2024-12-31T23:59:59.000Z" }),
    game({ id: "g-ok-inactive", series: "S6", at: "2025-03-05T10:00:00.000Z", t1: "20", t1Name: "Blue", t2: "10", t2Name: "Red" }),
  ];
  const rosters = [
    ...roster("g-placeholder", "10", [...FIVE_A.slice(0, 4), ["5", "Player 42", "Cypher"]]),
    ...roster("g-four", "10", FIVE_A.slice(0, 4)),
    ...roster("g-noagent", "10", [...FIVE_A.slice(0, 4), ["5", "eli", ""]]),
    ...roster("g-invalid", "10", FIVE_A),
    ...roster("g-2024", "10", FIVE_A),
    ...roster("g-ok-inactive", "10", [...FIVE_A, ["99", "sub", "Sova", "inactive"]]),
  ];

  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  assert.equal(res.left_out, 3);
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-ok-inactive"]);
  assert.equal(res.games[0].opponent, "Blue");
});

test("games from any league in the same season count (no league filter)", () => {
  const games = [
    game({ id: "g-reg", series: "S1", map: "Bind", at: "2025-04-01T10:00:00.000Z", t2Name: "LocalOpp" }),
    game({ id: "g-intl", series: "S9", map: "Bind", at: "2025-06-15T10:00:00.000Z", t2Name: "IntlOpp" }),
  ];
  const rosters = [...roster("g-reg", "10", FIVE_A), ...roster("g-intl", "10", FIVE_A)];
  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-intl", "g-reg"]);
});

test("in_a_row continues across agent swaps, stops on a different agent, and sorts game_number numerically", () => {
  const swapped = [
    ["1", "ann", "Omen"],
    ["2", "bea", "Viper"],
    ["3", "cal", "Raze"],
    ["4", "dan", "Fade"],
    ["5", "eli", "Cypher"],
  ];
  const diff = [
    ["1", "ann", "Viper"],
    ["2", "bea", "Omen"],
    ["3", "cal", "Jett"],
    ["4", "dan", "Fade"],
    ["5", "eli", "Cypher"],
  ];
  const sameTime = "2025-07-01T20:00:00.000Z";
  const games = [
    game({ id: "g-old", series: "S1", num: "1", map: "Lotus", at: "2025-06-01T20:00:00.000Z" }),
    game({ id: "g-2", series: "S2", num: "2", map: "Lotus", at: sameTime }),
    game({ id: "g-10", series: "S2", num: "10", map: "Lotus", at: sameTime }),
  ];
  const rosters = [
    ...roster("g-old", "10", diff),
    ...roster("g-2", "10", swapped),
    ...roster("g-10", "10", FIVE_A),
  ];

  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-10", "g-2", "g-old"]);
  const mf = mapFive(res.games, "lotus", latestLineup(res.games));
  assert.equal(mf.games, 3);
  assert.equal(mf.in_a_row, 2);
  assert.equal(mf.recent[0].game_number, 10);
  assert.equal(mf.recent[1].game_number, 2);
});

test("gone reports players from the map's newest game missing from lineup with last_played from any map", () => {
  const withFay = [
    ["1", "ann", "Viper"],
    ["2", "bea", "Omen"],
    ["3", "cal", "Raze"],
    ["4", "dan", "Fade"],
    ["6", "fay", "Cypher"],
  ];
  const games = [
    game({ id: "g-lotus", series: "S1", map: "Lotus", at: "2025-04-10T20:00:00.000Z" }),
    game({ id: "g-haven-fay", series: "S2", map: "Haven", at: "2025-04-27T20:00:00.000Z" }),
    game({ id: "g-bind-new", series: "S3", map: "Bind", at: "2025-08-16T20:00:00.000Z" }),
  ];
  const rosters = [
    ...roster("g-lotus", "10", withFay),
    ...roster("g-haven-fay", "10", withFay),
    ...roster("g-bind-new", "10", FIVE_A),
  ];

  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  const lineup = latestLineup(res.games);
  const mf = mapFive(res.games, "lotus", lineup);
  assert.deepEqual(mf.gone, [{ id: "6", name: "fay", last_played: "2025-04-27T20:00:00.000Z" }]);
  assert.deepEqual(mapFive(res.games, "ascent", lineup), { games: 0, in_a_row: 0, recent: [], gone: [] });
  assert.equal(latestLineup([]), null);
});

test("exceptSeries drops a target-series game even when it started before the cutoff", () => {
  const cutoff = "2025-08-20T20:00:00.000Z";
  const games = [
    game({ id: "g-earlier", series: "800001", map: "Lotus", at: "2025-08-10T20:00:00.000Z" }),
    game({ id: "g-target-early", series: "900001", map: "Lotus", at: "2025-08-20T19:59:59.000Z" }),
  ];
  const rosters = [
    ...roster("g-earlier", "10", FIVE_A),
    ...roster("g-target-early", "10", FIVE_A),
  ];
  const res = teamGames({ games, rosters, teamId: "10", season: 2025, cutoff, exceptSeries: "900001" });
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-earlier"]);
});

test("season is exact: without a cutoff, 2026-01-01T00:00:00.000Z does not count for season 2025", () => {
  const games = [
    game({ id: "g-2025", series: "S1", map: "Lotus", at: "2025-12-31T23:59:59.000Z" }),
    game({ id: "g-2026", series: "S2", map: "Lotus", at: "2026-01-01T00:00:00.000Z" }),
  ];
  const rosters = [
    ...roster("g-2025", "10", FIVE_A),
    ...roster("g-2026", "10", FIVE_A),
  ];
  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  assert.deepEqual(res.games.map((g) => g.game_id), ["g-2025"]);
});

test("in_a_row stops at the first different five (newest first A, A, B, A -> in_a_row 2, games 4)", () => {
  const compB = [
    ["1", "ann", "Killjoy"],
    ["2", "bea", "Omen"],
    ["3", "cal", "Raze"],
    ["4", "dan", "Fade"],
    ["5", "eli", "Cypher"],
  ];
  const games = [
    game({ id: "g1", series: "S1", map: "Lotus", at: "2025-04-01T20:00:00.000Z" }),
    game({ id: "g2", series: "S2", map: "Lotus", at: "2025-05-01T20:00:00.000Z" }),
    game({ id: "g3", series: "S3", map: "Lotus", at: "2025-06-01T20:00:00.000Z" }),
    game({ id: "g4", series: "S4", map: "Lotus", at: "2025-07-01T20:00:00.000Z" }),
  ];
  const rosters = [
    ...roster("g1", "10", FIVE_A), // oldest: A
    ...roster("g2", "10", compB),  // B
    ...roster("g3", "10", FIVE_A), // A
    ...roster("g4", "10", FIVE_A), // newest: A
  ];
  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  const mf = mapFive(res.games, "lotus", latestLineup(res.games));
  assert.equal(mf.games, 4);
  assert.equal(mf.in_a_row, 2);
});

test("recent keeps at most the five newest games in order", () => {
  const games = Array.from({ length: 7 }, (_, i) =>
    game({
      id: `g${i + 1}`,
      series: `S${i + 1}`,
      map: "Lotus",
      at: `2025-0${i + 1}-01T20:00:00.000Z`,
    }),
  );
  const rosters = games.flatMap((g) => roster(g.game_id, "10", FIVE_A));
  const res = teamGames({ games, rosters, teamId: "10", season: 2025 });
  const mf = mapFive(res.games, "lotus", latestLineup(res.games));
  assert.equal(mf.games, 7);
  assert.deepEqual(
    mf.recent.map((g) => g.series_id),
    ["S7", "S6", "S5", "S4", "S3"],
  );
});

test("season: null keeps games from multiple years, newest first", () => {
  const games = [
    game({ id: "g-2024", series: "S1", map: "Lotus", at: "2024-11-15T20:00:00.000Z" }),
    game({ id: "g-2025", series: "S2", map: "Lotus", at: "2025-05-01T20:00:00.000Z" }),
    game({ id: "g-2026", series: "S3", map: "Lotus", at: "2026-02-10T20:00:00.000Z" }),
  ];
  const rosters = games.flatMap((g) => roster(g.game_id, "10", FIVE_A));
  const res = teamGames({ games, rosters, teamId: "10", season: null });
  assert.equal(res.left_out, 0);
  assert.deepEqual(
    res.games.map((g) => g.game_id),
    ["g-2026", "g-2025", "g-2024"],
  );
});
