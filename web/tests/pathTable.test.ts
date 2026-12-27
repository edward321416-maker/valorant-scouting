// The table of all teams (src/path/table.ts): what a square means, who stands where, and the sentences about it. With small
// made-up leagues, with the 160 made-up teams of the browser check, and with the committed data/index.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import index from "../public/data/index.json" with { type: "json" };
import {
  endsOf,
  findTeams,
  gamesWords,
  GRADES,
  gradeOf,
  LIMITS,
  readTable,
  sidesOf,
  squareLabel,
  squareTitle,
  STRONG,
  tableTitle,
  teamGroups,
  teamLine,
  teamMaps,
  teamShelf,
  teamTitle,
  WEAK,
  whichGames,
  yearsOf,
  type League,
  type Table,
  type Team,
} from "../src/path/table.ts";
import { TEAM_COUNT } from "../src/path/names.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUpIndex } from "./browser/made-up-teams.mjs";

type Rows = Record<string, [games: number, won: number]>;
/** A team as index.json has it; every map has 100 rounds, so `won` is the percentage. */
const team = (id: string, name: string, maps: Rows, more: Record<string, unknown> = {}) => {
  const games = Object.values(maps).reduce((n, [g]) => n + g, 0);
  return {
    team_id: id,
    name,
    category: "VCT Americas",
    n_games: games,
    n_wins: 0,
    first_played: "2031-02-01",
    last_played: "2031-08-30",
    maps: Object.entries(maps).map(([map, [n, won]]) => ({ map, n_games: n, rounds: { played: 100, won } })),
    current_maps: Object.keys(maps),
    ...more,
  };
};
const league = (maps: string[], category = "VCT Americas") => ({ category, event: "Cup", last_played: "2031-08-30", maps });
const read = (teams: unknown[], leagues: unknown[] = [league(["ascent", "bind", "lotus"])]): Table => {
  const table = readTable({ schema_version: 4, leagues, teams });
  assert.ok(table);
  return table;
};
/** The only team of a table. */
const one = (maps: Rows, more?: Record<string, unknown>): Team => read([team("1", "Red Foxes", maps, more)]).byId.get("1")!;

test("a square is judged by the rounded number people see", () => {
  assert.deepEqual([54, 55, 46, 45].map((pct) => gradeOf(3, pct)), ["even", "strong", "even", "weak"]);
  for (const pct of [0, 50, 100]) assert.equal(gradeOf(2, pct), "few");
  const rounds = (played: number, won: number) => one({ ascent: [3, 0] }, { maps: [{ map: "Ascent", n_games: 3, rounds: { played, won } }] }).maps.get("ascent")!;
  assert.deepEqual([rounds(200, 109).pct, rounds(200, 109).grade], [55, "strong"]); // 54.5 %
  assert.deepEqual([rounds(1000, 544).pct, rounds(1000, 544).grade], [54, "even"]);
  assert.deepEqual([rounds(1000, 454).pct, rounds(1000, 454).grade], [45, "weak"]);
  assert.deepEqual([rounds(200, 91).pct, rounds(200, 91).grade], [46, "even"]); // 45.5 %
  // The limits on screen are the ones that count.
  assert.equal(LIMITS, "Strong is 55% of the rounds or more, weak is 45% or less. Fewer than 3 games: not judged.");
  assert.deepEqual([gradeOf(3, STRONG), gradeOf(3, STRONG - 1), gradeOf(3, WEAK), gradeOf(3, WEAK + 1)], ["strong", "even", "weak", "even"]);
});

test("something else than data/index.json, or an older one, is not a table", () => {
  const teams = [team("1", "Red Foxes", { ascent: [3, 50] })];
  for (const v of [null, [], "x", {}, { teams }, { teams, leagues: [] }, { teams, leagues: [{ category: "VCT Americas" }] }, { teams: [], leagues: [league(["ascent"])] }, { teams: {}, leagues: [league(["ascent"])] }]) {
    assert.equal(readTable(v), null, JSON.stringify(v)?.slice(0, 60));
  }
});

