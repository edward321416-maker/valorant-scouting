import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefOf, readPlace, settle, settleTeams, type MatchFacts, type Place, type TableFacts } from "../src/path/route.ts";

/** A place with only these parts set. */
const at = (parts: Partial<Place> = {}): Place => ({ match: null, map: null, open: null, habit: null, show: null, clip: null, view: null, player: null, team: null, teams: null, ...parts });
const match = "900001";
const team = "5001";
const map = "lotus";
const habit = "971";

test("readPlace and hrefOf round-trip every valid address", () => {
  const cases: [string, Place][] = [
    ["?", at()],
    ["?match=900001", at({ match })],
    ["?match=900001&show=why", at({ match, show: "why" })],
    ["?match=900001&map=lotus", at({ match, map })],
    ["?match=900001&map=lotus&show=why", at({ match, map, show: "why" })],
    ["?match=900001&map=lotus&habit=971", at({ match, map, habit })],
    ["?match=900001&map=lotus&habit=971&show=map", at({ match, map, habit, show: "map" })],
    ["?match=900001&map=lotus&habit=971&show=why", at({ match, map, habit, show: "why" })],
    ["?match=900001&map=lotus&habit=971&show=clip", at({ match, map, habit, show: "clip" })],
    ["?match=900001&map=lotus&habit=971&show=clip&clip=2748744-3-12", at({ match, map, habit, show: "clip", clip: "2748744-3-12" })],
    ["?match=900001&map=lotus&habit=971&show=tell", at({ match, map, habit, show: "tell" })],
    ["?match=900001&map=lotus&habit=971&show=tell&clip=2748744-3-12", at({ match, map, habit, show: "tell", clip: "2748744-3-12" })],
    ["?match=900001&view=sheet", at({ match, view: "sheet" })],
    ["?match=900001&view=sheet&player=v1c", at({ match, view: "sheet", player: "v1c" })],
    ["?match=900001&view=after", at({ match, view: "after" })],
    ["?match=900001&view=after&show=why", at({ match, view: "after", show: "why" })],
    ["?match=900001&view=after-maps", at({ match, view: "after-maps" })],
    ["?match=900001&view=after-maps&show=why", at({ match, view: "after-maps", show: "why" })],
    ["?teams=", at({ teams: "" })],
    ["?teams=gc-asia-pacific", at({ teams: "gc-asia-pacific" })],
    ["?teams=gc-asia-pacific&show=why", at({ teams: "gc-asia-pacific", show: "why" })],
    ["?team=5001", at({ team })],
    ["?team=5001&show=why", at({ team, show: "why" })],
    ["?team=5001&map=lotus", at({ team, map })],
    ["?team=5001&map=lotus&show=why", at({ team, map, show: "why" })],
    ["?team=5001&map=lotus&habit=971", at({ team, map, habit })],
    ["?team=5001&map=lotus&habit=971&show=map", at({ team, map, habit, show: "map" })],
    ["?team=5001&map=lotus&habit=971&show=why", at({ team, map, habit, show: "why" })],
    ["?team=5001&map=lotus&habit=971&show=clip&clip=2748744-3-12", at({ team, map, habit, show: "clip", clip: "2748744-3-12" })],
  ];
  for (const [href, place] of cases) {
    assert.deepEqual(readPlace(href), place);
    assert.equal(hrefOf(place), href);
  }
  assert.deepEqual(readPlace(""), at());
});

