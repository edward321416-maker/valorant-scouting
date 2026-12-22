// Synthetic checks for the aggregate producer. Run: node --test pipeline/reminders/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTeamAggregates, buildContext, CO_MIN_ROUNDS } from "./aggregate.mjs";

const T = "team1";
const callouts = { lotus: [{ name: "A Link", x: 0, y: 0 }, { name: "B Main", x: 1000, y: 1000 }] };
const mkRound = (g, n, side = "attacker", w = T) => ({ g, n, sides: { [T]: side, other: side === "attacker" ? "defender" : "attacker" }, w });

// One game, 6 rounds (1-4 attack, 5-6 defense). p1 (tejo) casts in rounds 1-3; p2 plays but never casts.
function input(over = {}) {
  const rounds = new Map([["g1", [1, 2, 3, 4].map((n) => mkRound("g1", n)).concat([5, 6].map((n) => mkRound("g1", n, "defender")))]]);
  const casts = new Map([
    [
      "g1",
      [
        // round, player, ability, slot, x, y, rel
        ["g1", 1, "p1", "salvo", "ABILITY_2", 0, 0, 5],
        ["g1", 1, "p1", "salvo", "ABILITY_2", 0, 0, 6], // second cast in the same round: casts 2, rounds 1
        ["g1", 2, "p1", "salvo", "ABILITY_2", 0, 0, 7],
        ["g1", 3, "p1", "salvo", "ABILITY_2", 1000, 1000, 45],
      ],
    ],
  ]);
  const roster = new Map([["g1", [{ player_id: "p1", character_name: "Tejo" }, { player_id: "p2", character_name: "Omen" }]]]);
  return { teamId: T, games: [{ game_id: "g1", map: "lotus" }], rounds, casts, roster, callouts, ...over };
}
const find = (file, pid, side) => file.maps[0].players.find((p) => p.player_id === pid && p.side === side);

test("total casts and distinct cast rounds are counted separately", () => {
  const { file } = buildTeamAggregates(input());
  const ab = find(file, "p1", "attack").abilities[0];
  assert.equal(ab.casts, 4);
  assert.equal(ab.rounds_with_cast, 3);
});

test("eligible rounds include rounds with no casts, per side, and players who never cast", () => {
  const { file } = buildTeamAggregates(input());
  assert.equal(find(file, "p1", "attack").eligible_rounds, 4);
  assert.equal(find(file, "p1", "defense").eligible_rounds, 2);
  assert.equal(find(file, "p1", "defense").abilities.length, 0);
  assert.equal(find(file, "p2", "attack").eligible_rounds, 4);
});

test("true joint counts: same area AND same window, distinct rounds, minimum applied", () => {
  const { file } = buildTeamAggregates(input());
  const ab = find(file, "p1", "attack").abilities[0];
  // A Link 0-20 s occurred in rounds 1 and 2 (3 casts); B Main 40-60 s only in round 3 (below the minimum).
  assert.deepEqual(ab.co, [["A Link", 0, 2, 1]]); // rounds 1 and 2, both from game g1
  assert.equal(CO_MIN_ROUNDS, 2);
  assert.deepEqual(ab.areas, [["A Link", 3, 2], ["B Main", 1, 1]]);
});

test("rounds without a winner or side are not eligible; the producer adds no round IDs", () => {
  const rounds = new Map([["g1", [mkRound("g1", 1), { g: "g1", n: 2, sides: { [T]: "attacker" }, w: null }, { g: "g1", n: 3, sides: {}, w: T }]]]);
  const { file } = buildTeamAggregates(input({ rounds }));
  assert.equal(find(file, "p2", "attack").eligible_rounds, 1);
  assert.ok(!JSON.stringify(file).includes("g1"));
});

test("impossible counts leave the player out instead of publishing a bad denominator", () => {
  const rounds = new Map([["g1", [mkRound("g1", 1)]]]);
  const casts = new Map([["g1", [["g1", 9, "p1", "salvo", "ABILITY_2", 0, 0, 5]]]]); // round 9 does not exist
  const { file, violations } = buildTeamAggregates(input({ rounds, casts }));
  assert.equal(violations.length, 0);
  assert.equal(find(file, "p1", "attack").abilities.length, 0);
});

