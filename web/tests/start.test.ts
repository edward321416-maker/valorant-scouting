// Invented habits only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { habitId } from "../src/prep/noteSync.ts";
import { bestSideTime, landOnMap, landOnSide, startOf, type StartHabit } from "../src/prep/start.ts";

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

test("a link's side and time are kept only when its map is in this match or it names no map", () => {
  const xs = [h("lotus", "defense", 0), h("lotus", "defense", 0)];
  // Map from another match: fall back to the first map and choose side and time there.
  assert.deepEqual(startOf({ map: "pearl", side: "attack", win: "setup", habit: null }, xs, MAPS, "lotus"), { map: "lotus", side: "defense", win: "early", habit: null });
  // No map in the link: its side and time stay (the first map is what the page shows anyway).
  assert.deepEqual(startOf({ map: null, side: "attack", win: "setup", habit: null }, xs, MAPS, "lotus"), { map: "lotus", side: "attack", win: "setup", habit: null });
});

test("switching map keeps side and time when they have habits, else lands on the busiest side and time", () => {
  const xs = [h("lotus", "attack", 0), h("haven", "defense", 4), h("haven", "defense", 4), h("haven", "attack", 0)];
  assert.deepEqual(landOnMap(xs, "haven", "attack", "early"), { side: "attack", win: "early" });
  assert.deepEqual(landOnMap(xs, "haven", "attack", "setup"), { side: "defense", win: "setup" });
  assert.deepEqual(landOnMap(xs, "bind", "attack", "setup"), { side: "attack", win: "setup" }); // nothing there
});

test("switching side also switches the time when only the other time has habits", () => {
  const xs = [h("lotus", "attack", 0), h("lotus", "defense", 4)];
  assert.equal(landOnSide(xs, "lotus", "defense", "early"), "setup");
  assert.equal(landOnSide(xs, "lotus", "attack", "early"), "early");
  assert.equal(landOnSide(xs, "haven", "defense", "early"), "early"); // nothing on either time: keep it
  assert.equal(landOnSide([...xs, h("lotus", "defense", 0, "common")], "lotus", "defense", "early"), "early"); // a common habit counts
});

test("a later time window is a time of its own: it can be where a map starts, and where a side switch lands", () => {
  const xs = [h("bind", "defense", 1), h("bind", "attack", 4, "common")];
  assert.deepEqual(bestSideTime(xs, "bind"), { side: "defense", win: "20-40" });
  assert.equal(landOnSide(xs, "bind", "defense", "setup"), "20-40");
  assert.deepEqual(landOnMap(xs, "bind", "attack", "early"), { side: "attack", win: "setup" });
  assert.deepEqual(startOf({ map: "bind", side: "defense", win: "20-40", habit: null }, xs, ["bind"], "bind"), { map: "bind", side: "defense", win: "20-40", habit: null });
});

test("a time the match does not offer is not kept: the map opens on its best side and time", () => {
  const xs = [h("lotus", "attack", 0), h("lotus", "defense", 0), h("lotus", "defense", 0), h("haven", "attack", 4)];
  // No habit of the match is 20 to 40 seconds in, so the switch does not offer it.
  assert.deepEqual(startOf({ map: "lotus", side: "attack", win: "20-40", habit: null }, xs, MAPS, "lotus"), { map: "lotus", side: "defense", win: "early", habit: null });
  assert.deepEqual(startOf({ map: "lotus", side: "attack", win: "60-100", habit: null }, xs, MAPS, "lotus"), { map: "lotus", side: "defense", win: "early", habit: null });
  // One that is offered stays, even where this map has nothing then.
  const later = [...xs, h("haven", "attack", 1)];
  assert.deepEqual(startOf({ map: "lotus", side: "attack", win: "20-40", habit: null }, later, MAPS, "lotus"), { map: "lotus", side: "attack", win: "20-40", habit: null });
});