test("a row without a name or without games is left out, and a map without rounds counts as not played", () => {
  const good = team("1", "Red Foxes", { ascent: [3, 50] });
  const table = read([good, { ...good, team_id: "2", name: " " }, { ...good, team_id: "3", n_games: 0 }, { ...good, team_id: "4", last_played: null }, { ...good, team_id: "6", last_played: "last week" }, { ...good, team_id: "5", category: "Elsewhere" }, null, "x"]);
  assert.deepEqual([...table.byId.keys()], ["1"]);
  const maps = [{ map: "ascent", n_games: 3, rounds: { played: 0, won: 0 } }, { map: "bind", n_games: 2, rounds: { played: 40, won: 41 } }, { map: "lotus", n_games: -1, rounds: { played: 10, won: 1 } }, { n_games: 3 }, null];
  assert.equal(one({ ascent: [3, 50] }, { maps }).maps.size, 0);
  assert.equal(one({ ascent: [3, 50] }, { maps: "x", current_maps: null }).maps.size, 0);
});

test("in a league our own team stands first, then who wins most of the maps, and few games at the end", () => {
  const row = (id: string, name: string, games: number, wins: number) => team(id, name, { ascent: [games, 50] }, { n_wins: wins });
  const table = read([row("4", "Blue Herons", 10, 5), row("2", "Grey Owls", 20, 10), row("79", "Cloud9", 12, 1), row("5", "Night Cats", 9, 9), row("3", "Teal Otters", 10, 6), row("1", "Amber Bison", 10, 5), row("6", "Gold Toads", 2, 0)]);
  const [l] = table.leagues;
  assert.equal(l.us?.name, "Cloud9");
  assert.equal(l.us?.ours, true);
  assert.deepEqual(l.teams.map((t) => t.name), ["Teal Otters", "Grey Owls", "Amber Bison", "Blue Herons"]);
  assert.deepEqual(l.few.map((t) => t.name), ["Night Cats", "Gold Toads"]);
  assert.ok([...l.teams, ...l.few].every((t) => !t.ours));
  // More wins than games cannot be.
  assert.equal(read([row("1", "Red Foxes", 3, 7)]).byId.get("1")!.wins, 3);
});

test("the table opens with VCT Americas, and every league has a short name for the address", () => {
  const maps = { ascent: [3, 50] } as Rows;
  const names = ["Game Changers NA", "Masters Toronto", "VCT Americas", "Pokal für Alle"];
  const table = read(names.map((category, i) => team(String(i + 1), `Team ${i}`, maps, { category })), names.map((c) => league(["Ascent"], c)));
  assert.deepEqual(table.leagues.map((l) => [l.slug, l.label]), [["gc-north-america", "GC North America"], ["masters-toronto", "Masters Toronto"], ["vct-americas", "VCT Americas"], ["pokal-fur-alle", "Pokal für Alle"]]);
  assert.equal(table.home.slug, "vct-americas");
  assert.deepEqual(table.leagues[0].maps, ["ascent"]);
  assert.equal(table.byId.get("1")!.league, "gc-north-america");
  // Without that league the first one opens. A league without a team is not shown.
  assert.equal(read([team("1", "A", maps, { category: names[1] })], names.map((c) => league(["ascent"], c))).home.slug, "masters-toronto");
});

test("two teams of a league with the same name get their years", () => {
  const maps = { ascent: [3, 50] } as Rows;
  const names = (...rows: [name: string, from: string, to: string][]) => [...read(rows.map(([name, from, to], i) => team(String(i + 1), name, maps, { first_played: from, last_played: to }))).byId.values()].sort((a, b) => Number(a.id) - Number(b.id)).map((t) => t.name);
  assert.deepEqual(names(["White Storks (1)", "2031-02-01", "2031-03-01"], ["Green Moths eSports", "2031-02-01", "2031-03-01"]), ["White Storks", "Green Moths"]);
  assert.deepEqual(names(["Red Foxes", "2030-02-01", "2030-09-01"], ["RED FOXES", "2031-02-01", "2031-03-01"]), ["Red Foxes 2030", "RED FOXES 2031"]);
  assert.deepEqual(names(["Red Foxes", "2030-02-01", "2031-01-01"], ["Red Foxes (1)", "2031-02-01", "2031-03-01"], ["Blue Herons", "2031-02-01", "2031-03-01"]), ["Red Foxes 2030 and 2031", "Red Foxes 2031", "Blue Herons"]);
  // A name that is nothing but a number in brackets stays as it is.
  assert.deepEqual(names(["(1)", "2031-02-01", "2031-03-01"], ["Red Foxes", "2031-02-01", "2031-03-01"]), ["(1)", "Red Foxes"]);
  // In the same years nothing else tells them apart.
  assert.deepEqual(names(["Red Foxes", "2031-02-01", "2031-09-01"], ["Red Foxes (1)", "2031-02-01", "2031-03-01"]), ["Red Foxes", "Red Foxes (1)"]);
  assert.deepEqual([yearsOf([{ from: "2031-01-01", to: "2031-12-31" }]), yearsOf([{ from: "2030-01-01", to: "2030-02-01" }, { from: "2031-01-01", to: "2031-02-01" }]), yearsOf([{ from: "2029-01-01", to: "2031-12-31" }])], ["2031", "2030 and 2031", "2029 to 2031"]);
  // A first day that is missing, or no day at all, is the last one.
  for (const first_played of [undefined, "unknown"]) assert.equal(yearsOf([one({ ascent: [3, 50] }, { first_played })]), "2031");
});

