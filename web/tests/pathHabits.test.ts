import { test } from "node:test";
import assert from "node:assert/strict";
import type { Evidence, Habit } from "../src/prep/habit.ts";
import { habitId } from "../src/prep/noteSync.ts";
import type { MatchScenes, Recordings } from "../src/prep/scenes.ts";
import type { MatchPath } from "../src/path/matchPath.ts";
import { alsoSeen, clipLine, clipsOf, gameRows, habitsOn, readHabits } from "../src/path/habits.ts";

function makeEvidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    series_id: "801001",
    date: "2031-08-25T21:00:00.000Z",
    opponent: "Grey Owls (1)",
    game_number: 1,
    rounds: [4, 14],
    eligible_rounds: 8,
    ...overrides,
  };
}

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    player: { id: "971", name: "ash" },
    agent: "raze",
    map: "lotus",
    side: "attack",
    ability: { key: "paint-shells", slot: "E", name: "Paint Shells" },
    area: "A Main",
    window: { index: 0, label: "0-20s" },
    rounds_seen: 6,
    eligible_rounds: 12,
    rate: 0.5,
    games: 2,
    last_seen: "2031-08-25T21:00:00.000Z",
    kind: "own",
    league: { rate: 0.05, players: 8 },
    others: { games: 10, used: 1 },
    evidence: [makeEvidence()],
    spot: { u: 0.4, v: 0.6 },
    ...overrides,
  };
}

function makePath(habits: string[], gone: { id: string; name: string; last_played: string }[] = []): MatchPath {
  return {
    schema_version: 1,
    kind: "match_path",
    target_series_id: "900001",
    team_id: "97",
    as_of: {},
    lineup: null,
    maps: {
      lotus: {
        games: 3,
        in_a_row: 2,
        recent: [
          {
            date: "2031-08-25T21:00:00.000Z",
            series_id: "801001",
            game_number: 1,
            opponent: "Grey Owls",
            five: [
              { id: "971", name: "ash", agent: "raze" },
              { id: "972", name: "Birch", agent: "fade" },
              { id: "973", name: "cedar", agent: "omen" },
              { id: "974", name: "elm", agent: "vyse" },
              { id: "975", name: "gum", agent: "viper" },
            ],
          },
        ],
        gone,
        habits,
      },
    },
    crowd: {},
  };
}

