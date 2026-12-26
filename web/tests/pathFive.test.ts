import { test } from "node:test";
import assert from "node:assert/strict";
import { fiveOf, watchedOn } from "../src/path/five.ts";
import type { PathGone, PathMap } from "../src/path/matchPath.ts";

const FIVE = [
  { id: "1", name: "ash", agent: "jett" },
  { id: "2", name: "Birch", agent: "sova" },
  { id: "3", name: "cedar", agent: "omen" },
  { id: "4", name: "elm", agent: "killjoy" },
  { id: "5", name: "gum", agent: "kay/o" },
];

function pathMap(overrides: Partial<PathMap> = {}): PathMap {
  return {
    games: 5,
    in_a_row: 5,
    recent: [{ date: "2031-08-25T21:00:00.000Z", series_id: "801001", game_number: 1, opponent: "Blue Herons", five: FIVE }],
    gone: [],
    habits: [],
    ...overrides,
  };
}

test("fiveOf handles missing data and maps with no games", () => {
  assert.deepEqual(fiveOf("lotus", "Red Foxes", null, true), {
    title: "We have no line-ups for Lotus.",
    cards: [],
    fact: null,
    more: null,
    note: null,
  });
  assert.deepEqual(fiveOf("lotus", "Red Foxes", pathMap({ games: 0, in_a_row: 0, recent: [] }), true), {
    title: "Red Foxes have not played Lotus this season.",
    cards: [],
    fact: null,
    more: null,
    note: null,
  });
});

test("fiveOf formats all n = 0 streak sentences", () => {
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 1, in_a_row: 1 }), false).title, "On Lotus, expect these five");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 1, in_a_row: 1 }), false).fact, "Their five in the only game here");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 2, in_a_row: 2 }), false).fact, "The same five in both games");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 5, in_a_row: 5 }), false).fact, "The same five in all 5 games");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 8, in_a_row: 3 }), false).fact, "The same five in their last 3 games");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 5, in_a_row: 2 }), false).fact, "The same five in their last 2 games");
  assert.equal(fiveOf("lotus", "Red Foxes", pathMap({ games: 3, in_a_row: 1 }), false).fact, "Their five in the last game here");
});

test("fiveOf formats n = 1 and n = 2 gone players in same or different months", () => {
  const one = fiveOf(
    "lotus",
    "Red Foxes",
    pathMap({ gone: [{ id: "5", name: "gum", last_played: "2031-04-27T21:00:00.000Z" }] }),
    false,
  );
  assert.equal(one.title, "On Lotus, expect four of these five");
  assert.equal(one.fact, "gum last played in April.");

  const twoSame = fiveOf(
    "lotus",
    "Red Foxes",
    pathMap({
      gone: [
        { id: "4", name: "Brass", last_played: "2031-04-20T21:00:00.000Z" },
        { id: "5", name: "cobalt", last_played: "2031-04-27T21:00:00.000Z" },
      ],
    }),
    false,
  );
  assert.equal(twoSame.title, "On Lotus, expect three of these five");
  assert.equal(twoSame.fact, "Brass and cobalt last played in April.");

  const twoDiff = fiveOf(
    "lotus",
    "Red Foxes",
    pathMap({
      gone: [
        { id: "4", name: "gum", last_played: "2031-04-27T21:00:00.000Z" },
        { id: "5", name: "mira", last_played: "2031-05-12T21:00:00.000Z" },
      ],
    }),
    false,
  );
  assert.equal(twoDiff.title, "On Lotus, expect three of these five");
  assert.equal(twoDiff.fact, "gum last played in April, mira in May.");
});

test("fiveOf formats n = 3, 4 and 5 gone players", () => {
  const gone = (ids: string[]): PathGone[] => ids.map((id) => ({ id, name: `p${id}`, last_played: "2031-04-01T21:00:00.000Z" }));

  const three = fiveOf("lotus", "Red Foxes", pathMap({ gone: gone(["1", "2", "3"]) }), false);
  assert.equal(three.title, "On Lotus, we can't tell the five yet");
  assert.equal(three.fact, "Three of these five did not play their last match.");

  const four = fiveOf("lotus", "Red Foxes", pathMap({ gone: gone(["1", "2", "3", "4"]) }), false);
  assert.equal(four.title, "On Lotus, we can't tell the five yet");
  assert.equal(four.fact, "Four of these five did not play their last match.");

  const five = fiveOf("lotus", "Red Foxes", pathMap({ gone: gone(["1", "2", "3", "4", "5"]) }), false);
  assert.equal(five.title, "On Lotus, we can't tell the five yet");
  assert.equal(five.fact, "None of these five played their last match.");
});

test("watchedOn and fiveOf deduplicate repeated player habits and ignore gone players with habits", () => {
  const data = pathMap({
    gone: [{ id: "5", name: "gum", last_played: "2031-04-27T21:00:00.000Z" }],
    habits: [
      "1|lotus|attack|cloudburst|A Main|0",
      "1|lotus|defense|updraft|A Site|4",
      "2|lotus|defense|recon|B Main|0",
      "5|lotus|attack|flash|C Main|0",
    ],
  });
  assert.equal(watchedOn(null), 0);
  assert.equal(watchedOn(undefined), 0);
  assert.equal(watchedOn(data), 2);

  const view = fiveOf("lotus", "Red Foxes", data, true);
  assert.equal(view.more, "Orange: 2 players to watch.");
  assert.equal(view.note, "First match of the stage, so players may have changed.");
  assert.deepEqual(
    view.cards.map((c) => ({ id: c.id, watch: c.watch, gone: c.gone })),
    [
      { id: "1", watch: true, gone: false },
      { id: "2", watch: true, gone: false },
      { id: "3", watch: false, gone: false },
      { id: "4", watch: false, gone: false },
      { id: "5", watch: false, gone: true },
    ],
  );

  const oneWatched = fiveOf("lotus", "Red Foxes", pathMap({ habits: ["1|lotus|attack|cloudburst|A Main|0"] }), false);
  assert.equal(oneWatched.more, "Orange: 1 player to watch.");

  const none = fiveOf("lotus", "Red Foxes", pathMap({ habits: ["5|lotus|attack|flash|C Main|0"], gone: data.gone }), false);
  assert.equal(none.more, "No habit stands out here.");
  assert.equal(none.note, null);
});
