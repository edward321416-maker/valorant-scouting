// The team list (index.json, schema 4): its rules with invented rows, and that the committed index agrees with the
// committed team files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex, currentMaps, eventsOf, indexEntry, indexText, lastEvents, lastLineup, playedRows, validGames } from "../team_index.mjs";

const g = (id, t1, t2, at, n = "1", valid = "True", extra = {}) => ({ title: "val", game_id: id, game_number: n, team1_id: t1, team2_id: t2, started_at: at, session_valid: valid, ...extra });
const r = (game, team, player, status = "active", name = `n-${player}`) => ({ title: "val", game_id: game, team_id: team, player_id: player, player_name: name, participation_status: status });
const five = (game, team, ids) => ids.map((p) => r(game, team, p));

test("valid games and played rows: other titles, invalid sessions and inactive players are left out", () => {
  const games = validGames([g("a", "T", "U", "2025-01-01"), g("b", "T", "U", "2025-01-02", "1", "False"), { ...g("c", "T", "U", "2025-01-03"), title: "lol" }]);
  assert.deepEqual(games.map((x) => x.game_id), ["a"]);
  const rows = playedRows([r("a", "T", "1"), r("a", "T", "2", "inactive"), r("b", "T", "3"), { ...r("a", "T", "4"), title: "lol" }], new Map(games.map((x) => [x.game_id, x])));
  assert.deepEqual(rows.map((x) => x.player_id), ["1"]);
});

test("last lineup: the latest game by time, then game number, and the maps those five played together", () => {
  const games = [g("g1", "T", "U", "2025-03-01T10:00:00Z"), g("g2", "U", "T", "2025-03-02T10:00:00Z", "1"), g("g3", "T", "U", "2025-03-02T10:00:00Z", "2"), g("g4", "T", "V", "2025-02-01T10:00:00Z")];
  const rows = [
    ...five("g1", "T", ["a", "b", "c", "d", "e"]),
    ...five("g2", "T", ["a", "b", "c", "d", "x"]),
    ...five("g3", "T", ["e", "d", "c", "b"]),
    r("g3", "T", "a", "active", "a-renamed"),
    ...five("g4", "T", ["a", "b", "c", "d", "e"]),
    ...five("g3", "U", ["u1", "u2", "u3", "u4", "u5"]),
  ];
  assert.deepEqual(lastLineup("T", games, rows), { date: "2025-03-02", player_ids: ["e", "d", "c", "b", "a"], names: ["n-e", "n-d", "n-c", "n-b", "a-renamed"], n_games: 3 });
  assert.deepEqual(lastLineup("U", games, rows), { date: "2025-03-02", player_ids: ["u1", "u2", "u3", "u4", "u5"], names: ["n-u1", "n-u2", "n-u3", "n-u4", "n-u5"], n_games: 1 });
  assert.equal(lastLineup("V", games, rows), null, "a team without players in any game has no lineup");
});

test("game number 10 comes after game number 9 on the same start time", () => {
  const games = [g("g9", "T", "U", "2025-03-02T10:00:00Z", "9"), g("g10", "T", "U", "2025-03-02T10:00:00Z", "10")];
  const rows = [...five("g9", "T", ["a", "b", "c", "d", "e"]), ...five("g10", "T", ["a", "b", "c", "d", "z"])];
  assert.deepEqual(lastLineup("T", games, rows).player_ids, ["a", "b", "c", "d", "z"]);
});

const map = (name, n, w, atk, def, pis) => ({
  map: name,
  n_games: n,
  n_wins: w,
  rounds: { attack: { played: atk[1], won: atk[0] }, defense: { played: def[1], won: def[0] } },
  pistol: { played: pis[1], won: pis[0] },
});
const report = (id, category, nGames, maps) => ({
  team_id: id,
  name: `Team ${id}`,
  category,
  leagues: [category],
  n_games: nGames,
  date_range: { from: "2025-01-02", to: "2025-08-30" },
  maps,
});

test("index entry: sums over the maps, the maps in the file's order, the old fields as before", () => {
  const e = indexEntry(report("7", "VCT Americas", 5, [map("lotus", 3, 2, [20, 36], [18, 30], [4, 6]), map("bind", 2, 0, [8, 24], [9, 20], [1, 4])]), null, ["bind", "lotus"]);
  assert.deepEqual(e, {
    team_id: "7",
    name: "Team 7",
    category: "VCT Americas",
    leagues: ["VCT Americas"],
    n_games: 5,
    n_wins: 2,
    top_maps: ["lotus", "bind"],
    last_played: "2025-08-30",
    first_played: "2025-01-02",
    rounds: { attack: { played: 60, won: 28 }, defense: { played: 50, won: 27 } },
    pistol: { played: 10, won: 5 },
    maps: [
      { map: "lotus", n_games: 3, n_wins: 2, rounds: { played: 66, won: 38 } },
      { map: "bind", n_games: 2, n_wins: 0, rounds: { played: 44, won: 17 } },
    ],
    lineup: null,
    current_maps: ["bind", "lotus"],
  });
});

