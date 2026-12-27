import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gridArea } from "../../../pipeline/reminders/areas.mjs";
import { readClose } from "../../src/path/close.ts";
import { madeUp, madeUpTeams, SPOTS } from "./made-up.mjs";

const { maps, size } = JSON.parse(readFileSync(new URL("../../public/models/areas.json", import.meta.url), "utf8"));
const areaAt = Object.fromEntries(Object.entries(maps).map(([map, data]) => [map, gridArea(data, size, (u, v) => [u, v])]));

test("every invented anchor is in its named area", () => {
  for (const [map, places] of Object.entries(SPOTS)) {
    for (const [name, point] of Object.entries(places)) assert.equal(areaAt[map](...point), name, `${map}: ${name}`);
  }
});

test("invented match and team habits have one point per evidence round and a pin in the named area", () => {
  const matchHabits = madeUp().flatMap(({ files }) => files["reminder_candidates.json"]?.candidates ?? []);
  const teamHabits = madeUpTeams().flatMap(({ file }) => file.habits);
  const floorByMap = Object.fromEntries(Object.keys(SPOTS).map((map) => [
    map,
    readClose(maps[map], JSON.parse(readFileSync(new URL(`../../public/models/close/${map}.json`, import.meta.url), "utf8"))),
  ]));
  assert.ok(matchHabits.length && teamHabits.length);
  const legacy = matchHabits.filter((h) => !("points" in h.spot));
  assert.ok(legacy.length && legacy.length < matchHabits.length);
  for (const h of [...matchHabits, ...teamHabits]) {
    const { u, v, near, points } = h.spot;
    const label = `${h.map}: ${h.area}`;
    assert.equal(areaAt[h.map](u, v), h.area, label);
    assert.ok(floorByMap[h.map].isFloor(u, v), label);
    if (legacy.includes(h)) {
      assert.equal(near, undefined, label);
      continue;
    }
    assert.equal(points.length, h.rounds_seen, label);
    assert.deepEqual(points[0], [u, v], label);
    assert.ok(points.every((p) => areaAt[h.map](...p) === h.area), label);
    assert.ok(points.every((p) => floorByMap[h.map].isFloor(...p)), label);
    const metres = maps[h.map].metres;
    const nearby = ([x, y], [a, b]) => Math.hypot(x - a, y - b) * metres <= 2;
    assert.equal(near, points.filter((p) => nearby([u, v], p)).length, label);
    assert.equal(near, Math.ceil(points.length * 0.75), label);
    assert.ok(points.slice(0, near).every(([x, y]) => Math.hypot(x - u, y - v) * metres <= 1.800001), label);
    assert.ok(points.slice(near).every(([x, y]) => {
      const d = Math.hypot(x - u, y - v) * metres;
      return d >= 3 && d <= 8;
    }), label);
  }
});
