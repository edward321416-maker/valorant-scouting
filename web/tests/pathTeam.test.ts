// A team of the table behind its maps: the reader of paths/<team id>.json (src/path/teamPath.ts) and the way its screens and
// those of a match go (src/path/walk.ts), with the made-up teams and matches of the browser check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapGroups } from "../src/prep/groups.ts";
import { BUILT_IN_RECORDINGS } from "../src/prep/recordings.ts";
import { fiveOf, watchedOn } from "../src/path/five.ts";
import { alsoSeen, clipsOf, habitsOn } from "../src/path/habits.ts";
import { readMatchPath } from "../src/path/matchPath.ts";
import { nextMap } from "../src/path/shelf.ts";
import { readTable, teamMaps, type League, type Team } from "../src/path/table.ts";
import { readTeamPath, type TeamPath } from "../src/path/teamPath.ts";
import { matchWalk, stepAfter, teamPlace, teamWalk, type Walk } from "../src/path/walk.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUp, madeUpTeams } from "./browser/made-up.mjs";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUpIndex } from "./browser/made-up-teams.mjs";

const files: { id: string; file: any }[] = madeUpTeams();
const table = readTable(madeUpIndex([]))!;
/** A made-up team with its league and its file, as the page has them. */
const load = (id: string): { team: Team; league: League; file: TeamPath } => {
  const team = table.byId.get(id)!;
  return { team, league: table.leagues.find((l) => l.slug === team.league)!, file: readTeamPath(JSON.parse(JSON.stringify(files.find((f) => f.id === id)!.file)), id)! };
};

test("readTeamPath takes only the file of this team", () => {
  const { id, file } = files[0];
  assert.ok(readTeamPath(file, id));
  for (const [v, team] of [[null, id], [[], id], [{}, id], [file, "6102"], [{ ...file, kind: "match_path" }, id], [{ ...file, schema_version: 2 }, id], [{ ...file, team_id: 6101 }, id], [{ ...file, maps: null }, id], [{ ...file, crowd: [] }, id]] as [unknown, string][]) {
    assert.equal(readTeamPath(v, team), null);
  }
});

test("a file with less in it still shows what it has", () => {
  const { id, file } = files[0];
  const bare = readTeamPath({ ...file, habits: undefined, scenes: "x" }, id)!;
  assert.deepEqual([bare.habits, bare.scenes], [[], null]);
  assert.deepEqual(Object.keys(bare.path.maps).sort(), Object.keys(file.maps).sort());
  // A habit without its place in the league or without evidence is left out, the others stay.
  const [first, ...rest] = file.habits;
  assert.equal(readTeamPath({ ...file, habits: [{ ...first, evidence: null }, null, ...rest] }, id)!.habits.length, rest.length);
});

test("a map in play that the team has never played has no five", () => {
  const { file } = load("6103");
  const raw = files.find((f) => f.id === "6103")!.file;
  assert.equal(raw.maps.fracture.games, 0);
  assert.deepEqual([file.path.maps.fracture, file.path.maps.lotus], [undefined, undefined]);
  assert.equal(readTeamPath({ ...raw, maps: { ascent: null, bind: { games: 2 }, haven: { games: 1, recent: [] } } }, "6103")!.path.maps.ascent, undefined);
  assert.deepEqual(readTeamPath({ ...raw, maps: { ascent: null, bind: { games: 2 }, haven: { games: 1, recent: [] } } }, "6103")!.path.maps, {});
});