test("index: schema 4, leagues in their order, most maps first, and the text reads back", () => {
  const e = (id, c, n) => indexEntry(report(id, c, n, [map("lotus", n, 1, [1, 2], [1, 2], [1, 2])]), null, ["lotus"]);
  const last = new Map([
    ["Game Changers NA", { event: "Game Changers NA - Stage 2", last_played: "2025-09-01", maps: ["haven", "lotus"] }],
    ["VCT Americas", { event: "VCT Americas - Stage 2", last_played: "2025-08-30", maps: ["bind", "lotus"] }],
    ["Masters Toronto", { event: "Masters Toronto", last_played: "2025-06-20", maps: ["ascent"] }],
  ]);
  const idx = buildIndex([e("1", "Game Changers NA", 4), e("2", "VCT Americas", 3), e("3", "VCT Americas", 9)], "2026-12-24T00:00:00Z", last);
  assert.equal(idx.schema_version, 4);
  assert.deepEqual(idx.categories, ["VCT Americas", "Game Changers NA"]);
  assert.deepEqual(idx.leagues, [
    { category: "VCT Americas", event: "VCT Americas - Stage 2", last_played: "2025-08-30", maps: ["bind", "lotus"] },
    { category: "Game Changers NA", event: "Game Changers NA - Stage 2", last_played: "2025-09-01", maps: ["haven", "lotus"] },
  ]);
  assert.deepEqual(idx.teams.map((t) => t.team_id), ["3", "2", "1"]);
  assert.deepEqual(JSON.parse(indexText(idx)), idx);
});

test("eventsOf and lastEvents: latest event per league, other leagues do not interfere, tie goes to first event name", () => {
  const raw = [
    g("g1", "T1", "T2", "2025-03-01T10:00:00Z", "1", "True", { series_id: "s1", map: "Lotus" }),
    g("g2", "T1", "T2", "2025-03-02T10:00:00Z", "1", "True", { series_id: "s2", map: "Ascent" }),
    g("g3", "T3", "T4", "2025-08-01T10:00:00Z", "1", "True", { series_id: "s3", map: "Haven" }),
    g("g4", "T3", "T4", "2025-08-01T10:00:00Z", "1", "True", { series_id: "s4", map: "Bind" }),
    g("g5", "T5", "T6", "2025-10-01T10:00:00Z", "1", "True", { series_id: "s5", map: "Split" }),
    g("g6", "T1", "T2", "2025-11-01T10:00:00Z", "1", "False", { series_id: "s6", map: "Fracture" }),
    g("g7", "T1", "T2", "2025-09-01T10:00:00Z", "1", "True", { series_id: "s_unknown", map: "Pearl" }),
  ];
  const eventMap = {
    s1: "VCT Americas - Stage 1",
    s2: "VCT Americas - Stage 2",
    s3: "Game Changers NA - Stage 2 B",
    s4: "Game Changers NA - Stage 2 A",
    s5: "Masters Toronto",
    s6: "VCT Americas - Stage 2",
  };
  const games = validGames(raw);
  const events = eventsOf(games, (sid) => eventMap[sid]);
  assert.equal(events.has(undefined), false);
  assert.deepEqual(events.get("VCT Americas - Stage 2"), {
    league: "VCT Americas",
    last: "2025-03-02T10:00:00Z",
    maps: ["ascent"], // Fracture from invalid g6 does not count
  });
  const last = lastEvents(events);
  assert.deepEqual(last.get("VCT Americas"), { event: "VCT Americas - Stage 2", last_played: "2025-03-02", maps: ["ascent"] });
  // Masters Toronto (2025-10-01) is later, but belongs to another league and does not affect VCT Americas or GC NA.
  assert.deepEqual(last.get("Masters Toronto"), { event: "Masters Toronto", last_played: "2025-10-01", maps: ["split"] });
  // Same timestamp on s3 and s4: "Stage 2 A" sorts before "Stage 2 B".
  assert.deepEqual(last.get("Game Changers NA"), { event: "Game Changers NA - Stage 2 A", last_played: "2025-08-01", maps: ["bind"] });
});