test("the title of the table names the team that is strong on most maps", () => {
  const title = (rows: Rows[], maps = ["ascent", "bind", "lotus"]) => tableTitle(read(rows.map((r, i) => team(String(i + 1), ["Red Foxes", "Blue Herons", "Grey Owls"][i], r)), [league(maps)]).leagues[0]);
  const all: Rows = { ascent: [4, 60], bind: [4, 60], lotus: [4, 60] };
  assert.equal(title([{ ...all, lotus: [4, 50] }, { ...all, bind: [2, 60] }]), "Red Foxes are strong on two of three maps."); // equally many: the one that stands higher
  assert.equal(title([{ ...all, lotus: [4, 50], bind: [4, 40] }, all]), "Blue Herons are strong on all three maps.");
  assert.equal(title([{ ascent: [10, 60], pearl: [4, 70] }], ["ascent"]), "Red Foxes are strong on the only map.");
  assert.equal(title([{ ascent: [10, 50], pearl: [4, 70] }]), "No team is strong on any map here."); // only the maps of the table count
  assert.equal(title([{ ascent: [4, 60], bind: [5, 60] }]), "Too few games to compare these teams.");
  const twelve = Array.from({ length: 12 }, (_, i) => `map${i}`);
  assert.equal(title([Object.fromEntries(twelve.map((m, i) => [m, [3, i ? 60 : 50]] as const)) as Rows], twelve), "Red Foxes are strong on eleven of twelve maps.");
});

test("a team's title names its strongest and its weakest map in play", () => {
  const title = (maps: Rows, more?: Record<string, unknown>) => teamTitle(one(maps, more));
  assert.equal(title({ ascent: [4, 60], bind: [4, 41], lotus: [4, 50] }), "Red Foxes are strongest on Ascent, weakest on Bind.");
  assert.equal(title({ ascent: [4, 60], bind: [2, 10], lotus: [4, 50] }), "Red Foxes are strongest on Ascent, weakest on Lotus."); // two games say nothing
  assert.equal(title({ ascent: [4, 60], bind: [4, 41], lotus: [4, 50] }, { current_maps: ["bind", "lotus", "pearl"] }), "Red Foxes are strongest on Lotus, weakest on Bind.");
  for (const few of [{ ascent: [4, 60] }, { ascent: [4, 60], bind: [2, 10] }, { bind: [1, 10] }] as Rows[]) assert.equal(title(few), "Red Foxes have too few games to compare maps.");
  assert.equal(title({ ascent: [4, 52], bind: [9, 52] }), "Red Foxes win about as many rounds on every map.");
  assert.equal(endsOf(one({ ascent: [4, 60], bind: [4, 41] }), ["ascent"]), null);
});