test("every map on a team's page has a five, and its habits have a player of it and a place", () => {
  assert.equal(files.length, 6);
  let habits = 0;
  for (const { id } of files) {
    const { team, file } = load(id);
    for (const map of teamMaps(team)) {
      const data = file.path.maps[map];
      assert.equal(data.games, team.maps.get(map)!.games, `${team.name} ${map}: as many games as the table says`);
      const five = fiveOf(map, team.name, data, false);
      assert.equal(five.cards.length, 5);
      assert.equal(five.note, null);
      const shown = habitsOn(map, file.path, file.habits);
      assert.equal(shown.length, watchedOn(data));
      habits += shown.length;
      for (const h of shown) {
        assert.ok(five.cards.some((c) => c.id === h.player.id && c.watch && c.agent === h.agent.toLowerCase()));
        assert.ok(file.path.crowd[[h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|")]);
      }
      assert.ok(alsoSeen(map, file.path, file.habits).every((h) => !shown.includes(h)));
    }
  }
  assert.ok(habits >= 12, String(habits));
});

test("the videos of a team's habits start in the recordings of its games", () => {
  const { file } = load("6101");
  const clips = (map: string) => habitsOn(map, file.path, file.habits).map((h) => clipsOf(h, file.scenes, BUILT_IN_RECORDINGS).length > 0);
  assert.deepEqual(clips("haven").sort(), [false, false, true]);
  assert.deepEqual(clips("lotus"), [true]);
  const other = load("6105");
  assert.deepEqual(habitsOn("haven", other.file.path, other.file.habits).map((h) => clipsOf(h, other.file.scenes, BUILT_IN_RECORDINGS)), [[]]);
});

test("the way of a team goes from its strongest map to its weakest, over the maps with somebody to watch", () => {
  const { team, league, file } = load("6101");
  const walk = teamWalk(team, league, file.path);
  assert.deepEqual(walk, {
    them: "Copper Jays",
    at: { team: "6101" },
    above: [["All teams", "?teams=gc-brazil"], ["Copper Jays", "?team=6101"]],
    maps: ["lotus", "haven", "split", "ascent", "fracture"],
    end: ["All teams", "?teams=gc-brazil"],
  } satisfies Walk);
  assert.deepEqual(stepAfter(walk, "lotus"), ["Next map: Haven", "?team=6101&map=haven"]);
  assert.deepEqual(stepAfter(walk, "pearl"), ["Next map: Lotus", "?team=6101&map=lotus"]); // not on the way: to its start
  assert.deepEqual(stepAfter(walk, "fracture"), ["All teams", "?teams=gc-brazil"]);
  // Nobody to watch anywhere, or no file: over all its maps.
  const quiet = load("6103");
  assert.deepEqual(teamWalk(quiet.team, quiet.league, quiet.file.path).maps, teamMaps(quiet.team));
  assert.deepEqual(teamWalk(team, league, null).maps, teamMaps(team));
});

test("a row of the table leads to the match against a team, else to its maps, and to its league for our own", () => {
  const matchOf = (id: string) => (id === "6102" ? "900002" : null);
  const place = (id: string) => teamPlace(table.byId.get(id)!, matchOf);
  assert.deepEqual(place("6101"), { team: "6101" });
  assert.deepEqual(place("6102"), { match: "900002" });
  assert.deepEqual(place("79"), { teams: "vct-americas" });
  assert.deepEqual(place("3429"), { teams: "gc-north-america" });
});

test("the way of a match is the one it had: its maps to pick and to practice, then the sheet", () => {
  const all: { entry: { series: string; them: { id: string; name: string } }; files: Record<string, any> }[] = madeUp();
  for (const { entry, files: f } of all) {
    const groups = mapGroups(f["match_prep.json"]);
    const path = readMatchPath(f["match_path.json"], entry.series);
    const watched = (map: string) => watchedOn(path?.maps[map]);
    const walk = matchWalk(entry, groups, path, true);
    const at = `?match=${entry.series}`;
    assert.deepEqual(walk.above, [["Opponents", "?"], [walk.them, at]]);
    assert.deepEqual(walk.end, ["Sheet for the players", `${at}&view=sheet`]);
    for (const { maps } of groups) for (const map of maps) {
      const next = nextMap(groups, watched, map);
      assert.equal(stepAfter(walk, map)?.[1], next ? `${at}&map=${next}` : `${at}&view=sheet`, `${entry.series} ${map}`);
    }
    // Without a habit there is nothing for a sheet.
    assert.equal(stepAfter(matchWalk(entry, groups, path, false), walk.maps[walk.maps.length - 1]), null);
  }
  assert.deepEqual(all.map((x) => matchWalk(x.entry, [], null, false).them).slice(6), ["Green Moths", "Night Cats", "White Storks"]);
});
