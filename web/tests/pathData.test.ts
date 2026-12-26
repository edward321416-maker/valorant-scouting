import { test } from "node:test";
import assert from "node:assert/strict";
import { readMatchPath } from "../src/path/matchPath.ts";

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
