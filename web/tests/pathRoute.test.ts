import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefOf, readPlace, settle, type MatchFacts, type Place } from "../src/path/route.ts";

test("readPlace and hrefOf round-trip every valid address", () => {
  const cases: [string, Place][] = [
    ["?", { match: null, map: null, habit: null, show: null, clip: null }],
    ["?match=900001", { match: "900001", map: null, habit: null, show: null, clip: null }],
    ["?match=900001&show=why", { match: "900001", map: null, habit: null, show: "why", clip: null }],
    ["?match=900001&map=lotus", { match: "900001", map: "lotus", habit: null, show: null, clip: null }],
    ["?match=900001&map=lotus&show=why", { match: "900001", map: "lotus", habit: null, show: "why", clip: null }],
    ["?match=900001&map=lotus&habit=971", { match: "900001", map: "lotus", habit: "971", show: null, clip: null }],
    ["?match=900001&map=lotus&habit=971&show=why", { match: "900001", map: "lotus", habit: "971", show: "why", clip: null }],
    ["?match=900001&map=lotus&habit=971&show=clip", { match: "900001", map: "lotus", habit: "971", show: "clip", clip: null }],
    [
      "?match=900001&map=lotus&habit=971&show=clip&clip=2748744-3-12",
      { match: "900001", map: "lotus", habit: "971", show: "clip", clip: "2748744-3-12" },
    ],
  ];
  for (const [href, place] of cases) {
    assert.deepEqual(readPlace(href), place);
    assert.equal(hrefOf(place), href);
  }
  assert.deepEqual(readPlace(""), { match: null, map: null, habit: null, show: null, clip: null });
});

test("readPlace rejects bad values and drops parameters that depend on missing ones", () => {
  const empty: Place = { match: null, map: null, habit: null, show: null, clip: null };
  assert.deepEqual(readPlace("?match=abc"), empty);
  assert.deepEqual(readPlace("?match=1234567890123"), empty);
  assert.deepEqual(readPlace("?map=lotus"), empty);
  assert.deepEqual(readPlace("?show=why"), empty);
  assert.deepEqual(readPlace("?habit=971&show=clip&clip=1-1-1"), empty);

  // Habit without a map is ignored; show=clip without a habit is ignored.
  assert.deepEqual(readPlace("?match=900001&habit=971&show=clip&clip=1-1-1"), {
    match: "900001",
    map: null,
    habit: null,
    show: null,
    clip: null,
  });
  // Bad habit id, uppercase map, bad show value.
  assert.deepEqual(readPlace("?match=900001&map=LOTUS&habit=abc&show=other"), {
    match: "900001",
    map: "lotus",
    habit: null,
    show: null,
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=1234567890123"), {
    match: "900001",
    map: "lotus",
    habit: null,
    show: null,
    clip: null,
  });
  // show=clip without habit is dropped.
  assert.deepEqual(readPlace("?match=900001&map=lotus&show=clip"), {
    match: "900001",
    map: "lotus",
    habit: null,
    show: null,
    clip: null,
  });
  // clip without show=clip or with bad format is dropped.
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=971&clip=2748744-3-12"), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: null,
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=971&show=why&clip=2748744-3-12"), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "why",
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=971&show=clip&clip=2748744-3-123"), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "clip",
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=%20Lotus%20"), {
    match: "900001",
    map: "lotus",
    habit: null,
    show: null,
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=971&show=clip&clip=x1-1-1"), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "clip",
    clip: null,
  });
  assert.deepEqual(readPlace("?match=900001&map=lotus&habit=971&show=clip&clip=1-100-1"), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "clip",
    clip: null,
  });
});

test("hrefOf omits dependent parts that do not count", () => {
  assert.equal(hrefOf({}), "?");
  assert.equal(hrefOf({ map: "lotus", habit: "971", show: "clip", clip: "1-1-1" }), "?");
  assert.equal(hrefOf({ match: "900001", habit: "971", show: "clip", clip: "1-1-1" }), "?match=900001");
  assert.equal(hrefOf({ match: "900001", map: "LOTUS", show: "clip", clip: "1-1-1" }), "?match=900001&map=lotus");
  assert.equal(hrefOf({ match: "900001", map: "lotus", habit: "971", clip: "1-1-1" }), "?match=900001&map=lotus&habit=971");
  assert.equal(
    hrefOf({ match: "900001", map: "lotus", habit: "971", show: "why", clip: "1-1-1" }),
    "?match=900001&map=lotus&habit=971&show=why",
  );
});

test("settle resolves every invalid or missing screen to the closest valid one", () => {
  const facts: MatchFacts = {
    maps: ["ascent", "lotus", "icebox"],
    games: (map) => (map === "icebox" ? 0 : 3),
    habits: (map) => (map === "lotus" ? ["971", "972"] : []),
    clips: (map, player) => (map === "lotus" && player === "971" ? ["801001-1-4", "801001-1-9"] : []),
  };
  const emptyMatch: MatchFacts = { maps: [], games: () => 0, habits: () => [], clips: () => [] };

  // Unknown match -> opponents
  assert.deepEqual(settle({ match: "999999", map: "lotus", habit: "971", show: "clip", clip: "801001-1-4" }, null), {
    match: null,
    map: null,
    habit: null,
    show: null,
    clip: null,
  });
  // Match without maps + show=why -> maps without why
  assert.deepEqual(settle({ match: "900001", map: null, habit: null, show: "why", clip: null }, emptyMatch), {
    match: "900001",
    map: null,
    habit: null,
    show: null,
    clip: null,
  });
  // Habit without map -> maps
  assert.deepEqual(settle({ match: "900001", map: null, habit: "971", show: "why", clip: null }, facts), {
    match: "900001",
    map: null,
    habit: null,
    show: null,
    clip: null,
  });
  // Unknown map (with or without habit) -> maps
  assert.deepEqual(settle({ match: "900001", map: "nowhere", habit: "971", show: "why", clip: null }, facts), {
    match: "900001",
    map: null,
    habit: null,
    show: null,
    clip: null,
  });
  // Why on a map without games -> the five
  assert.deepEqual(settle({ match: "900001", map: "icebox", habit: null, show: "why", clip: null }, facts), {
    match: "900001",
    map: "icebox",
    habit: null,
    show: null,
    clip: null,
  });
  // Unknown player -> the five (show and clip gone)
  assert.deepEqual(settle({ match: "900001", map: "lotus", habit: "999", show: "why", clip: null }, facts), {
    match: "900001",
    map: "lotus",
    habit: null,
    show: null,
    clip: null,
  });
  // show=clip on a habit without clips -> the habit
  assert.deepEqual(settle({ match: "900001", map: "lotus", habit: "972", show: "clip", clip: "801001-1-4" }, facts), {
    match: "900001",
    map: "lotus",
    habit: "972",
    show: null,
    clip: null,
  });
  // Unknown clip -> show=clip without clip
  assert.deepEqual(settle({ match: "900001", map: "lotus", habit: "971", show: "clip", clip: "1-1-1" }, facts), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "clip",
    clip: null,
  });
  // Known clip stays
  assert.deepEqual(settle({ match: "900001", map: "lotus", habit: "971", show: "clip", clip: "801001-1-9" }, facts), {
    match: "900001",
    map: "lotus",
    habit: "971",
    show: "clip",
    clip: "801001-1-9",
  });
  // Known habit + show=why stays and drops any clip
  assert.deepEqual(settle({ match: "900001", map: "lotus", habit: "972", show: "why", clip: "801001-1-4" }, facts), {
    match: "900001",
    map: "lotus",
    habit: "972",
    show: "why",
    clip: null,
  });
});
