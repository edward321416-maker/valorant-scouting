// JetBrains Junie wrote these tests for habit sentences.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crowdWords, doesLine, howOften, othersLine, othersShare, squaresOf, whenLine } from "../src/path/habitWords.ts";
import type { HabitFacts } from "../src/path/habitWords.ts";
import type { PathCrowd } from "../src/path/matchPath.ts";

const habit = (overrides: Partial<HabitFacts> = {}): HabitFacts => ({
  player: { name: "Lumen" },
  agent: "viper",
  side: "attack",
  ability: { name: "Snake Bite" },
  area: "A Lobby",
  window: { index: 0 },
  rounds_seen: 4,
  eligible_rounds: 10,
  rate: 0.4,
  kind: "own",
  league: { rate: 0.2, players: 15 },
  ...overrides,
});

const crowd = (overrides: Partial<PathCrowd> = {}): PathCrowd => ({
  rounds: 10,
  group: "alone",
  n: 6,
  any: 4,
  example: null,
  ...overrides,
});

test("whenLine names every window and both sides", () => {
  const cases = [
    [0, "When MOON attack, in the first 20 seconds", "When MOON defend, in the first 20 seconds"],
    [1, "When MOON attack, 20 to 40 seconds in", "When MOON defend, 20 to 40 seconds in"],
    [2, "When MOON attack, 40 to 60 seconds in", "When MOON defend, 40 to 60 seconds in"],
    [3, "When MOON attack, after a minute", "When MOON defend, after a minute"],
    [4, "When MOON attack, before the round starts", "When MOON defend, before the round starts"],
  ] as const;
  for (const [index, attack, defense] of cases) {
    assert.equal(whenLine("MOON", habit({ window: { index } })), attack);
    assert.equal(whenLine("MOON", habit({ side: "defense", window: { index } })), defense);
  }
});

test("doesLine uses the display name and before-round ability wording", () => {
  assert.equal(doesLine(habit()), "throws Snake Bite from A Lobby");
  assert.equal(doesLine(habit({ agent: "killjoy", ability: { name: "ALARMBOT" }, area: "B Main" })), "sets an Alarmbot from B Main");
  assert.equal(doesLine(habit({ agent: "kay/o", ability: { name: "ZERO/point" } })), "throws ZERO/point from A Lobby");
  assert.equal(doesLine(habit({ agent: "vyse", ability: { name: "Arc Rose" }, window: { index: 4 } })), "sets Arc Rose from A Lobby");
  assert.equal(doesLine(habit({ agent: "vyse", ability: { name: "Arc Rose" }, window: { index: 3 } })), "flashes from A Lobby");
  assert.equal(doesLine(habit({ ability: { name: "NEW THING" } })), "uses New Thing from A Lobby");
});

test("squares and frequency distinguish exact rounds from rounded squares", () => {
  assert.equal(squaresOf(habit({ rate: 0.44 })), 4);
  assert.equal(squaresOf(habit({ rate: 0.45 })), 5);
  assert.equal(squaresOf(habit({ rate: 0.95 })), 10);
  assert.equal(howOften(habit()), "About 4 of 10 rounds");
  assert.equal(howOften(habit({ rounds_seen: 19, eligible_rounds: 20, rate: 0.95 })), "Almost every round");
  assert.equal(howOften(habit({ rounds_seen: 5, eligible_rounds: 5, rate: 1 })), "Every round");
  assert.equal(howOften(habit({ rounds_seen: 0, rate: 0 })), "About 0 of 10 rounds");
});

for (const [rounds_seen, eligible_rounds, rate] of [[9, 10, 0.9], [47, 50, 0.94]] as const) {
  test(`howOften describes ${rounds_seen} of ${eligible_rounds} rounds as nine squares`, () => {
    assert.equal(howOften(habit({ rounds_seen, eligible_rounds, rate })), "About 9 of 10 rounds");
  });
}

test("othersLine uses the zero, absolute and relative limits", () => {
  const cases = [
    [0, "Other Vipers never do this."],
    [0.059, "Other Vipers almost never do this."],
    [0.06, "Other Vipers rarely do this."],
    [0.195, "Other Vipers rarely do this."],
    [0.2, "Other Vipers do this about half as often."],
    [0.32, "Other Vipers do this about half as often."],
    [0.325, "Other Vipers do this less often."],
    [0.445, "Other Vipers do this less often."],
    [0.45, "Other Vipers do this about as often."],
  ] as const;
  for (const [rate, expected] of cases) {
    assert.equal(othersLine(habit({ rate: 0.5, league: { rate, players: 15 } })), expected);
  }
  for (const kind of ["own", "mixed", "common"] as const) {
    assert.equal(othersLine(habit({ kind, rate: 0.5, league: { rate: 0.2, players: 15 } })),
      "Other Vipers do this about half as often.");
  }
  assert.equal(othersLine(habit({ league: { rate: null, players: 4 } })), "Other Vipers never do this.");
});