test("readPlace rejects bad values and drops parameters that depend on missing ones", () => {
  const cases: [string, Partial<Place>][] = [
    ["?match=abc", {}],
    ["?match=1234567890123", {}],
    ["?map=lotus", {}],
    ["?show=why", {}],
    ["?habit=971&show=clip&clip=1-1-1", {}],
    ["?view=sheet&player=v1c", {}],
    // A habit needs a map, a video and a form need a habit.
    ["?match=900001&habit=971&show=clip&clip=1-1-1", { match }],
    ["?match=900001&map=lotus&show=clip", { match, map }],
    ["?match=900001&map=lotus&show=tell", { match, map }],
    ["?match=900001&map=lotus&show=map", { match, map }],
    // A bad habit id, an uppercase map, a bad show value.
    ["?match=900001&map=LOTUS&habit=abc&show=other", { match, map }],
    ["?match=900001&map=lotus&habit=1234567890123", { match, map }],
    ["?match=900001&map=%20Lotus%20", { match, map }],
    // A clip without a video or a form, or in a bad format.
    ["?match=900001&map=lotus&habit=971&clip=2748744-3-12", { match, map, habit }],
    ["?match=900001&map=lotus&habit=971&show=why&clip=2748744-3-12", { match, map, habit, show: "why" }],
    ["?match=900001&map=lotus&habit=971&show=map&clip=2748744-3-12", { match, map, habit, show: "map" }],
    ["?match=900001&map=lotus&habit=971&show=clip&clip=2748744-3-123", { match, map, habit, show: "clip" }],
    ["?match=900001&map=lotus&habit=971&show=clip&clip=x1-1-1", { match, map, habit, show: "clip" }],
    ["?match=900001&map=lotus&habit=971&show=clip&clip=1-100-1", { match, map, habit, show: "clip" }],
    ["?match=900001&map=lotus&habit=971&show=tell&clip=1-100-1", { match, map, habit, show: "tell" }],
    // The sheet is not on a map, and a page is one of our players'. Names are as they are written.
    ["?match=900001&map=lotus&habit=971&show=why&view=sheet", { match, view: "sheet" }],
    ["?match=900001&view=sheet&player=oxy", { match, view: "sheet" }],
    ["?match=900001&view=sheet&player=toString", { match, view: "sheet" }],
    ["?match=900001&view=other&player=OXY", { match }],
    ["?match=900001&player=OXY", { match }],
    // After the match there is no map, no player and no video.
    ["?view=after&show=why", {}],
    ["?match=900001&view=After", { match }],
    ["?match=900001&view=after&map=lotus&habit=971&show=clip&clip=1-1-1&player=OXY", { match, view: "after" }],
    ["?match=900001&view=after-maps&show=tell", { match, view: "after-maps" }],
    // The match counts, then the team, then the league.
    ["?match=900001&team=5001&teams=masters-toronto", { match }],
    ["?match=abc&team=5001", { team }],
    ["?team=5001&teams=masters-toronto", { team }],
    ["?team=abc&teams=masters-toronto", { teams: "masters-toronto" }],
    ["?team=abc", {}],
    // A team has no lines to tell, no sheet and nothing after a match.
    ["?team=5001&map=lotus&habit=971&show=tell&clip=1-1-1", { team, map, habit }],
    ["?team=5001&view=sheet&player=OXY", { team }],
    ["?team=5001&view=after&show=why", { team, show: "why" }],
    ["?team=5001&map=lotus&view=after", { team, map }],
    // The table has numbers, and nothing else.
    ["?teams=%20GC-Brazil%20&map=lotus&habit=971&show=clip&clip=1-1-1", { teams: "gc-brazil" }],
    ["?teams=gc-brazil&show=tell", { teams: "gc-brazil" }],
  ];
  for (const [href, parts] of cases) assert.deepEqual(readPlace(href), at(parts), href);
});

test("hrefOf omits dependent parts that do not count", () => {
  assert.equal(hrefOf({}), "?");
  assert.equal(hrefOf({ map, habit, show: "clip", clip: "1-1-1" }), "?");
  assert.equal(hrefOf({ view: "sheet", player: "OXY" }), "?");
  assert.equal(hrefOf({ match, habit, show: "clip", clip: "1-1-1" }), "?match=900001");
  assert.equal(hrefOf({ match, player: "OXY" }), "?match=900001");
  assert.equal(hrefOf({ match, map: "LOTUS", show: "clip", clip: "1-1-1" }), "?match=900001&map=lotus");
  assert.equal(hrefOf({ match, map, show: "tell" }), "?match=900001&map=lotus");
  assert.equal(hrefOf({ match, map, habit, clip: "1-1-1" }), "?match=900001&map=lotus&habit=971");
  assert.equal(hrefOf({ match, map, habit, show: "why", clip: "1-1-1" }), "?match=900001&map=lotus&habit=971&show=why");
  assert.equal(hrefOf({ match, map, habit, show: "tell", view: "sheet" }), "?match=900001&view=sheet");
  assert.equal(hrefOf({ view: "after", show: "why" }), "?");
  assert.equal(hrefOf({ match, map, habit, show: "clip", clip: "1-1-1", view: "after", player: "OXY" }), "?match=900001&view=after");
  assert.equal(hrefOf({ team, map, habit, show: "tell", clip: "1-1-1" }), "?team=5001&map=lotus&habit=971");
  assert.equal(hrefOf({ team, view: "sheet", player: "OXY" }), "?team=5001");
  assert.equal(hrefOf({ team, view: "after", show: "why" }), "?team=5001&show=why");
  assert.equal(hrefOf({ match, team, teams: "gc-brazil" }), "?match=900001");
  assert.equal(hrefOf({ team, teams: "gc-brazil" }), "?team=5001");
  assert.equal(hrefOf({ teams: "gc-brazil", map, habit, show: "clip", clip: "1-1-1" }), "?teams=gc-brazil");
  assert.equal(hrefOf({ teams: "a&b=c" }), "?teams=a%26b%3Dc");
  assert.equal(hrefOf({ show: "why" }), "?");
});