test("unknown callout: counted in casts, listed in no area, no joint count", () => {
  const { file } = buildTeamAggregates(input({ callouts: { lotus: [] } }));
  const ab = find(file, "p1", "attack").abilities[0];
  assert.equal(ab.casts, 4);
  assert.deepEqual(ab.areas, []);
  assert.deepEqual(ab.co, []);
});

test("output is deterministic and carries counts only", () => {
  const a = JSON.stringify(buildTeamAggregates(input()).file);
  assert.equal(a, JSON.stringify(buildTeamAggregates(input()).file));
  assert.ok(!/"x"|"y"|position/.test(a));
});

const abilityName = (agent, slot, key) => `${agent}:${slot}:${key}`;

test("sides are verified against known values; unknown sides are skipped and counted, never defaulted to defense", () => {
  const rounds = new Map([["g1", [mkRound("g1", 1), mkRound("g1", 2, "spectator"), mkRound("g1", 3, "defender")]]]);
  const { file, stats } = buildTeamAggregates(input({ rounds, abilityName }));
  assert.equal(stats.unknownSideRounds, 1);
  assert.equal(find(file, "p2", "attack").eligible_rounds, 1);
  assert.equal(find(file, "p2", "defense").eligible_rounds, 1);
});

test("casts after 100 s are kept in totals but reported separately, windows unchanged", () => {
  const casts = new Map([["g1", [["g1", 1, "p1", "salvo", "ABILITY_2", 0, 0, 5], ["g1", 2, "p1", "salvo", "ABILITY_2", 0, 0, 120], ["g1", 2, "p1", "salvo", "ABILITY_2", 0, 0, 100]]]]);
  const ab = find(buildTeamAggregates(input({ casts, abilityName })).file, "p1", "attack").abilities[0];
  assert.equal(ab.casts, 3);
  assert.deepEqual(ab.outside_window, [2, 1]); // 2 casts in 1 round at or after 100 s
  assert.deepEqual(ab.co, []); // nothing is forced into a window
});

test("abilities carry the display name (same rule as the v2 snapshots) and the stable key", () => {
  const ab = find(buildTeamAggregates(input({ abilityName })).file, "p1", "attack").abilities[0];
  assert.equal(ab.key, "salvo");
  assert.equal(ab.name, "tejo:ABILITY_2:salvo");
});

test("joint counts also say in how many distinct games the pattern occurred", () => {
  const rounds = new Map([
    ["g1", [mkRound("g1", 1), mkRound("g1", 2)]],
    ["g2", [mkRound("g2", 1), mkRound("g2", 2)]],
  ]);
  const roster = new Map(["g1", "g2"].map((g) => [g, [{ player_id: "p1", character_name: "Tejo" }]]));
  const cast = (g, n) => [g, n, "p1", "salvo", "ABILITY_2", 0, 0, 5];
  const one = new Map([["g1", [cast("g1", 1), cast("g1", 2)]]]);
  const two = new Map([["g1", [cast("g1", 1)]], ["g2", [cast("g2", 1)]]]);
  const games = [{ game_id: "g1", map: "lotus" }, { game_id: "g2", map: "lotus" }];
  assert.deepEqual(find(buildTeamAggregates(input({ rounds, roster, games, casts: one, abilityName })).file, "p1", "attack").abilities[0].co, [["A Link", 0, 2, 1]]);
  assert.deepEqual(find(buildTeamAggregates(input({ rounds, roster, games, casts: two, abilityName })).file, "p1", "attack").abilities[0].co, [["A Link", 0, 2, 2]]);
});