test("readHabits validates kind, target_series_id, and required fields without checking schema_version", () => {
  const valid = makeHabit();
  const setupWindow = makeHabit({ window: { index: 4, label: "setup" } });
  const noSpot = makeHabit({ spot: null });
  const withPoints = makeHabit({ spot: { u: 0.4, v: 0.6, near: 1, points: [[0.4, 0.6], [0, 1]] } });
  const wrap = (candidates: unknown) => ({
    kind: "reminder_candidates",
    schema_version: 99,
    as_of: { target_series_id: "900001" },
    candidates,
  });

  assert.deepEqual(readHabits(wrap([valid, setupWindow, noSpot]), "900001"), [valid, setupWindow, noSpot]);
  assert.deepEqual(readHabits(wrap([withPoints]), "900001"), [withPoints]);
  assert.deepEqual(readHabits(wrap([valid]), "900002"), []);
  assert.deepEqual(readHabits({ ...wrap([valid]), kind: "other" }, "900001"), []);
  assert.deepEqual(readHabits({ kind: "reminder_candidates", as_of: { target_series_id: "900001" } }, "900001"), []);
  assert.deepEqual(readHabits(wrap({}), "900001"), []);
  assert.deepEqual(readHabits(null, "900001"), []);

  const broken: [string, unknown][] = [
    ["empty player.id", { ...valid, player: { id: "", name: "ash" } }],
    ["empty player.name", { ...valid, player: { id: "971", name: "" } }],
    ["empty agent", { ...valid, agent: "" }],
    ["empty map", { ...valid, map: "" }],
    ["bad side", { ...valid, side: "both" }],
    ["empty ability.key", { ...valid, ability: { key: "", slot: "E", name: "Paint Shells" } }],
    ["empty ability.name", { ...valid, ability: { key: "paint-shells", slot: "E", name: "" } }],
    ["empty area", { ...valid, area: "" }],
    ["window.index -1", { ...valid, window: { index: -1, label: "bad" } }],
    ["window.index 5", { ...valid, window: { index: 5, label: "late" } }],
    ["negative rounds_seen", { ...valid, rounds_seen: -1 }],
    ["negative eligible_rounds", { ...valid, eligible_rounds: -1 }],
    ["missing rate", { ...valid, rate: undefined }],
    ["missing evidence", { ...valid, evidence: undefined }],
    ["spot without u", { ...valid, spot: { v: 0.6 } }],
    ["spot without v", { ...valid, spot: { u: 0.4 } }],
    ["points without near", { ...valid, spot: { ...valid.spot, points: [[0.4, 0.6]] } }],
    ["near without points", { ...valid, spot: { ...valid.spot, near: 1 } }],
    ...[
      { near: 1, points: [] },
      { near: 1, points: [[0.4, 0.6, 0.2]] },
      { near: 1, points: [[0.4]] },
      { near: 1, points: [[0.4, -0.1]] },
      { near: 1, points: [[1.1, 0.6]] },
      { near: 1, points: [[NaN, 0.6]] },
      { near: 1, points: [[0.4, Infinity]] },
      { near: 1, points: [["0.4", 0.6]] },
      { near: 0, points: [[0.4, 0.6]] },
      { near: 2, points: [[0.4, 0.6]] },
      { near: 1.5, points: [[0.4, 0.6], [0.5, 0.6]] },
    ].map((details): [string, unknown] => ["invalid spot details", { ...valid, spot: { ...valid.spot, ...details } }]),
  ];
  for (const [label, bad] of broken) {
    assert.deepEqual(readHabits(wrap([bad, valid]), "900001"), [valid], label);
  }
});

test("habitsOn follows match_path order, deduplicates per player, and skips gone, spotless and missing keys", () => {
  const h1a = makeHabit({ player: { id: "971", name: "ash" }, ability: { key: "paint-shells", slot: "E", name: "Paint Shells" } });
  const h1b = makeHabit({ player: { id: "971", name: "ash" }, ability: { key: "boom-bot", slot: "C", name: "Boom Bot" } });
  const h2 = makeHabit({ player: { id: "972", name: "Birch" }, agent: "fade", ability: { key: "haunt", slot: "E", name: "Haunt" } });
  const h3NoSpot = makeHabit({ player: { id: "973", name: "cedar" }, agent: "omen", spot: null });
  const h5Gone = makeHabit({ player: { id: "975", name: "gum" }, agent: "viper" });

  const path = makePath(
    ["missing|lotus|attack|x|A|0", habitId(h5Gone), habitId(h3NoSpot), habitId(h2), habitId(h1a), habitId(h1b)],
    [{ id: "975", name: "gum", last_played: "2031-04-20T21:00:00.000Z" }],
  );
  const res = habitsOn("lotus", path, [h1a, h1b, h2, h3NoSpot, h5Gone]);
  assert.deepEqual(
    res.map((h) => h.player.id),
    ["972", "971"],
  );
  assert.equal(res[1].ability.key, "paint-shells");
  assert.deepEqual(habitsOn("ascent", path, [h1a]), []);
  assert.deepEqual(habitsOn("lotus", null, [h1a]), []);
});