test("a team's maps stand from the strongest to the weakest, in one row or in two", () => {
  const t = one({ ascent: [4, 40], bind: [1, 90], haven: [4, 70], lotus: [4, 56], pearl: [2, 10], split: [4, 50], sunset: [6, 50] }, { current_maps: ["ascent", "bind", "corrode", "haven", "lotus", "pearl", "split", "sunset"] });
  assert.deepEqual(teamGroups(t).map((g) => [g.grade, ...g.maps.map((m) => m.map)]), [["strong", "haven", "lotus"], ["even", "sunset", "split"], ["weak", "ascent"], ["few", "pearl", "bind"]]);
  assert.deepEqual(teamMaps(t), ["haven", "lotus", "sunset", "split", "ascent", "pearl", "bind"]);
  const rows = (x: Team) => teamShelf(x).map((r) => [r.of, ...r.groups.map((g) => `${g.grade}${g.goesOn ? " again" : ""}: ${g.maps.map((m) => m.map).join(" ")}`)]);
  assert.deepEqual(rows(t), [[4, "strong: haven lotus", "even: sunset split"], [4, "weak: ascent", "few: pearl bind"]]);
  // Up to four in one row; a group goes on in the second row.
  assert.deepEqual(rows(one({ ascent: [4, 60], bind: [4, 59], haven: [4, 58], lotus: [4, 57] })), [[4, "strong: ascent bind haven lotus"]]);
  assert.deepEqual(rows(one({ ascent: [4, 60], bind: [4, 59], haven: [4, 58], lotus: [4, 57], pearl: [4, 40] })), [[3, "strong: ascent bind haven"], [3, "strong again: lotus", "weak: pearl"]]);
  // One or two maps are as large as three would be.
  assert.deepEqual(rows(one({ ascent: [4, 60] })), [[3, "strong: ascent"]]);
  assert.deepEqual(rows(one({ ascent: [4, 60], bind: [4, 40] })), [[3, "strong: ascent", "weak: bind"]]);
  assert.deepEqual(rows(one({ ascent: [3, 50] }, { current_maps: ["bind"] })), []);
});

test("the line under the maps says how many games there are and what was never played", () => {
  assert.equal(teamLine(one({ ascent: [44, 50], bind: [1, 50] })), "45 games in 2031.");
  assert.equal(teamLine(one({ ascent: [1, 50] }, { first_played: "2030-12-30", current_maps: ["ascent", "bind", "lotus"] })), "1 game in 2030 and 2031. Not played: Bind and Lotus.");
  assert.equal(gamesWords(1), "1 game");
  assert.equal(gamesWords(12), "12 games");
});

test("the numbers over all maps leave out what is not recorded", () => {
  const t = one({ ascent: [3, 50] }, { rounds: { attack: { played: 40, won: 10 }, defense: { played: 0, won: 0 } }, pistol: { played: 6, won: 3 } });
  assert.deepEqual(sidesOf(t), [{ label: "Attack", share: { of: 40, won: 10, pct: 25 } }, { label: "Pistol rounds", share: { of: 6, won: 3, pct: 50 } }]);
  assert.deepEqual(sidesOf(one({ ascent: [3, 50] })), []);
});

test("the numbers say which games they count", () => {
  const maps: Rows = { ascent: [3, 50] };
  const words = (...rows: [string, string, Record<string, unknown>?][]) => whichGames(read(rows.map(([id, from, more]) => team(id, `Team ${id}`, maps, { first_played: from, last_played: from, ...more }))).leagues[0]);
  assert.equal(words(["1", "2031-02-01"], ["2", "2031-03-01"]), "VCT Americas 2031");
  // Our own team and the ones with few games count too.
  assert.equal(words(["1", "2031-02-01"], ["79", "2030-03-01"]), "VCT Americas 2030 and 2031");
  assert.equal(words(["1", "2030-02-01", { n_games: 12 }], ["2", "2032-03-01"]), "VCT Americas 2030 to 2032");
});

test("a square says its team, its map and its grade", () => {
  const t = one({ ascent: [4, 60], bind: [4, 50], haven: [4, 40], lotus: [1, 60] });
  assert.deepEqual(["ascent", "lotus", "pearl"].map((m) => squareTitle(t, m)), ["60% of rounds, 4 games", "60% of rounds, 1 game", "Not played"]);
  assert.equal(squareTitle(one({ ascent: [4, 0] }, { maps: [{ map: "ascent", n_games: 4, rounds: { played: 80, won: 44 } }] }), "ascent"), "55% of rounds, 4 games");
  assert.deepEqual(["ascent", "bind", "haven", "lotus", "pearl"].map((m) => squareLabel(t, m)), ["Red Foxes on Ascent: strong", "Red Foxes on Bind: even", "Red Foxes on Haven: weak", "Red Foxes on Lotus: few games", "Red Foxes on Pearl: not played"]);
});

