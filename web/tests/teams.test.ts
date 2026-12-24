// The Teams screens' rules (src/teams/): the sentence, the board's order and colours, ranks, names, search, the habit
// text and the address. Invented teams, except the last tests, which read the committed team files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { TeamIndexEntry, TeamReport } from "../src/types.ts";
import { bestAndWeakest, boardMaps, boardRows, byWins, compare, day, isLight, lineupLine, mapsSpan, ord, pct, rankOf, say, shade, span, squareLabel, teamOf, type Team } from "../src/teams/rules.ts";
import { displayNames, findTeams, fold, plainName } from "../src/teams/names.ts";
import { currentName, habitsOf, lineupPlayers, readHabit, roleOf } from "../src/teams/habits.ts";
import { boardHref, mapHref, readScreen, teamHref } from "../src/teams/route.ts";

// A team from [map, games, wins, rounds won, rounds played] rows; attack and defense rounds as given.
function team(id: string, maps: [string, number, number, number, number][], o: Partial<{ cat: string; atk: [number, number]; def: [number, number]; n: number; w: number }> = {}): Team {
  const n = o.n ?? maps.reduce((s, m) => s + m[1], 0);
  const e: TeamIndexEntry = {
    team_id: id,
    name: `T${id}`,
    category: o.cat ?? "VCT Americas",
    leagues: [o.cat ?? "VCT Americas"],
    n_games: n,
    n_wins: o.w ?? maps.reduce((s, m) => s + m[2], 0),
    top_maps: [],
    last_played: "2025-08-31",
    first_played: "2025-01-16",
    rounds: { attack: { won: (o.atk ?? [50, 100])[0], played: (o.atk ?? [50, 100])[1] }, defense: { won: (o.def ?? [50, 100])[0], played: (o.def ?? [50, 100])[1] } },
    pistol: { played: 10, won: 5 },
    maps: maps.map(([map, g, w, rw, rp]) => ({ map, n_games: g, n_wins: w, rounds: { won: rw, played: rp } })),
    lineup: null,
  };
  return teamOf(e, `T${id}`);
}
// Ten even teams so the league has peers with even sides.
const league = (extra: Team[]) => [...Array.from({ length: 6 }, (_, i) => team(`p${i}`, [["lotus", 10, 5, 100, 200]])), ...extra];

test("sentence: strong and weak maps, at most two each, weakest first", () => {
  const t = team("a", [["lotus", 4, 3, 60, 100], ["haven", 5, 3, 56, 100], ["bind", 3, 2, 57, 100], ["split", 4, 1, 40, 100], ["pearl", 3, 1, 44, 100], ["icebox", 3, 1, 45, 100]]);
  assert.equal(say(t, league([t])), "Strong on Lotus and Bind, weak on Split and Pearl. About the same on attack and defense.");
});

test("sentence: only strong, only weak, neither", () => {
  const s = team("s", [["lotus", 4, 3, 60, 100], ["haven", 5, 3, 50, 100]]);
  assert.equal(say(s, league([s])), "Strong on Lotus, no clearly weak map. About the same on attack and defense.");
  const w = team("w", [["lotus", 4, 1, 40, 100], ["haven", 5, 3, 50, 100]]);
  assert.equal(say(w, league([w])), "No clearly strong map, weak on Lotus. About the same on attack and defense.");
  const e = team("e", [["lotus", 4, 2, 50, 100], ["haven", 5, 3, 52, 100]]);
  assert.equal(say(e, league([e])), "Close to even on every map. About the same on attack and defense.");
});

test("sentence: too few maps; a map under 3 games is never named", () => {
  const t = team("f", [["lotus", 2, 2, 30, 40], ["haven", 3, 2, 60, 100], ["bind", 1, 0, 5, 20]]);
  assert.equal(say(t, league([t])), "Only 6 maps so far, too few to name a strong or a weak map.");
  const u = team("g", [["lotus", 2, 2, 30, 40], ["haven", 3, 2, 60, 100], ["bind", 3, 0, 40, 100]]);
  assert.equal(say(u, league([u])), "Strong on Haven, weak on Bind. About the same on attack and defense.");
});

