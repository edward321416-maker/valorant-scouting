// Pure team_path.mjs tests (invented data only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { nearestArea } from "../reminders/areas.mjs";
import { knownGames } from "../reminders/candidates.mjs";
import { habitKey } from "../reminders/scenes.mjs";
import { OWN_TEAMS, TEAM_PATH_KIND, TEAM_PATH_SCHEMA_VERSION, finishTeamPath, planTeamPath } from "./team_path.mjs";

const CALLOUTS = {
  lotus: [
    { name: "A Lobby", x: 0, y: 0 },
    { name: "A Site", x: 0, y: 300 },
    { name: "B Site", x: 500, y: 300 },
    { name: "C Lobby", x: 1000, y: 0 },
    { name: "C Site", x: 1000, y: 300 },
  ],
};
const toUV = (map, x, y) => (map === "lotus" ? [y / 1000, x / 1000] : null);
const abilityName = (_agent, _slot, key) => `Name:${key}`;

const K_OWN = "snake-bite|GRENADE|A Lobby|0";
const K_COMMON = "poison-cloud|ABILITY_1|A Lobby|0";
const K_OLD_AGENT = "dark-cover|ABILITY_2|A Lobby|0";

const gameRow = (id, series, map, at, t1 = "10", t1Name = "Red", t2 = "20", t2Name = "Blue") => ({
  title: "val",
  game_id: id,
  series_id: series,
  game_number: "1",
  map,
  started_at: at,
  team1_id: t1,
  team1_name: t1Name,
  team2_id: t2,
  team2_name: t2Name,
  session_valid: "True",
});

const rosterRows = (gid, tid, players) =>
  players.map(([id, name, agent]) => ({
    title: "val",
    game_id: gid,
    team_id: tid,
    player_id: id,
    player_name: name,
    character_name: agent,
    participation_status: "active",
  }));

const pl = (player_id, team_id, agent, side, combos, detail) => ({
  player_id,
  team_id,
  agent,
  side,
  elig: 10,
  combos,
  detail,
});

// 8 other-team players on viper/lotus/attack: none use K_OWN (so K_OWN is "own"), all 8 use K_COMMON (so K_COMMON is "common").
const crowdPlayers = () =>
  Array.from({ length: 8 }, (_, i) =>
    pl(
      `o${i}`,
      i % 2 ? "20" : "30",
      "viper",
      "attack",
      { [K_COMMON]: 6 },
      { [K_COMMON]: { rounds: [1, 2, 3, 4, 5, 6], at: [] } },
    ),
  );

function makeTinyFixture() {
  // Team 10 plays 3 Lotus games with [1,2,3,4,6] (fay) in s1..s3, then 1 Haven game in s4 with [1,2,3,4,5] (eli replaces fay).
  // Player 1 plays Viper on Lotus with two repeated habits: K_OWN (stands out) and K_COMMON (does not stand out).
  // Player 1 also had a repeated habit on Omen (K_OLD_AGENT) on Lotus earlier, which is an old agent (not Viper in newest Lotus five).
  // Player 6 (fay) had a repeated habit on Cypher on Lotus, then left the team before s4.
  // Team 20's player o0 also has a repeated habit on Lotus, which must never appear for Team 10.
  const fiveOld = [
    ["1", "ann", "Viper"],
    ["2", "bea", "Omen"],
    ["3", "cal", "Raze"],
    ["4", "dan", "Fade"],
    ["6", "fay", "Cypher"],
  ];
  const fiveNew = [
    ["1", "ann", "Viper"],
    ["2", "bea", "Omen"],
    ["3", "cal", "Raze"],
    ["4", "dan", "Fade"],
    ["5", "eli", "Cypher"],
  ];

  const dates = [
    "2025-02-01T18:00:00.000Z",
    "2025-03-01T18:00:00.000Z",
    "2025-04-01T18:00:00.000Z",
    "2025-08-16T20:00:00.000Z",
  ];
  const games = [
    gameRow("g1", "s1", "lotus", dates[0]),
    gameRow("g2", "s2", "lotus", dates[1]),
    gameRow("g3", "s3", "lotus", dates[2]),
    gameRow("g4", "s4", "haven", dates[3], "10", "Red", "30", "Green"),
  ];
  const rosters = [
    ...rosterRows("g1", "10", fiveOld),
    ...rosterRows("g2", "10", fiveOld),
    ...rosterRows("g3", "10", fiveOld),
    ...rosterRows("g4", "10", fiveNew),
  ];

  const lotusSeries = [0, 1, 2].map((i) => ({
    id: `s${i + 1}`,
    event: "VCT Americas - Stage 1",
    vetoes: [],
    games: [
      {
        game_id: `g${i + 1}`,
        game_number: 1,
        map: "lotus",
        started_at: dates[i],
        teams: { "10": "Red", "20": "Blue" },
        players: [
          pl(
            "1",
            "10",
            "viper",
            "attack",
            { [K_OWN]: 6, [K_COMMON]: 5 },
            {
              [K_OWN]: { rounds: [1, 2, 3, 4, 5, 6], at: Array.from({ length: 6 }, () => [0, 0]) },
              [K_COMMON]: { rounds: [1, 2, 3, 4, 5], at: Array.from({ length: 5 }, () => [0, 0]) },
            },
          ),
          // Old agent habit on Lotus for player 1 (omen instead of viper)
          pl(
            "1",
            "10",
            "omen",
            "attack",
            { [K_OLD_AGENT]: 6 },
            { [K_OLD_AGENT]: { rounds: [1, 2, 3, 4, 5, 6], at: Array.from({ length: 6 }, () => [0, 0]) } },
          ),
          // Departed player 6 habit on Lotus
          pl(
            "6",
            "10",
            "cypher",
            "defense",
            { "trapwire|ABILITY_1|A Lobby|0": 6 },
            { "trapwire|ABILITY_1|A Lobby|0": { rounds: [1, 2, 3, 4, 5, 6], at: Array.from({ length: 6 }, () => [0, 0]) } },
          ),
          ...crowdPlayers(),
        ],
      },
    ],
  }));

  const havenSeries = {
    id: "s4",
    event: "VCT Americas - Stage 2",
    vetoes: [],
    games: [
      {
        game_id: "g4",
        game_number: 1,
        map: "haven",
        started_at: dates[3],
        teams: { "10": "Red", "30": "Green" },
        players: fiveNew.map(([id, , agent]) => pl(id, "10", agent.toLowerCase(), "attack", {}, {})),
      },
    ],
  };

  const known = knownGames([...lotusSeries, havenSeries], null);
  const names = { "1": "ann", "2": "bea", "3": "cal", "4": "dan", "5": "eli", "6": "fay", o0: "other0" };
  return { games, rosters, known, names, dates };
}

