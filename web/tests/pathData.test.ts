import { test } from "node:test";
import assert from "node:assert/strict";
import { readMatchPath, type CrowdGroup, type PathCrowd } from "../src/path/matchPath.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { crowdOf } from "../../pipeline/path/crowd.mjs";

const VALID = {
  schema_version: 1,
  kind: "match_path",
  target_series_id: "900001",
  team_id: "97",
  as_of: {},
  lineup: null,
  maps: {},
  crowd: {},
};

test("readMatchPath accepts a valid match_path object for the requested series", () => {
  assert.deepEqual(readMatchPath(VALID, "900001"), VALID);
});

test("readMatchPath returns null for wrong kind, schema, series or non-object fields", () => {
  assert.equal(readMatchPath(null, "900001"), null);
  assert.equal(readMatchPath([], "900001"), null);
  assert.equal(readMatchPath({ ...VALID, kind: "match_scenes" }, "900001"), null);
  assert.equal(readMatchPath({ ...VALID, schema_version: 2 }, "900001"), null);
  assert.equal(readMatchPath({ ...VALID, target_series_id: "900002" }, "900001"), null);
  assert.equal(readMatchPath({ ...VALID, maps: [] }, "900001"), null);
  assert.equal(readMatchPath({ ...VALID, crowd: null }, "900001"), null);
});

test("PathCrowd matches the field names and group values produced by pipeline crowdOf", () => {
  const mates: [number, number][] = [
    [0.1, 0.2],
    [0.3, 0.4],
    [0.5, 0.6],
    [0.7, 0.8],
  ];
  const attack: PathCrowd = crowdOf("attack", [
    { series: "801001", game: 1, round: 4, near: 2, spike: "A", mates },
  ]);
  const defense: PathCrowd = crowdOf("defense", [
    { series: "801002", game: 2, round: 9, near: 1, mates },
  ]);
  const groups = new Set<CrowdGroup>(["alone", "one_or_two", "most", "one", "two_or_more"]);

  assert.deepEqual(Object.keys(attack).sort(), ["any", "example", "group", "n", "rounds", "spike"]);
  assert.deepEqual(Object.keys(defense).sort(), ["any", "example", "group", "n", "rounds"]);
  assert.ok(attack.group !== null && groups.has(attack.group));
  assert.ok(defense.group !== null && groups.has(defense.group));
  assert.ok(attack.example !== null);
  assert.deepEqual(Object.keys(attack.example).sort(), ["game_number", "mates", "round", "series_id"]);
  assert.deepEqual(attack.example, { series_id: "801001", game_number: 1, round: 4, mates });
  assert.deepEqual(defense.example, { series_id: "801002", game_number: 2, round: 9, mates });
});