test("sentence: the side against the league's average gap", () => {
  const maps: [string, number, number, number, number][] = [["lotus", 5, 3, 60, 100], ["haven", 5, 3, 40, 100]];
  // A league that defends better: 45% on attack, 55% on defense (gap +10 points).
  const defenders = Array.from({ length: 6 }, (_, i) => team(`q${i}`, [["lotus", 10, 5, 100, 200]], { atk: [45, 100], def: [55, 100] }));
  const even = team("e", maps, { atk: [50, 100], def: [50, 100] });
  assert.ok(say(even, [...defenders, even]).endsWith("Better on attack than on defense."), "even sides are better on attack than a league that defends better");
  const same = team("s", maps, { atk: [45, 100], def: [56, 100] });
  assert.ok(say(same, [...defenders, same]).endsWith("About the same on attack and defense."), say(same, [...defenders, same]));
  const d = team("d", maps, { atk: [40, 100], def: [60, 100] });
  assert.ok(say(d, [...defenders, d]).endsWith("Better on defense than on attack."), say(d, [...defenders, d]));
  // Fewer than 5 teams of 10 maps in its league: compared with every such team (here the defenders of another league).
  const lonely = Array.from({ length: 2 }, (_, i) => team(`l${i}`, [["lotus", 10, 5, 100, 200]], { cat: "Other", atk: [60, 100], def: [40, 100] }));
  const o = team("o", maps, { cat: "Other", atk: [50, 100], def: [50, 100] });
  const all = [...defenders, ...lonely, o];
  assert.ok(say(o, all).endsWith("About the same on attack and defense."), say(o, all));
  assert.ok(!say(o, [...lonely, o]).endsWith("defense."), "with its own few peers it would differ: the fallback is used");
});

test("sentence: no side sentence without anyone to compare with or without rounds", () => {
  const maps: [string, number, number, number, number][] = [["lotus", 5, 3, 60, 100], ["haven", 5, 3, 40, 100]];
  const alone = team("a", maps, { n: 6 });
  assert.equal(say(alone, [alone]), "Strong on Lotus, weak on Haven.");
  const noRounds = team("r", maps, { atk: [0, 0], def: [0, 0] });
  assert.equal(say(noRounds, league([noRounds])), "Strong on Lotus, weak on Haven.");
});

test("byWins: share of maps won, a team without maps last", () => {
  const z = team("z", [], { n: 0, w: 0 });
  const w = team("w", [["lotus", 2, 1, 1, 2]]);
  assert.deepEqual([z, w].sort(byWins).map((t) => t.id), ["w", "z"]);
});

test("best and weakest from two maps with 3 or more games", () => {
  assert.equal(bestAndWeakest(team("x", [["lotus", 3, 2, 60, 100], ["haven", 2, 2, 40, 40]])), null);
  const two = bestAndWeakest(team("y", [["lotus", 3, 2, 60, 100], ["haven", 4, 1, 40, 100], ["bind", 1, 1, 13, 13]]))!;
  assert.equal(two.best.map, "lotus");
  assert.equal(two.weakest.map, "haven");
});

test("board: our team first, then share of maps won, then more maps; small teams behind the button", () => {
  const ts = [
    team("1", [["lotus", 10, 5, 100, 200]]),
    team("2", [["lotus", 20, 10, 100, 200]]),
    team("79", [["lotus", 10, 2, 100, 200]]),
    team("3", [["lotus", 10, 8, 100, 200]]),
    team("4", [["lotus", 4, 4, 50, 80]]),
    team("9", [["lotus", 12, 12, 100, 200]], { cat: "Game Changers NA" }),
  ];
  const b = boardRows(ts, "VCT Americas", false);
  assert.deepEqual(b.rows.map((t) => t.id), ["79", "3", "2", "1"]);
  assert.equal(b.hidden, 1);
  const more = boardRows([...ts, team("8", [["lotus", 2, 2, 30, 40]])], "VCT Americas", true);
  assert.deepEqual(more.rows.map((t) => t.id), ["79", "3", "2", "1", "4", "8"], "the button adds the small teams at the end, by share of maps won");
  assert.equal(more.firstMore, 4);
  assert.equal(b.firstMore, -1);
  assert.deepEqual(boardMaps(ts, "VCT Americas"), boardMaps(ts, "VCT Americas"));
  const small = [team("5", [["bind", 4, 1, 10, 20]], { cat: "Other" }), team("6", [["bind", 3, 2, 10, 20]], { cat: "Other" })];
  assert.deepEqual(boardRows(small, "Other", false), { rows: [small[1], small[0]], hidden: 0, firstMore: -1 }, "a league without a team of 10 maps shows all");
});