test("settle resolves every invalid or missing screen to the closest valid one", () => {
  const facts: MatchFacts = {
    maps: ["ascent", "lotus", "icebox"],
    games: (m) => (m === "icebox" ? 0 : 3),
    habits: (m) => (m === "lotus" ? ["971", "972"] : []),
    clips: (m, player) => (m === "lotus" && player === "971" ? ["801001-1-4", "801001-1-9"] : []),
    sheet: true,
    players: ["OXY", "neT"],
    after: ["after", "after-maps"],
  };
  const empty: MatchFacts = { maps: [], games: () => 0, habits: () => [], clips: () => [], sheet: false, players: [], after: [] };
  const goes = (from: Partial<Place>, to: Partial<Place>, f: MatchFacts | null = facts) => assert.deepEqual(settle(at(from), f), at(to));

  // An unknown match: the opponents. A match without maps has no reasons, and without habits no sheet.
  goes({ match: "999999", map, habit, show: "clip", clip: "801001-1-4" }, {}, null);
  goes({ match, show: "why" }, { match }, empty);
  goes({ match, view: "sheet", player: "OXY" }, { match }, empty);
  // A habit without a map, an unknown map: the maps. An unknown player: the five.
  goes({ match, habit, show: "why" }, { match });
  goes({ match, map: "nowhere", habit, show: "why" }, { match });
  goes({ match, map, habit: "999", show: "why" }, { match, map });
  goes({ match, map, habit: "999", show: "tell" }, { match, map });
  goes({ match, map, habit: "999", show: "map" }, { match, map });
  goes({ match, map, show: "map" }, { match, map });
  // Reasons on a map without games: the five.
  goes({ match, map: "icebox", show: "why" }, { match, map: "icebox" });
  // A video without clips: the habit. A form does not need a clip.
  goes({ match, map, habit: "972", show: "clip", clip: "801001-1-4" }, { match, map, habit: "972" });
  goes({ match, map, habit: "972", show: "tell", clip: "801001-1-4" }, { match, map, habit: "972", show: "tell" });
  // An unknown clip goes, a known one stays.
  for (const show of ["clip", "tell"] as const) {
    goes({ match, map, habit, show, clip: "1-1-1" }, { match, map, habit, show });
    goes({ match, map, habit, show, clip: "801001-1-9" }, { match, map, habit, show, clip: "801001-1-9" });
  }
  goes({ match, map, habit: "972", show: "why", clip: "801001-1-4" }, { match, map, habit: "972", show: "why" });
  goes({ match, map, habit: "972", show: "map", clip: "801001-1-4" }, { match, map, habit: "972", show: "map" });
  // A page only of a player with a line; else the sheet.
  goes({ match, view: "sheet" }, { match, view: "sheet" });
  goes({ match, view: "sheet", player: "neT" }, { match, view: "sheet", player: "neT" });
  goes({ match, view: "sheet", player: "v1c" }, { match, view: "sheet" });
  // After the match: the other screen when this one has nothing to say, and the maps when neither has.
  for (const [view, other] of [["after", "after-maps"], ["after-maps", "after"]] as const) {
    goes({ match, view, show: "why" }, { match, view, show: "why" });
    goes({ match, view, show: "why" }, { match, view: other }, { ...facts, after: [other] });
    goes({ match, view, show: "why" }, { match }, { ...facts, after: [] });
  }
});