test("alsoSeen picks the highest-rate extra habit per active player with same agent in five order, keeping input order on ties", () => {
  const h1Main = makeHabit({ player: { id: "971", name: "ash" }, agent: "raze", rate: 0.7 });
  const h1ExtraLow = makeHabit({
    player: { id: "971", name: "ash" },
    agent: "raze",
    ability: { key: "boom-bot", slot: "C", name: "Boom Bot" },
    rate: 0.4,
  });
  const h1ExtraHigh = makeHabit({
    player: { id: "971", name: "ash" },
    agent: "raze",
    ability: { key: "blast-pack", slot: "Q", name: "Blast Pack" },
    rate: 0.6,
  });
  const h2TieFirst = makeHabit({
    player: { id: "972", name: "Birch" },
    agent: "Fade",
    ability: { key: "haunt", slot: "E", name: "Haunt" },
    rate: 0.5,
  });
  const h2TieSecond = makeHabit({
    player: { id: "972", name: "Birch" },
    agent: "fade",
    ability: { key: "prowler", slot: "C", name: "Prowler" },
    rate: 0.5,
  });
  const h3WrongAgent = makeHabit({ player: { id: "973", name: "cedar" }, agent: "astra", rate: 0.9 });
  const h1OtherMap = makeHabit({
    player: { id: "971", name: "ash" },
    agent: "raze",
    map: "ascent",
    ability: { key: "showstopper", slot: "X", name: "Showstopper" },
    rate: 0.95,
  });
  const h5Gone = makeHabit({ player: { id: "975", name: "gum" }, agent: "viper", rate: 0.8 });
  const h6OlderGame = makeHabit({ player: { id: "976", name: "oak" }, agent: "sova", rate: 0.9 });

  const path = makePath([habitId(h1Main)], [{ id: "975", name: "gum", last_played: "2031-04-20T21:00:00.000Z" }]);
  path.maps.lotus.recent.push({
    date: "2031-08-10T21:00:00.000Z",
    series_id: "801000",
    game_number: 1,
    opponent: "Blue Herons",
    five: [
      { id: "976", name: "oak", agent: "sova" },
      { id: "972", name: "Birch", agent: "fade" },
      { id: "973", name: "cedar", agent: "omen" },
      { id: "974", name: "elm", agent: "vyse" },
      { id: "975", name: "gum", agent: "viper" },
    ],
  });
  const input = Object.freeze([h1Main, h1ExtraLow, h1ExtraHigh, h1OtherMap, h2TieFirst, h2TieSecond, h3WrongAgent, h5Gone, h6OlderGame]);
  const res = alsoSeen("lotus", path, input);
  assert.deepEqual(
    res.map((h) => [h.player.id, h.ability.key]),
    [
      ["971", "blast-pack"],
      ["972", "haunt"],
    ],
  );

  const emptyRecent = makePath([]);
  emptyRecent.maps.lotus.recent = [];
  assert.deepEqual(alsoSeen("lotus", emptyRecent, input), []);
});