test("board columns: the league's maps, most played first", () => {
  const ts = [team("1", [["lotus", 4, 2, 1, 2], ["bind", 9, 2, 1, 2]]), team("2", [["haven", 6, 1, 1, 2], ["lotus", 3, 1, 1, 2]]), team("3", [["split", 40, 1, 1, 2]], { cat: "X" })];
  assert.deepEqual(boardMaps(ts, "VCT Americas"), ["bind", "lotus", "haven"]);
});

test("colours by the number on the square: 49 dark, 50 light", () => {
  assert.equal(isLight(0.494), false);
  assert.equal(pct(0.494), 49);
  assert.equal(isLight(0.495), true);
  assert.equal(pct(0.495), 50);
  assert.equal(isLight(0.5), true);
  assert.deepEqual([0.39, 0.4, 0.449, 0.45, 0.5, 0.549, 0.55, 0.6, 0.9].map(shade), [0, 1, 2, 2, 3, 4, 4, 5, 5]);
});

test("square label with the counts", () => {
  const t = team("97", [["corrode", 4, 4, 52, 81], ["abyss", 1, 0, 5, 13]]);
  assert.equal(squareLabel({ ...t, name: "NRG" }, t.maps[0]), "NRG on Corrode: 52 of 81 rounds won, 4 maps");
  assert.equal(squareLabel({ ...t, name: "NRG" }, t.maps[1]), "NRG on Abyss: 5 of 13 rounds won, 1 map, too few to judge");
});

test("rank: ties share a rank; ordinals", () => {
  assert.equal(rankOf([0.5, 0.6, 0.6, 0.4], 0.6), 1);
  assert.equal(rankOf([0.5, 0.6, 0.6, 0.4], 0.5), 3);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ord), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
});

test("comparison: ranked among peers, next to them without a rank, or alone without strips", () => {
  const peers = league([]);
  const big = team("b", [["lotus", 12, 9, 120, 200]]);
  const c = compare(big, [...peers, big]);
  assert.equal(c.head, "Among the 7 teams of VCT Americas");
  assert.equal(c.rows[0].rank, "1st of 7");
  assert.ok(c.strips);
  const small = team("s", [["lotus", 4, 1, 40, 100]]);
  const d = compare(small, [...peers, small]);
  assert.equal(d.head, "Next to the 6 teams of VCT Americas with 10 or more maps. 4 maps are too few to rank");
  assert.equal(d.rows[0].rank, null);
  const alone = team("z", [["lotus", 4, 1, 40, 100]], { cat: "Game Changers Championship" });
  const e = compare(alone, [...peers, alone]);
  assert.equal(e.head, "4 maps, too few to compare");
  assert.equal(e.strips, false);
  assert.equal(e.rows.length, 4);
});

test("dates and the lineup line", () => {
  assert.equal(day("2025-08-31"), "Aug 31, 2025");
  assert.equal(span("2025-01-16", "2025-08-31"), "Jan 16 to Aug 31, 2025");
  assert.equal(span("2025-12-03", "2026-02-01"), "Dec 3, 2025 to Feb 1, 2026");
  assert.equal(mapsSpan([team("1", [["lotus", 1, 1, 1, 2]])]), "Maps from Jan 16 to Aug 31, 2025");
  const t = { ...team("1", [["lotus", 49, 20, 1, 2]]), lineup: { date: "2025-08-31", player_ids: ["a", "b", "c", "d", "e"], n_games: 27 } };
  assert.equal(lineupLine(t), "Their last lineup, Aug 31, 2025. These five played 27 of 49 maps together.");
  assert.equal(lineupLine({ ...t, lineup: { ...t.lineup, n_games: 49 } }), "Their last lineup, Aug 31, 2025.");
});

