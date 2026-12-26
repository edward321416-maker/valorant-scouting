import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefOf, readPlace, settle, type Place } from "../src/path/route.ts";

test("readPlace and hrefOf round-trip every valid address", () => {
  const cases: [string, Place][] = [
    ["?", { match: null, map: null, why: false }],
    ["?match=900001", { match: "900001", map: null, why: false }],
    ["?match=900001&show=why", { match: "900001", map: null, why: true }],
    ["?match=900001&map=lotus", { match: "900001", map: "lotus", why: false }],
    ["?match=900001&map=lotus&show=why", { match: "900001", map: "lotus", why: true }],
  ];
  for (const [href, place] of cases) {
    assert.deepEqual(readPlace(href), place);
    assert.equal(hrefOf(place), href);
  }
  assert.deepEqual(readPlace(""), { match: null, map: null, why: false });
});

test("readPlace rejects bad values and ignores map or show without a match", () => {
  assert.deepEqual(readPlace("?match=abc"), { match: null, map: null, why: false });
  assert.deepEqual(readPlace("?match=1234567890123"), { match: null, map: null, why: false });
  assert.deepEqual(readPlace("?map=lotus"), { match: null, map: null, why: false });
  assert.deepEqual(readPlace("?show=why"), { match: null, map: null, why: false });
  assert.deepEqual(readPlace("?match=900001&map=LOTUS&show=other"), { match: "900001", map: "lotus", why: false });
  assert.deepEqual(readPlace("?match=900001&map="), { match: "900001", map: null, why: false });
});

test("settle resolves unknown match, unknown map and why on a map without games", () => {
  const match = {
    maps: ["ascent", "lotus", "icebox"],
    games: (map: string) => (map === "icebox" ? 0 : 3),
  };
  // Unknown match -> opponents
  assert.deepEqual(settle({ match: "999999", map: "lotus", why: true }, null), { match: null, map: null, why: false });
  assert.deepEqual(settle({ match: null, map: null, why: false }, match), { match: null, map: null, why: false });
  // Match maps and why these maps stay
  assert.deepEqual(settle({ match: "900001", map: null, why: false }, match), { match: "900001", map: null, why: false });
  assert.deepEqual(settle({ match: "900001", map: null, why: true }, match), { match: "900001", map: null, why: true });
  // Unknown map -> that match's maps without why
  assert.deepEqual(settle({ match: "900001", map: "nowhere", why: true }, match), { match: "900001", map: null, why: false });
  // Why on a map without games -> the five
  assert.deepEqual(settle({ match: "900001", map: "icebox", why: true }, match), { match: "900001", map: "icebox", why: false });
  // Why on a map with games stays
  assert.deepEqual(settle({ match: "900001", map: "lotus", why: true }, match), { match: "900001", map: "lotus", why: true });
  // Why on a match without maps -> that match's maps screen without why
  assert.deepEqual(settle({ match: "900001", map: null, why: true }, { maps: [], games: () => 0 }), {
    match: "900001",
    map: null,
    why: false,
  });
});