// Tie at 2 rounds: four single-game setups (Z1-Z4) and Z5, seen in two games.
function manySetups() {
  const callouts = { lotus: ["Z1", "Z2", "Z3", "Z4", "Z5"].map((name, i) => ({ name, x: i * 1000, y: 0 })) };
  const rounds = new Map([
    ["g1", [1, 2, 3, 4, 5, 6, 7, 8].map((n) => mkRound("g1", n))],
    ["g2", [mkRound("g2", 1)]],
  ]);
  const cast = (g, n, z) => [g, n, "p1", "salvo", "ABILITY_2", z * 1000, 0, 5];
  const casts = new Map([
    ["g1", [cast("g1", 1, 0), cast("g1", 2, 0), cast("g1", 3, 1), cast("g1", 4, 1), cast("g1", 5, 2), cast("g1", 6, 2), cast("g1", 7, 3), cast("g1", 8, 3), cast("g1", 1, 4)]],
    ["g2", [cast("g2", 1, 4)]],
  ]);
  const roster = new Map([["g1", [{ player_id: "p1", character_name: "Tejo" }]], ["g2", [{ player_id: "p1", character_name: "Tejo" }]]]);
  return input({ games: [{ game_id: "g1", map: "lotus" }, { game_id: "g2", map: "lotus" }], rounds, casts, roster, callouts, abilityName });
}

test("every setup with 2+ rounds is kept while the file is small", () => {
  const { file } = buildTeamAggregates(manySetups());
  const ab = find(file, "p1", "attack").abilities[0];
  assert.equal(ab.co.length, 5);
  assert.equal(ab.co_dropped, 0);
  assert.deepEqual(ab.co[0].slice(0, 1), ["Z5"]); // two games sorts ahead of the single-game ties
});

test("over the size limit the list is capped, ordered by rounds, games, name, and the cut is recorded", () => {
  const { file } = buildTeamAggregates({ ...manySetups(), maxBytes: 10 });
  const ab = find(file, "p1", "attack").abilities[0];
  assert.equal(ab.co.length, 3);
  assert.equal(ab.co_dropped, 2);
  assert.deepEqual(ab.co.map((c) => c[0]), ["Z5", "Z1", "Z2"]);
});

const goodAsOf = () => ({
  schema: 1,
  target_series_id: "S",
  cutoff_utc: "2025-06-01T18:00:00.842Z",
  cutoff_source: "first_game_started_at",
  scope: { leagues: ["VCT Americas"], season: 2025 },
  included_series: 3,
  included_games: 8,
  fingerprint: "a".repeat(64),
});

test("a complete as_of is copied from asof.json; none gives null (full season)", () => {
  assert.deepEqual(buildTeamAggregates(input({ asOf: goodAsOf() })).file.as_of, goodAsOf());
  assert.equal(buildTeamAggregates(input()).file.as_of, null);
});

for (const [label, over] of [
  ["3 fields only", { included_series: undefined, included_games: undefined, scope: undefined, fingerprint: undefined, cutoff_source: undefined }],
  ["unknown field", { extra: 1 }],
  ["unknown scope field", { scope: { leagues: ["x"], season: 2025, z: 1 } }],
  ["0 series with games", { included_series: 0 }],
  ["fewer games than series", { included_series: 9 }],
  ["bad fingerprint", { fingerprint: "abc" }],
  ["bad cutoff", { cutoff_utc: "2025-06-01" }],
  ["bad source", { cutoff_source: "x" }],
  ["no leagues", { scope: { leagues: [], season: 2025 } }],
]) {
  test(`the builder refuses an incomplete or malformed asof.json: ${label}`, () => {
    const bad = { ...goodAsOf(), ...over };
    for (const k of Object.keys(bad)) if (bad[k] === undefined) delete bad[k];
    assert.throws(() => buildTeamAggregates(input({ asOf: bad })));
  });
}

test("ability keys are normalised like the reader does: ' Salvo ' and 'salvo' are one ability", () => {
  const casts = new Map([["g1", [["g1", 1, "p1", " Salvo ", "ABILITY_2", 0, 0, 5], ["g1", 2, "p1", "salvo", "ABILITY_2", 0, 0, 5]]]]);
  const abs = find(buildTeamAggregates(input({ casts, abilityName })).file, "p1", "attack").abilities;
  assert.equal(abs.length, 1);
  assert.equal(abs[0].key, "salvo");
  assert.equal(abs[0].casts, 2);
});