test("names: no (1), and the years for two teams of one league with the same name", () => {
  assert.equal(plainName("MIBR (1)"), "MIBR");
  const e = (team_id: string, name: string, category: string, first_played: string, last_played: string) => ({ team_id, name, category, first_played, last_played });
  const n = displayNames([
    e("1", "Shopify Rebellion Gold", "Game Changers NA", "2025-04-14", "2025-11-30"),
    e("2", "Shopify Rebellion Gold (2)", "Game Changers NA", "2026-04-15", "2026-06-06"),
    e("3", "Evil Geniuses (2)", "Game Changers NA", "2025-12-01", "2026-02-01"),
    e("4", "Evil Geniuses", "VCT Americas", "2025-01-01", "2025-08-01"),
    e("5", "Team X", "Other", "2025-01-01", "2025-06-01"),
    e("6", "Team X", "Other", "2025-07-01", "2026-03-01"),
  ]);
  assert.deepEqual([...n.values()], ["Shopify Rebellion Gold 2025", "Shopify Rebellion Gold 2026", "Evil Geniuses", "Evil Geniuses", "Team X 2025", "Team X 2025–26"]);
});

test("search: any case and accent, most maps first, nothing for an empty query", () => {
  const ts = [
    { name: "KRÜ Esports", n: 40 },
    { name: "Leviatán Esports", n: 30 },
    { name: "Leviatán GC", n: 50 },
    { name: "Cloud9", n: 45 },
  ];
  assert.equal(fold("KRÜ"), "kru");
  assert.deepEqual(findTeams(ts, "kru").map((t) => t.name), ["KRÜ Esports"]);
  assert.deepEqual(findTeams(ts, " LEVIATAN ").map((t) => t.name), ["Leviatán GC", "Leviatán Esports"]);
  assert.deepEqual(findTeams(ts, "zzz"), []);
  assert.deepEqual(findTeams(ts, "  "), []);
});

test("habit text: player, agent, ability, place and seconds of every window", () => {
  assert.deepEqual(readHabit("Ethan (Kay/O) uses ZERO/point from Mid Window in the first 20 s"), { player: "Ethan", agent: "Kay/O", ability: "ZERO/point", area: "Mid Window", when: "first 20 s" });
  assert.equal(readHabit("x (Omen) uses Dark Cover from B Main at 20–40 s")?.when, "20–40 s");
  assert.equal(readHabit("x (Omen) uses Dark Cover from B Main after 60 s")?.when, "after 60 s");
  assert.equal(readHabit("They plant A in 9 of 12 rounds"), null);
});

const DATA = new URL("../public/data/", import.meta.url);
const FILES = readdirSync(new URL("teams/", DATA), { recursive: true }).map(String).filter((f) => f.endsWith(".json"));
const report = (f: string) => JSON.parse(readFileSync(new URL(`teams/${f}`, DATA), "utf8")) as TeamReport;

test("habit text: every utility pattern of the committed team files can be read", () => {
  let n = 0;
  for (const f of FILES)
    for (const m of report(f).maps)
      for (const t of m.tendencies) {
        if (t.kind !== "utility") continue;
        n++;
        const h = readHabit(t.text);
        assert.ok(h, `teams/${f}, ${m.map}: cannot read "${t.text}"`);
        assert.equal(h.player, t.player_name, `teams/${f}: player of "${t.text}"`);
      }
  assert.ok(n > 1000, `only ${n} utility patterns`);
});

