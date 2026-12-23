import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO, cardHref, hrefOf, readRoute, stepOf } from "../src/prep/route.ts";

test("step 1, 2 and 3 from the address", () => {
  assert.equal(readRoute("").match, null);
  assert.equal(readRoute("?example=1").match, null);
  assert.equal(readRoute("?example=1").example, true);
  const two = readRoute("?match=2843066");
  assert.equal(two.match, "2843066");
  assert.equal(stepOf(two, ["bind", "haven"], null), "maps");
  const three = readRoute("?match=2843066&map=Haven&side=defense&win=20-40");
  assert.deepEqual([three.map, three.side, three.win], ["haven", "defense", "20-40"]);
  assert.equal(stepOf(three, ["bind", "haven"], null), "map");
  // A habit opens its own map, even without ?map=.
  assert.equal(stepOf(readRoute("?match=1&habit=x"), ["bind"], "bind"), "map");
});

test("unknown or bad parts fall back to defaults; an unknown map is the maps of the match", () => {
  assert.equal(readRoute("?match=abc").match, null);
  assert.equal(readRoute("?match=").match, null);
  const r = readRoute("?match=1&map=pearl&side=up&win=later&view=print&habit=");
  assert.deepEqual([r.side, r.win, r.view, r.habit], ["attack", null, "prep", null]);
  assert.equal(stepOf(r, ["bind"], null), "maps");
  assert.equal(stepOf(readRoute("?match=1&habit=gone"), ["bind"], null), "maps");
  assert.equal(stepOf(readRoute("?match=1&habit=gone&map=bind"), ["bind"], null), "map");
});

test("win=setup and win=early keep their meaning", () => {
  assert.equal(readRoute("?match=1&win=setup").win, "setup");
  assert.equal(readRoute("?match=1&win=early").win, "early");
});

test("addresses from before the steps mean the demo match and open what they opened", () => {
  for (const q of ["?map=lotus", "?side=defense", "?win=early", "?habit=x", "?player=OXY", "?view=sheet", "?example=1&map=lotus"]) {
    const r = readRoute(q);
    assert.equal(r.match, DEMO, q);
    assert.equal(r.legacy, true, q);
    assert.equal(stepOf(r, ["lotus"], null), "map", q); // the old page always showed a map
  }
  assert.equal(readRoute("?example=1&map=lotus").example, true);
  assert.equal(readRoute("?example=1").legacy, false);
  assert.equal(readRoute("?match=2843066&map=lotus").legacy, false);
});

test("the page writes the address back in a fixed order, and reads what it wrote", () => {
  const a = { match: "7", step: "map" as const, map: "haven", side: "defense" as const, win: "setup" as const, habit: "h", player: "OXY", view: "sheet" as const, example: true };
  const href = hrefOf(a);
  assert.equal(href, "?match=7&map=haven&side=defense&win=setup&habit=h&player=OXY&view=sheet&example=1");
  const r = readRoute(href);
  assert.deepEqual([r.match, r.map, r.side, r.win, r.habit, r.player, r.view, r.example], ["7", "haven", "defense", "setup", "h", "OXY", "sheet", true]);
  // Step 2 leaves the map's own parts out; step 1 is just "?".
  assert.equal(hrefOf({ ...a, step: "maps", side: "attack" }), "?match=7&player=OXY&view=sheet&example=1");
  assert.equal(hrefOf({ match: null }), "?");
  assert.equal(hrefOf({ match: null, example: true }), "?example=1");
});

test("cards: the demo match opens with the example only while the coach has no notes of their own", () => {
  assert.equal(cardHref(DEMO, false), `?match=${DEMO}&example=1`);
  assert.equal(cardHref(DEMO, true), `?match=${DEMO}`);
  assert.equal(cardHref("2843066", false), "?match=2843066");
});