test("othersLine calls a small nonzero rate almost never", () => {
  assert.equal(othersLine(habit({ league: { rate: 0.01, players: 15 } })), "Other Vipers almost never do this.");
});

for (const kind of ["own", "mixed", "common"] as const) {
  test(`othersLine uses a plural subject for ${kind} with one other player`, () => {
    assert.equal(othersLine(habit({ kind, league: { rate: 0.2, players: 1 } })), "Other Vipers do this about half as often.");
  });
}

test("unknown comparisons say how many other players and use singular verbs", () => {
  assert.equal(othersLine(habit({ kind: "unknown", league: { rate: 0.1, players: 4 } })),
    "The 4 other Vipers here rarely do this.");
  const cases = [
    [0, "The one other Jett here never does this."],
    [0.059, "The one other Jett here almost never does this."],
    [0.1, "The one other Jett here rarely does this."],
    [0.2, "The one other Jett here does this about half as often."],
    [0.35, "The one other Jett here does this less often."],
    [0.45, "The one other Jett here does this about as often."],
  ] as const;
  for (const [rate, expected] of cases) {
    assert.equal(othersLine(habit({ agent: "jett", kind: "unknown", rate: 0.5, league: { rate, players: 1 } })), expected);
  }
});

test("agent plurals and absent league work in both comparison lines", () => {
  const cases = [
    ["viper", "Other Vipers never do this.", "Other Vipers: 0% of rounds, 2 players."],
    ["kay/o", "Other KAY/Os never do this.", "Other KAY/Os: 0% of rounds, 2 players."],
    ["raze", "Other Razes never do this.", "Other Razes: 0% of rounds, 2 players."],
    ["breach", "Other Breaches never do this.", "Other Breaches: 0% of rounds, 2 players."],
    ["phoenix", "Other Phoenixes never do this.", "Other Phoenixes: 0% of rounds, 2 players."],
    ["atlas", "Other Atlases never do this.", "Other Atlases: 0% of rounds, 2 players."],
    ["buzz", "Other Buzzes never do this.", "Other Buzzes: 0% of rounds, 2 players."],
    ["ash", "Other Ashes never do this.", "Other Ashes: 0% of rounds, 2 players."],
    ["QUIZ", "Other QUIZes never do this.", "Other QUIZes: 0% of rounds, 2 players."],
    ["BLiSH", "Other BLiSHes never do this.", "Other BLiSHes: 0% of rounds, 2 players."],
  ] as const;
  for (const [agent, line, share] of cases) {
    const h = habit({ agent, league: { rate: 0, players: 2 } });
    assert.equal(othersLine(h), line);
    assert.equal(othersShare(h), share);
  }
  for (const league of [undefined, null, { rate: 0.5, players: 0 }] as const) {
    const h = habit({ league });
    assert.equal(othersLine(h), "Nobody else plays Viper here.");
    assert.equal(othersShare(h), "Nobody else plays Viper here.");
  }
  assert.equal(othersShare(habit({ league: { rate: 0.035, players: 15 } })), "Other Vipers: 4% of rounds, 15 players.");
  assert.equal(othersShare(habit({ agent: "jett", league: { rate: 0.15, players: 1 } })), "The one other Jett: 15% of rounds.");
  assert.equal(othersShare(habit({ agent: "jett", league: { rate: null, players: 1 } })), "The one other Jett: 0% of rounds.");
});

test("missing crowd and places without a site have their own results", () => {
  const missing = { line: null, pieces: false, why: null };
  assert.deepEqual(crowdWords(habit(), undefined), missing);
  assert.deepEqual(crowdWords(habit(), null), missing);
  assert.deepEqual(crowdWords(habit(), crowd({ rounds: 0 })), missing);
  assert.deepEqual(crowdWords(habit({ area: "Mid Top" }), crowd({ group: null })), {
    line: "The other four, in a typical round.", pieces: true, why: null,
  });
});

test("each most frequent arrangement says often below 0.6 and usually at 0.6", () => {
  const cases = [
    ["attack", "alone", "The other four are often elsewhere.", "The other four are usually elsewhere.",
      "Lumen is alone there, 11 of 20 times.", "Lumen is alone there, 12 of 20 times."],
    ["defense", "alone", "Often nobody else is at C.", "Usually nobody else is at C.",
      "Lumen is alone at C, 11 of 20 times.", "Lumen is alone at C, 12 of 20 times."],
    ["attack", "one_or_two", "One or two others are often there too.", "One or two others are usually there too.",
      "One or two others are there too, 11 of 20 times.", "One or two others are there too, 12 of 20 times."],
    ["attack", "most", "Most of the team is often there too.", "Most of the team is usually there too.",
      "Most of the team is there too, 11 of 20 times.", "Most of the team is there too, 12 of 20 times."],
    ["defense", "one", "One more player is often at C.", "One more player is usually at C.",
      "One more player is at C, 11 of 20 times.", "One more player is at C, 12 of 20 times."],
    ["defense", "two_or_more", "Two or more others are often at C.", "Two or more others are usually at C.",
      "Two or more others are at C, 11 of 20 times.", "Two or more others are at C, 12 of 20 times."],
  ] as const;
  for (const [side, group, often, usually, oftenWhy, usuallyWhy] of cases) {
    const h = habit({ side, area: "C Long" });
    assert.deepEqual(crowdWords(h, crowd({ group, rounds: 20, n: 11 })), { line: often, pieces: true, why: oftenWhy });
    assert.deepEqual(crowdWords(h, crowd({ group, rounds: 20, n: 12 })), { line: usually, pieces: true, why: usuallyWhy });
  }
});