test("habits: the lineup's players, 8 rounds, 3 games, best rate first, five rows", () => {
  const tend = (id: string, p: string, n: number, of: number, games: number, kind: "utility" | "site" = "utility") => ({ id, kind, side: "attack" as const, text: `${p} (Omen) uses Dark Cover from A in the first 20 s`, n, of, n_games: games, of_games: games, player_name: p, agent: "omen" });
  const r = {
    maps: [
      {
        map: "lotus",
        players: [{ player_id: "1", name: "Ann", agents: [{ agent: "omen", n_games: 4 }] }, { player_id: "2", name: "Bo", agents: [{ agent: "jett", n_games: 4 }] }],
        tendencies: [tend("a", "Ann", 6, 10, 3), tend("b", "Ann", 7, 7, 3), tend("c", "Cy", 9, 10, 3), tend("d", "Ann", 9, 10, 2), tend("e", "Ann", 9, 10, 3, "site"), tend("h", "Bo", 7, 10, 3), tend("i", "Bo", 6, 9, 5)],
      },
      { map: "bind", players: [{ player_id: "1", name: "Ann2", agents: [{ agent: "viper", n_games: 5 }] }], tendencies: [tend("f", "Ann2", 8, 10, 4), tend("g", "Bo", 5, 10, 3), tend("j", "Ann2", 4, 10, 3)] },
    ],
  } as unknown as TeamReport;
  const players = lineupPlayers(r.maps, ["2", "1"]);
  assert.deepEqual(players.map((p) => [p.id, p.name, p.names, p.n]), [["1", "Ann", ["Ann", "Ann2"], 9], ["2", "Bo", ["Bo"], 4]]);
  const hs = habitsOf(r, new Set(players.flatMap((p) => p.names)));
  assert.deepEqual(hs.map((h) => `${h.map}:${h.id}`), ["bind:f", "lotus:h", "lotus:i", "lotus:a", "bind:g"], "six qualify, five rows");
  assert.equal(roleOf(players[0], { omen: "Controller", viper: "Controller" }), "Controller");
  assert.equal(roleOf({ ...players[0], agents: [{ agent: "omen", n: 5 }, { agent: "jett", n: 4 }] }, { omen: "Controller", jett: "Duelist" }), "Controller, duelist");
  assert.equal(roleOf(players[0], {}), null);
});

test("players: the name of the last game is shown, habits under an older name are still theirs", () => {
  const r = { maps: [{ map: "lotus", players: [{ player_id: "1", name: "oldname", agents: [{ agent: "omen", n_games: 4 }] }], tendencies: [] }] } as unknown as TeamReport;
  const players = lineupPlayers(r.maps, ["1"], ["Newname"]);
  assert.deepEqual(players.map((p) => [p.name, p.names]), [["Newname", ["Newname", "oldname"]]]);
  assert.equal(currentName(players, "oldname"), "Newname");
  assert.equal(currentName(players, "someone"), "someone");
});

test("habit text: an agent in brackets is never taken from a bracketed player name", () => {
  assert.deepEqual(readHabit("A (B) c (Omen) uses Dark Cover from B Main in the first 20 s"), { player: "A (B) c", agent: "Omen", ability: "Dark Cover", area: "B Main", when: "first 20 s" });
});

test("names: no two teams of one league show the same name in the committed index", () => {
  const index = JSON.parse(readFileSync(new URL("index.json", DATA), "utf8")) as { teams: TeamIndexEntry[] };
  const names = displayNames(index.teams);
  const seen = new Map<string, string>();
  for (const t of index.teams) {
    const k = `${t.category}|${names.get(t.team_id)}`;
    assert.ok(!seen.has(k), `${t.category}: teams ${seen.get(k)} and ${t.team_id} both show "${names.get(t.team_id)}"`);
    seen.set(k, t.team_id);
  }
});

test("address: board, team and map; unknown ones give the nearest screen", () => {
  const known = { categories: ["VCT Americas", "Game Changers NA"], mapsOf: (id: string) => (id === "97" ? ["corrode", "lotus"] : null) };
  assert.deepEqual(readScreen("", known), { kind: "board", league: "VCT Americas" });
  assert.deepEqual(readScreen(boardHref("Game Changers NA"), known), { kind: "board", league: "Game Changers NA" });
  assert.deepEqual(readScreen("#league=game%20changers%20na", known), { kind: "board", league: "Game Changers NA" });
  assert.deepEqual(readScreen("#league=Nowhere", known), { kind: "board", league: "VCT Americas" });
  assert.deepEqual(readScreen(teamHref("97"), known), { kind: "team", team: "97" });
  assert.deepEqual(readScreen(mapHref("97", "corrode"), known), { kind: "map", team: "97", map: "corrode" });
  assert.deepEqual(readScreen("#team=97&map=Corrode", known), { kind: "map", team: "97", map: "corrode" }, "an old address");
  assert.deepEqual(readScreen("#team=97&map=breeze", known), { kind: "team", team: "97" });
  assert.deepEqual(readScreen("#team=1&map=lotus", known), { kind: "board", league: "VCT Americas" });
  assert.equal(mapHref("97", "corrode"), "#team=97&map=corrode");
});