test("find a team: in every league, without accents, the ones that start with it first", () => {
  const maps = (games: number): Rows => ({ ascent: [games, 50] });
  const row = (id: string, name: string, games: number, category = "VCT Americas") => team(id, name, maps(games), { category });
  const table = read([row("1", "LÜNA", 3), row("2", "Red Foxes", 12), row("3", "Lunar Cats", 9, "Masters Toronto"), row("4", "Night Lunatics", 30), row("5", ":D", 2)], [league(["ascent"]), league(["ascent"], "Masters Toronto")]);
  const find = (q: string) => findTeams(table, q).hits.map((t) => t.name);
  assert.deepEqual(find("lun"), ["Lunar Cats", "LÜNA", "Night Lunatics"]);
  assert.deepEqual(find("  Lüna "), ["Lunar Cats", "LÜNA", "Night Lunatics"]);
  assert.deepEqual(find(":"), [":D"]);
  assert.deepEqual(find("red   fox"), ["Red Foxes"]);
  for (const q of ["", "   ", "nobody"]) assert.deepEqual(findTeams(table, q), { hits: [], more: 0 });
  const many = findTeams(read(Array.from({ length: 11 }, (_, i) => row(String(i + 1), `Fox ${i}`, i + 1))), "fox");
  assert.deepEqual([many.hits.length, many.hits[0].name, many.more], [8, "Fox 10", 3]);
});

/** What has to be right in any index, whatever the numbers are. */
function sound(table: Table) {
  assert.equal([...table.byId].length, TEAM_COUNT);
  assert.deepEqual(table.leagues.map((l) => l.slug), ["vct-americas", "masters-toronto", "gc-north-america", "gc-brazil", "gc-latam", "gc-emea", "gc-asia-pacific", "gc-championship"]);
  const rowsOf = (l: League) => [...(l.us ? [l.us] : []), ...l.teams, ...l.few];
  assert.deepEqual(table.leagues.flatMap(rowsOf).map((t) => t.id).sort(), [...table.byId.keys()].sort());
  assert.deepEqual(table.leagues.filter((l) => l.us).map((l) => [l.slug, l.us!.name]), [["vct-americas", "Cloud9"], ["gc-north-america", "Cloud9 GC"]]);
  for (const l of table.leagues) {
    const rows = rowsOf(l);
    assert.equal(new Set(rows.map((t) => t.name)).size, rows.length, `${l.slug}: a name twice`);
    assert.ok(/^(.+ are strong on (the only map|all \w+ maps|\w+ of \w+ maps)|No team is strong on any map here|Too few games to compare these teams)\.$/.test(tableTitle(l)), tableTitle(l));
    for (const t of rows) {
      // Every square leads to a map the team page has.
      for (const m of l.maps) if (t.maps.has(m)) assert.ok(t.now.includes(m), `${t.name}: ${m}`);
      assert.ok(/^.+ (are strongest on \w+, weakest on \w+|have too few games to compare maps|win about as many rounds on every map)\.$/.test(teamTitle(t)), teamTitle(t));
      const shown = teamMaps(t);
      assert.deepEqual([...shown].sort(), t.now.filter((m) => t.maps.has(m)).sort(), t.name);
      assert.deepEqual(teamShelf(t).flatMap((r) => r.groups.flatMap((g) => g.maps.map((m) => m.map))), shown, t.name);
      assert.ok(shown.length > 0, `${t.name} has no map`);
    }
  }
}

test("the committed index has 160 teams in eight leagues, and a sentence for each", () => {
  sound(readTable(index)!);
});

test("the made-up teams have the shape of the committed index and every kind of square and title", () => {
  const made = madeUpIndex([{ id: "97", name: "Red Foxes", maps: 30 }, ...Array.from({ length: 8 }, (_, i) => ({ id: String(900 + i), name: `Opponent ${i}` }))]);
  const table = readTable(made)!;
  sound(table);
  const shape = (v: unknown): unknown => (Array.isArray(v) ? v.slice(0, 1).map(shape) : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, k === "lineup" ? null : shape(x)])) : typeof v);
  assert.deepEqual(shape(made), shape(index));
  assert.equal(table.byId.get("97")!.name, "Red Foxes");
  const titles = table.leagues.map(tableTitle);
  for (const words of ["on all", " of ", "No team is strong", "Too few games"]) assert.ok(titles.some((t) => t.includes(words)), words);
  const teams = [...table.byId.values()];
  for (const words of ["strongest on", "too few games"]) assert.ok(teams.some((t) => teamTitle(t).includes(words)), words);
  assert.deepEqual([...new Set(teams.flatMap((t) => teamGroups(t).map((g) => g.grade)))].sort(), [...GRADES].sort());
  assert.deepEqual([...new Set(teams.map((t) => teamShelf(t).length))].sort(), [1, 2]);
});