test("the 0.5 arrangement and 0.6 any-player boundaries choose the right summary", () => {
  const h = habit();
  assert.deepEqual(crowdWords(h, crowd({ rounds: 10, n: 5, any: 6 })), {
    line: "At least one more player is usually there too.", pieces: true, why: "At least one more player is there too, 6 of 10 times.",
  });
  assert.deepEqual(crowdWords(habit({ side: "defense", area: "B Main" }), crowd({ rounds: 10, n: 5, any: 6 })), {
    line: "At least one more player is usually at B.", pieces: true, why: "At least one more player is at B, 6 of 10 times.",
  });
  assert.deepEqual(crowdWords(h, crowd({ rounds: 100, n: 50, any: 59 })), {
    line: "It varies where the other four are.", pieces: false, why: "It varies where the other four are.",
  });
  assert.deepEqual(crowdWords(h, crowd({ n: null, any: null })), {
    line: "It varies where the other four are.", pieces: false, why: "It varies where the other four are.",
  });
  assert.deepEqual(crowdWords(h, crowd({ n: null, any: 6 })), {
    line: "At least one more player is usually there too.", pieces: true, why: "At least one more player is there too, 6 of 10 times.",
  });
});

test("attack spike sentences use only known sites and the 0.6 and 0.75 limits", () => {
  const h = habit();
  const cases = [
    [{ A: 2, B: 0, C: 0, none: 3, unknown: 5 }, "Lumen is alone there, 6 of 10 times."],
    [{ A: 3, B: 1, C: 0, none: 2, unknown: 4 }, "Lumen is alone there, 6 of 10 times. The spike then goes to A."],
    [{ A: 7, B: 3, C: 0, none: 0, unknown: 0 }, "Lumen is alone there, 6 of 10 times. The spike then goes to A more than B."],
    [{ A: 3, B: 2, C: 0, none: 1, unknown: 4 }, "Lumen is alone there, 6 of 10 times. The spike then goes to A more than B."],
    [{ A: 2, B: 2, C: 1, none: 2, unknown: 3 }, "Lumen is alone there, 6 of 10 times. It varies which site they then go to."],
    [{ A: 1, B: 1, C: 3, none: 0, unknown: 5 }, "Lumen is alone there, 6 of 10 times. The spike then goes to C more than A."],
    [{ A: 0, B: 0, C: 3, none: 2, unknown: 5 }, "Lumen is alone there, 6 of 10 times. The spike then goes to C."],
  ] as const;
  for (const [spike, why] of cases) {
    assert.deepEqual(crowdWords(h, crowd({ spike })), { line: "The other four are usually elsewhere.", pieces: true, why });
  }
});

test("spike counts are not used on defense or for the any-player summary", () => {
  const spike = { A: 3, B: 0, C: 0, none: 0, unknown: 0 };
  assert.deepEqual(crowdWords(habit({ side: "defense" }), crowd({ spike })), {
    line: "Usually nobody else is at A.", pieces: true, why: "Lumen is alone at A, 6 of 10 times.",
  });
  assert.deepEqual(crowdWords(habit(), crowd({ n: 5, any: 6, spike })), {
    line: "At least one more player is usually there too.", pieces: true, why: "At least one more player is there too, 6 of 10 times.",
  });
});

test("sentence functions do not change their inputs", () => {
  const h = habit();
  const c = crowd({ spike: { A: 3, B: 1, C: 0, none: 3, unknown: 3 } });
  const beforeH = JSON.stringify(h);
  const beforeC = JSON.stringify(c);
  Object.freeze(h.player);
  Object.freeze(h.ability);
  Object.freeze(h.window);
  if (h.league) Object.freeze(h.league);
  Object.freeze(h);
  if (c.spike) Object.freeze(c.spike);
  Object.freeze(c);
  whenLine("MOON", h);
  doesLine(h);
  squaresOf(h);
  howOften(h);
  othersLine(h);
  othersShare(h);
  crowdWords(h, c);
  assert.equal(JSON.stringify(h), beforeH);
  assert.equal(JSON.stringify(c), beforeC);
});