test("two different keys in one slot stay separate entries (the reader treats them as ambiguous)", () => {
  const casts = new Map([["g1", [["g1", 1, "p1", "salvo", "ABILITY_2", 0, 0, 5], ["g1", 2, "p1", "other", "ABILITY_2", 0, 0, 5]]]]);
  assert.equal(find(buildTeamAggregates(input({ casts, abilityName })).file, "p1", "attack").abilities.length, 2);
});

test("the top-3 area cut is recorded as areas_dropped", () => {
  const callouts = { lotus: ["Z1", "Z2", "Z3", "Z4"].map((name, i) => ({ name, x: i * 1000, y: 0 })) };
  const casts = new Map([["g1", [0, 1, 2, 3].map((z, i) => ["g1", i + 1, "p1", "salvo", "ABILITY_2", z * 1000, 0, 5])]]);
  const ab = find(buildTeamAggregates(input({ casts, callouts, abilityName })).file, "p1", "attack").abilities[0];
  assert.equal(ab.areas.length, 3);
  assert.equal(ab.areas_dropped, 1);
  assert.equal(find(buildTeamAggregates(input({ abilityName })).file, "p1", "attack").abilities[0].areas_dropped, 0);
});

// --- team context: last lineup and map pool ----------------------------------------------------------

const CUT = "2025-08-29T23:21:10.842Z";
function ctxInput(over = {}) {
  const series = new Map([
    ["A", { event: "Stage 2" }], ["B", { event: "Stage 2" }], ["C", { event: "Stage 1" }], ["F", { event: "Stage 2" }],
  ]);
  const game = (series_id, game_id, map, started_at) => ({ series_id, game_id, map, started_at });
  const games = [
    game("C", "c1", "fracture", "2025-04-20T18:00:00Z"), // older stage
    game("A", "a1", "haven", "2025-08-01T18:00:00Z"),
    game("A", "a2", "lotus", "2025-08-01T19:00:00Z"),
    game("B", "b1", "bind", "2025-08-20T18:00:00Z"), // team T is NOT in this one
    game("F", "f1", "ascent", "2025-08-30T18:00:00Z"), // after the cutoff: never counts
  ];
  const rosters = new Map([
    ["c1", [{ team_id: "T", player_id: "old" }, { team_id: "T", player_id: "p1" }]],
    ["a1", [{ team_id: "T", player_id: "p1" }, { team_id: "T", player_id: "p2" }, { team_id: "U", player_id: "u1" }]],
    ["a2", [{ team_id: "T", player_id: "p1" }, { team_id: "T", player_id: "p3" }]],
    ["b1", [{ team_id: "U", player_id: "u1" }]],
    ["f1", [{ team_id: "T", player_id: "future" }]],
  ]);
  return { teamId: "T", cutoffUtc: CUT, series, games, rosters, vetoes: new Map(), ...over };
}

test("context: the last lineup is the team's most recent series before the cutoff; a departed player is not in it", () => {
  const c = buildContext(ctxInput());
  assert.equal(c.last_series_id, "A");
  assert.deepEqual(c.last_lineup, ["p1", "p2", "p3"]);
  assert.ok(!c.last_lineup.includes("old"));
});

test("context: a future match never counts, for the lineup or the pool", () => {
  const c = buildContext(ctxInput());
  assert.ok(!c.last_lineup.includes("future"));
  assert.ok(!c.pool_maps.includes("ascent"));
});

test("context: the pool is the maps played or vetoed in the same stage before the cutoff", () => {
  const c = buildContext(ctxInput({ vetoes: new Map([["B", [{ map: "split" }]]]) }));
  assert.deepEqual(c.pool_maps, ["bind", "haven", "lotus", "split"]); // stage 1 fracture is out
  assert.equal(c.stage, "Stage 2");
});

test("context: a team with no match before the cutoff has no context", () => {
  assert.equal(buildContext(ctxInput({ teamId: "nobody" })), null);
});

test("the aggregate file carries team_context when one is given", () => {
  const team_context = { last_series_id: "A", last_lineup: ["p1"], pool_maps: ["lotus"], stage: "Stage 2" };
  assert.deepEqual(buildTeamAggregates(input({ teamContext: team_context })).file.team_context, team_context);
  assert.equal(buildTeamAggregates(input()).file.team_context, null);
});