test("clipsOf orders newest game first then round, applies setup lead and recording fixes, skips unrecorded games, and formats clipLine", () => {
  const older = makeEvidence({
    series_id: "801001",
    date: "2031-08-10T21:00:00.000Z",
    opponent: "Teal Otters Esports",
    game_number: 2,
    rounds: [14, 3],
    team: { id: "99", name: "Gold Toads (1)" },
  });
  const newer = makeEvidence({
    series_id: "801002",
    date: "2031-08-25T21:00:00.000Z",
    opponent: "Grey Owls",
    game_number: 1,
    rounds: [7],
    team: { id: "100", name: null },
  });
  const unrecorded = makeEvidence({
    series_id: "801003",
    date: "2031-08-26T21:00:00.000Z",
    opponent: "Night Cats",
    game_number: 1,
    rounds: [5],
  });

  // Setup habit (window.index = 4): 3s lead instead of 5s.
  const setupHabit = makeHabit({ window: { index: 4, label: "setup" }, evidence: [older, newer, unrecorded] });
  const scenes: MatchScenes = {
    series: {},
    habits: {
      [habitId(setupHabit)]: [
        { series: "801001", game: 2, round: 14, t: 100 },
        { series: "801001", game: 2, round: 3, t: 50 },
        { series: "801002", game: 1, round: 7, t: 80 },
        { series: "801003", game: 1, round: 5, t: 40 },
        { series: "801002", game: 2, round: 1, t: 20 }, // game not in evidence
      ],
    },
  };
  const recs: Recordings = {
    "801001": {
      video_id: "aaaaaaaaaaa",
      title: "Match 1",
      channel: "VCT",
      first_round_s: 1000,
      fixes: [{ game: 2, from_round: 10, add_s: -15.5 }],
    },
    "801002": { video_id: "bbbbbbbbbbb", title: "Match 2", channel: "VCT", first_round_s: 2000, fixes: [] },
  };

  const clips = clipsOf(setupHabit, scenes, recs);
  // clipsOf must not mutate the order of h.evidence.
  assert.deepEqual(
    setupHabit.evidence.map((e) => e.series_id),
    ["801001", "801002", "801003"],
  );
  assert.deepEqual(clips, [
    { id: "801002-1-7", video: "bbbbbbbbbbb", start: 2077, end: 2090, round: 7, opponent: "Grey Owls", team: "another team" },
    { id: "801001-2-3", video: "aaaaaaaaaaa", start: 1047, end: 1060, round: 3, opponent: "Teal Otters", team: "Gold Toads" },
    { id: "801001-2-14", video: "aaaaaaaaaaa", start: 1081.5, end: 1094.5, round: 14, opponent: "Teal Otters", team: "Gold Toads" },
  ]);
  assert.equal(clipLine(clips[0]), "vs Grey Owls, round 7, played for another team");
  assert.equal(clipLine(clips[1]), "vs Teal Otters, round 3, played for Gold Toads");
  assert.equal(clipLine({ ...clips[0], team: null }), "vs Grey Owls, round 7");

  // Non-setup habit (window.index = 0): 5s lead instead of 3s.
  const castHabit = makeHabit({ window: { index: 0, label: "0-20s" }, evidence: [newer] });
  const castScenes: MatchScenes = {
    series: {},
    habits: { [habitId(castHabit)]: [{ series: "801002", game: 1, round: 7, t: 80 }] },
  };
  const castClips = clipsOf(castHabit, castScenes, recs);
  assert.equal(castClips[0].start, 2075);
  assert.equal(castClips[0].end, 2088);
});

test("gameRows keeps the newest five of seven games without mutating input", () => {
  const evs: Evidence[] = Array.from({ length: 7 }, (_, i) =>
    makeEvidence({
      series_id: `80100${i + 1}`,
      date: `2031-08-0${i + 1}T21:00:00.000Z`,
      opponent: i === 6 ? "White Storks (1)" : `Team ${i + 1}`,
      game_number: 1,
      rounds: [2, 5],
      eligible_rounds: 6,
      ...(i === 5 ? { team: { id: "50", name: "Green Moths eSports" } } : {}),
      ...(i === 4 ? { team: { id: "51", name: null } } : {}),
    }),
  );
  const frozenEv = Object.freeze([...evs]);
  const habit = makeHabit({ evidence: frozenEv as Evidence[] });
  const { rows, games } = gameRows(habit, [
    { id: "801007-1-5", video: "aaaaaaaaaaa", start: 10, end: 23, round: 5, opponent: "White Storks", team: null },
  ]);
  assert.equal(games, 7);
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r) => r.key),
    ["801007-1", "801006-1", "801005-1", "801004-1", "801003-1"],
  );
  assert.deepEqual(rows[0], {
    key: "801007-1",
    opponent: "White Storks",
    team: null,
    rounds: [
      { round: 2, clip: null },
      { round: 5, clip: "801007-1-5" },
    ],
    empty: 4,
    count: "2 of 6",
  });
  assert.equal(rows[1].team, "Green Moths");
  assert.equal(rows[2].team, "another team");
  // Input array stayed in its original oldest-first order.
  assert.equal(habit.evidence[0].series_id, "801001");
});