test("planTeamPath and finishTeamPath build the full team_path file with unplayed map, old agent, non-standing-out row, and gone player", () => {
  const { games, rosters, known, names, dates } = makeTinyFixture();
  const plan = planTeamPath({
    team: { team_id: "10", current_maps: ["lotus", "bind"] },
    known,
    games,
    rosters,
    names,
    abilityName,
    toUV,
  });

  assert.equal(plan.team_id, "10");
  assert.equal(plan.from, dates[0]);
  assert.equal(plan.to, dates[3]);
  assert.equal(plan.left_out, 0);

  // Lotus: K_OWN is in both chosen and habits; K_COMMON is in habits only; K_OLD_AGENT (old agent), fay (gone), o0 (other team) are in neither.
  const ownKey = "1|lotus|attack|snake-bite|A Lobby|0";
  const commonKey = "1|lotus|attack|poison-cloud|A Lobby|0";
  assert.deepEqual(plan.chosen.map(habitKey), [ownKey]);
  assert.deepEqual(plan.habits.map(habitKey), [ownKey, commonKey]);
  assert.ok(plan.habits.every((h) => ["1", "2", "3", "4", "5"].includes(h.player.id)));

  // Unplayed map "bind" has games: 0 and no habits.
  assert.deepEqual(plan.maps.bind, { games: 0, in_a_row: 0, recent: [], gone: [], habits: [] });

  // Gone player fay appears in lotus.gone with last_played = dates[2].
  assert.deepEqual(plan.maps.lotus.gone, [{ id: "6", name: "fay", last_played: dates[2] }]);
  assert.deepEqual(plan.maps.lotus.habits, [ownKey]);

  // Finish with round starts and scene data for s1 round 1 only (other rounds missing -> still placed for r1).
  const baseFe = 1_700_000_000_000;
  const series = {
    s1: {
      games: [{ game_id: "g1", game_number: 1, map: "lotus" }],
      rounds: [{ g: "g1", n: 1, fe: baseFe }],
      casts: [["g1", 1, "1", "snake-bite", "GRENADE", 0, 0, 5.2]],
    },
  };
  const rounds = {
    s1: new Map([
      [
        "g1:1",
        {
          teams: [
            {
              id: "10",
              side: "attacker",
              players: [
                { id: "1", x: 0, y: 0 },
                { id: "2", x: 1000, y: 0 },
                { id: "3", x: 1000, y: 10 },
                { id: "4", x: 500, y: 300 },
                { id: "6", x: 1000, y: 300 },
              ],
            },
          ],
          plant: { x: 1000, y: 300 },
        },
      ],
    ]),
  };

  const { file, stats } = finishTeamPath(plan, { series, rounds, callouts: CALLOUTS, areaAt: { lotus: nearestArea(CALLOUTS.lotus) }, toUV });
  assert.equal(file.schema_version, TEAM_PATH_SCHEMA_VERSION);
  assert.equal(file.kind, TEAM_PATH_KIND);
  assert.equal(file.team_id, "10");
  assert.equal(file.from, dates[0]);
  assert.equal(file.to, dates[3]);
  assert.deepEqual(file.lineup, {
    date: dates[3],
    players: [
      { id: "1", name: "ann" },
      { id: "2", name: "bea" },
      { id: "3", name: "cal" },
      { id: "4", name: "dan" },
      { id: "5", name: "eli" },
    ],
  });
  assert.deepEqual(file.crowd[ownKey], {
    rounds: 1,
    group: "alone",
    n: 1,
    any: 0,
    spike: { A: 0, B: 0, C: 1, none: 0, unknown: 0 },
    example: {
      series_id: "s1",
      game_number: 1,
      round: 1,
      mates: [
        [0, 1],
        [0.01, 1],
        [0.3, 0.5],
        [0.3, 1],
      ],
    },
  });
  assert.equal(Object.hasOwn(file.crowd, commonKey), false);
  assert.deepEqual(file.scenes, {
    series: { s1: { maps: [{ game: 1, map: "lotus", rounds: 1, t: 0 }] } },
    habits: { [ownKey]: [{ series: "s1", game: 1, round: 1, t: 5.2 }] },
  });
  assert.deepEqual(stats, { habits: 1, noPlaced: 0, scenes: 1 });
});

test("OWN_TEAMS throws in planTeamPath", () => {
  assert.deepEqual([...OWN_TEAMS].sort(), ["3429", "79"]);
  const { games, rosters, known, names } = makeTinyFixture();
  for (const id of ["79", "3429"]) {
    assert.throws(
      () => planTeamPath({ team: { team_id: id, current_maps: ["lotus"] }, known, games, rosters, names, abilityName, toUV }),
      /own team/i,
    );
  }
});