test("settle treats a team like a match, without a sheet and without anything after it", () => {
  const facts: MatchFacts = {
    maps: ["ascent", "lotus"],
    games: () => 2,
    habits: (m) => (m === "lotus" ? ["971"] : []),
    clips: () => ["801001-1-4"],
    sheet: false,
    players: [],
    after: [],
    numbers: true,
  };
  const goes = (from: Partial<Place>, to: Partial<Place>, f: MatchFacts | null = facts) => assert.deepEqual(settle(at(from), f), at(to));
  goes({ team }, { team });
  goes({ team, show: "why" }, { team, show: "why" });
  goes({ team, map: "nowhere", show: "why" }, { team });
  goes({ team, map, habit, show: "clip", clip: "801001-1-4" }, { team, map, habit, show: "clip", clip: "801001-1-4" });
  goes({ team, map, habit, show: "map", clip: "801001-1-4" }, { team, map, habit, show: "map" });
  goes({ team, map: "ascent", habit }, { team, map: "ascent" });
  goes({ team, map }, {}, null);
  // The numbers of a team come from the table: they are there without a map that opens, and may be missing with one.
  goes({ team, show: "why" }, { team, show: "why" }, { ...facts, maps: [] });
  goes({ team, map, show: "why" }, { team }, { ...facts, maps: [] });
  goes({ team, show: "why" }, { team }, { ...facts, numbers: false });
});

test("settleTeams leads to the screen that says most about a team, and to the table for an unknown address", () => {
  const facts: TableFacts = {
    leagues: ["vct-americas", "gc-brazil"],
    home: "vct-americas",
    leagueOf: (id) => ({ "79": "vct-americas", "5001": "gc-brazil", "5002": "vct-americas" })[id] ?? null,
    ours: (id) => id === "79",
    matchOf: (id) => (id === "5002" ? match : null),
  };
  const goes = (from: Partial<Place>, to: Partial<Place>) => assert.deepEqual(settleTeams(at(from), facts), at(to));
  goes({ teams: "gc-brazil" }, { teams: "gc-brazil" });
  goes({ teams: "gc-brazil", show: "why" }, { teams: "gc-brazil", show: "why" });
  // No league, an unknown one, and the start without match data: the table as it opens.
  for (const teams of ["", "nowhere", null]) goes({ teams }, { teams: "vct-americas" });
  goes({ teams: "nowhere", show: "why" }, { teams: "vct-americas", show: "why" });
  goes({ team }, { team });
  goes({ team, map, habit, show: "clip", clip: "1-1-1" }, { team, map, habit, show: "clip", clip: "1-1-1" });
  // An unknown team: the table. Our own team: its league. A team we have a match against: the same screen of the match.
  goes({ team: "999", map }, { teams: "vct-americas" });
  goes({ team: "79", map, show: "why" }, { teams: "vct-americas" });
  goes({ team: "5002" }, { match });
  goes({ team: "5002", map, habit, show: "why" }, { match, map, habit, show: "why" });
});

test("open: read only with a match, without a map or a view; written after match, before map; preserved with the reasons", () => {
  const cases: [string, Place][] = [
    ["?match=900001&open=lotus", at({ match, open: "lotus" })],
    ["?match=900001&open=lotus&show=why", at({ match, open: "lotus", show: "why" })],
    ["?match=900001&open=lotus&map=bind", at({ match, map: "bind" })],
    ["?match=900001&open=lotus&view=sheet", at({ match, view: "sheet" })],
    ["?team=5001&open=lotus", at({ team })],
    ["?open=lotus", at()],
    ["?match=900001&open=", at({ match })],
  ];
  for (const [search, place] of cases) assert.deepEqual(readPlace(search), place, search);
  assert.equal(hrefOf(at({ match, open: "lotus" })), "?match=900001&open=lotus");
  assert.equal(hrefOf(at({ match, open: "Lotus", show: "why" })), "?match=900001&open=lotus&show=why");
  assert.equal(hrefOf(at({ match, open: "lotus", map: "bind" })), "?match=900001&map=bind");
  assert.equal(hrefOf(at({ team, open: "lotus" })), "?team=5001");
});

test("open: an unknown map is dropped, a known one kept, and the record plays no part", () => {
  const f: MatchFacts = { maps: ["lotus", "bind"], games: () => 1, habits: () => [], clips: () => [], sheet: false, players: [], after: [] };
  assert.deepEqual(settle(at({ match, open: "lotus" }), f), at({ match, open: "lotus" }));
  assert.deepEqual(settle(at({ match, open: "icebox" }), f), at({ match }));
  assert.deepEqual(settle(at({ match, open: "lotus", show: "why" }), f), at({ match, open: "lotus", show: "why" }));
});