test("currentMaps: older team event adds only played maps of its league's latest event; invalid games excluded; game 10 after 9", () => {
  const raw = [
    // Team T played in Stage 1 (lotus, bind) and also played haven once in an older kickoff, never played sunset.
    g("g0", "T", "U", "2025-01-10T10:00:00Z", "1", "True", { series_id: "s0", map: "Haven" }),
    g("g1", "T", "U", "2025-03-01T10:00:00Z", "1", "True", { series_id: "s1", map: "Lotus" }),
    g("g2", "U", "V", "2025-03-02T10:00:00Z", "1", "True", { series_id: "s1", map: "Bind" }),
    // Stage 2 is the league's latest event with maps [haven, sunset]; T did not play in Stage 2.
    g("g3", "U", "V", "2025-08-05T10:00:00Z", "1", "True", { series_id: "s2", map: "Haven" }),
    g("g4", "U", "V", "2025-08-06T10:00:00Z", "1", "True", { series_id: "s2", map: "Sunset" }),
    // Invalid game where T played sunset: must not count.
    g("g5", "T", "U", "2025-08-07T10:00:00Z", "1", "False", { series_id: "s2", map: "Sunset" }),
    // Team W has game 9 in s1 and game 10 in s2 at the exact same timestamp -> game 10 is latest (Stage 2).
    g("g9", "W", "U", "2025-08-02T10:00:00Z", "9", "True", { series_id: "s1", map: "Lotus" }),
    g("g10", "W", "U", "2025-08-02T10:00:00Z", "10", "True", { series_id: "s2", map: "Sunset" }),
  ];
  const eventMap = {
    s0: "VCT Americas - Kickoff",
    s1: "VCT Americas - Stage 1",
    s2: "VCT Americas - Stage 2",
  };
  const eventOf = (sid) => eventMap[sid];
  const games = validGames(raw);
  const events = eventsOf(games, eventOf);
  const last = lastEvents(events);

  // T's latest event is Stage 1 (bind, lotus); from Stage 2 (haven, sunset), T has played haven (in s0) but not sunset (g5 invalid).
  assert.deepEqual(currentMaps("T", "VCT Americas", games, eventOf, events, last), ["bind", "haven", "lotus"]);
  // W's latest game is game 10 (Stage 2: haven, sunset); W played lotus in s1, which is not in Stage 2.
  assert.deepEqual(currentMaps("W", "VCT Americas", games, eventOf, events, last), ["haven", "sunset"]);
  // Team with no valid game gets [].
  assert.deepEqual(currentMaps("NONE", "VCT Americas", games, eventOf, events, last), []);
});

// ---- the committed files
const DATA = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "web", "public", "data");
const FIX = "Rebuild it with `node pipeline/build_team_index.mjs` (needs STL_DATA_DIR for the lineups), or `node pipeline/build_web_snapshots.mjs` after a change of the team files.";

const isSortedLower = (xs) =>
  Array.isArray(xs) &&
  xs.every((m) => typeof m === "string" && m.length > 0 && m === m.toLowerCase()) &&
  xs.every((m, i) => i === 0 || xs[i - 1] < m);

test("index.json agrees with every committed team file", () => {
  const index = JSON.parse(readFileSync(join(DATA, "index.json"), "utf8"));
  assert.equal(index.schema_version, 4, `index.json is not schema 4. ${FIX}`);
  assert.ok(Array.isArray(index.leagues), `index.json has no leagues list. ${FIX}`);
  assert.deepEqual(index.leagues.map((l) => l.category), index.categories, `index.json leagues do not match categories. ${FIX}`);
  const leagueMaps = new Map();
  for (const l of index.leagues) {
    assert.ok(l.maps.length >= 1, `league ${l.category} has no maps. ${FIX}`);
    assert.ok(isSortedLower(l.maps), `league ${l.category} maps are not lower-case sorted. ${FIX}`);
    leagueMaps.set(l.category, new Set(l.maps));
  }
  const ids = readdirSync(join(DATA, "teams")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  assert.deepEqual(index.teams.map((t) => t.team_id).sort(), [...ids].sort(), `index.json and teams/ list different teams. ${FIX}`);
  for (const t of index.teams) {
    const file = JSON.parse(readFileSync(join(DATA, "teams", `${t.team_id}.json`), "utf8"));
    const { lineup, current_maps, ...rest } = t;
    const { lineup: _, current_maps: _cm, ...want } = indexEntry(file, null);
    assert.deepEqual(rest, want, `index.json disagrees with teams/${t.team_id}.json (${file.name}). ${FIX}`);
    assert.ok(lineup && lineup.player_ids.length > 0, `teams/${t.team_id}.json (${file.name}) has no lineup in index.json. ${FIX}`);
    const players = new Set(file.maps.flatMap((m) => m.players.map((p) => p.player_id)));
    for (const p of lineup.player_ids) assert.ok(players.has(p), `lineup player ${p} of ${file.name} is not in teams/${t.team_id}.json. ${FIX}`);
    assert.ok(Array.isArray(lineup.names) && lineup.names.length === lineup.player_ids.length && lineup.names.every((n) => typeof n === "string" && n), `lineup names of ${file.name} do not match its player ids. ${FIX}`);
    assert.ok(lineup.n_games >= 1 && lineup.n_games <= file.n_games, `lineup of ${file.name}: ${lineup.n_games} of ${file.n_games} maps. ${FIX}`);
    assert.ok(lineup.date >= file.date_range.from && lineup.date <= file.date_range.to, `lineup date of ${file.name} is outside its maps. ${FIX}`);
    assert.ok(Array.isArray(current_maps) && current_maps.length >= 1, `teams/${t.team_id}.json (${file.name}) has no current_maps in index.json. ${FIX}`);
    assert.ok(isSortedLower(current_maps), `current_maps of ${file.name} are not lower-case sorted. ${FIX}`);
    const cmSet = new Set(current_maps);
    const lm = leagueMaps.get(t.category) ?? new Set();
    for (const m of t.maps) {
      if (lm.has(m.map)) assert.ok(cmSet.has(m.map), `current_maps of ${file.name} is missing league map ${m.map}. ${FIX}`);
    }
  }
});
