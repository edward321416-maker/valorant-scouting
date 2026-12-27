import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefOf, readPlace, settle, type MatchFacts, type Place } from "../src/path/route.ts";

/** A place with only these parts set. */
const at = (parts: Partial<Place> = {}): Place => ({ match: null, map: null, habit: null, show: null, clip: null, view: null, player: null, ...parts });
const match = "900001";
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
    // A bad habit id, an uppercase map, a bad show value.
    ["?match=900001&map=LOTUS&habit=abc&show=other", { match, map }],
    ["?match=900001&map=lotus&habit=1234567890123", { match, map }],
    ["?match=900001&map=%20Lotus%20", { match, map }],
    // A clip without a video or a form, or in a bad format.
    ["?match=900001&map=lotus&habit=971&clip=2748744-3-12", { match, map, habit }],
    ["?match=900001&map=lotus&habit=971&show=why&clip=2748744-3-12", { match, map, habit, show: "why" }],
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
