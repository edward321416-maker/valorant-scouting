// The team list (index.json, schema 3): its rules with invented rows, and that the committed index agrees with the
// committed team files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex, indexEntry, indexText, lastLineup, playedRows, validGames } from "../team_index.mjs";

const g = (id, t1, t2, at, n = "1", valid = "True") => ({ title: "val", game_id: id, game_number: n, team1_id: t1, team2_id: t2, started_at: at, session_valid: valid });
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
  const e = indexEntry(report("7", "VCT Americas", 5, [map("lotus", 3, 2, [20, 36], [18, 30], [4, 6]), map("bind", 2, 0, [8, 24], [9, 20], [1, 4])]), null);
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
  });
});

test("index: schema 3, leagues in their order, most maps first, and the text reads back", () => {
  const e = (id, c, n) => indexEntry(report(id, c, n, [map("lotus", n, 1, [1, 2], [1, 2], [1, 2])]), null);
  const idx = buildIndex([e("1", "Game Changers NA", 4), e("2", "VCT Americas", 3), e("3", "VCT Americas", 9)], "2026-12-24T00:00:00Z");
  assert.equal(idx.schema_version, 3);
  assert.deepEqual(idx.categories, ["VCT Americas", "Game Changers NA"]);
  assert.deepEqual(idx.teams.map((t) => t.team_id), ["3", "2", "1"]);
  assert.deepEqual(JSON.parse(indexText(idx)), idx);
});

// ---- the committed files
const DATA = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "web", "public", "data");
const FIX = "Rebuild it with `node pipeline/build_team_index.mjs` (needs STL_DATA_DIR for the lineups), or `node pipeline/build_web_snapshots.mjs` after a change of the team files.";

test("index.json agrees with every committed team file", () => {
  const index = JSON.parse(readFileSync(join(DATA, "index.json"), "utf8"));
  assert.equal(index.schema_version, 3, `index.json is not schema 3. ${FIX}`);
  const ids = readdirSync(join(DATA, "teams")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  assert.deepEqual(index.teams.map((t) => t.team_id).sort(), [...ids].sort(), `index.json and teams/ list different teams. ${FIX}`);
  for (const t of index.teams) {
    const file = JSON.parse(readFileSync(join(DATA, "teams", `${t.team_id}.json`), "utf8"));
    const { lineup, ...rest } = t;
    const { lineup: _, ...want } = indexEntry(file, null);
    assert.deepEqual(rest, want, `index.json disagrees with teams/${t.team_id}.json (${file.name}). ${FIX}`);
    assert.ok(lineup && lineup.player_ids.length > 0, `teams/${t.team_id}.json (${file.name}) has no lineup in index.json. ${FIX}`);
    const players = new Set(file.maps.flatMap((m) => m.players.map((p) => p.player_id)));
    for (const p of lineup.player_ids) assert.ok(players.has(p), `lineup player ${p} of ${file.name} is not in teams/${t.team_id}.json. ${FIX}`);
    assert.ok(Array.isArray(lineup.names) && lineup.names.length === lineup.player_ids.length && lineup.names.every((n) => typeof n === "string" && n), `lineup names of ${file.name} do not match its player ids. ${FIX}`);
    assert.ok(lineup.n_games >= 1 && lineup.n_games <= file.n_games, `lineup of ${file.name}: ${lineup.n_games} of ${file.n_games} maps. ${FIX}`);
    assert.ok(lineup.date >= file.date_range.from && lineup.date <= file.date_range.to, `lineup date of ${file.name} is outside its maps. ${FIX}`);
  }
});
