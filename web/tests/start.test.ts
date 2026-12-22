// Invented habits only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { habitId } from "../src/prep/noteSync.ts";
import { bestSideTime, startOf, type StartHabit } from "../src/prep/start.ts";

let k = 0;
const h = (map: string, side: "attack" | "defense", w: number, kind = "own"): StartHabit => ({
  player: { id: `p${++k}` }, map, side, ability: { key: "x" }, area: "A", window: { index: w }, kind,
});
const MAPS = ["lotus", "haven"];

test("on load, side and time are chosen together: the most habits that are not common", () => {
  // The NRG page: Lotus, NRG attacking, first 20 seconds (2 own) beats defense before the round (3 common).
  const nrg = [h("lotus", "attack", 0), h("lotus", "attack", 0), h("lotus", "defense", 0), h("lotus", "defense", 0, "common"),
    h("lotus", "defense", 4, "common"), h("lotus", "defense", 4, "common"), h("lotus", "defense", 4, "common"), h("lotus", "attack", 4, "common"), h("lotus", "attack", 4, "common")];
  assert.deepEqual(startOf({ map: null, side: "attack", win: null, habit: null }, nrg, MAPS, "lotus"), { map: "lotus", side: "attack", win: "early", habit: null });
  // The defense side wins when it has more own habits, though the old rule always started on attack.
  assert.deepEqual(bestSideTime([h("lotus", "attack", 4), h("lotus", "defense", 0), h("lotus", "defense", 0)], "lotus"), { side: "defense", win: "early" });
});

test("only common habits: the side and time with the most of them", () => {
  const xs = [h("haven", "attack", 4, "common"), h("haven", "defense", 0, "common"), h("haven", "defense", 0, "common")];
  assert.deepEqual(bestSideTime(xs, "haven"), { side: "defense", win: "early" });
  assert.deepEqual(bestSideTime([], "haven"), { side: "attack", win: "setup" });
});

test("a link's own map, side and time are kept when it names a time", () => {
  const xs = [h("lotus", "attack", 0), h("haven", "defense", 4)];
  assert.deepEqual(startOf({ map: "haven", side: "attack", win: "early", habit: null }, xs, MAPS, "lotus"), { map: "haven", side: "attack", win: "early", habit: null });
  assert.equal(startOf({ map: "nowhere", side: "attack", win: "early", habit: null }, xs, MAPS, "lotus").map, "lotus");
});

test("a link with ?habit= takes map, side and time from the habit, whatever else it says", () => {
  const target = h("haven", "defense", 4);
  const xs = [h("lotus", "attack", 0), target];
  const id = habitId(target);
  assert.deepEqual(startOf({ map: "lotus", side: "attack", win: "early", habit: id }, xs, MAPS, "lotus"), { map: "haven", side: "defense", win: "setup", habit: id });
  // An unknown habit opens nothing.
  assert.equal(startOf({ map: "lotus", side: "attack", win: "early", habit: "gone" }, xs, MAPS, "lotus").habit, null);
});
