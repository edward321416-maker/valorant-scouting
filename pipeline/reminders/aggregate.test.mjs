// Tests for the shared pipeline helpers. Synthetic input only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WINDOWS, asOfProblem, nearestCallout, normalizeKey } from "./aggregate.mjs";

const goodAsOf = () => ({
  schema: 1,
  target_series_id: "S",
  cutoff_utc: "2025-06-01T18:00:00.842Z",
  cutoff_source: "first_game_started_at",
  scope: { leagues: ["VCT Americas"], season: 2025 },
  included_series: 3,
  included_games: 8,
  fingerprint: "a".repeat(64),
});

test("a complete asof.json has no problem", () => {
  assert.equal(asOfProblem(goodAsOf()), null);
});

for (const [label, over] of [
  ["3 fields only", { included_series: undefined, included_games: undefined, scope: undefined, fingerprint: undefined, cutoff_source: undefined }],
  ["unknown field", { extra: 1 }],
  ["unknown scope field", { scope: { leagues: ["x"], season: 2025, z: 1 } }],
  ["0 series with games", { included_series: 0 }],
  ["fewer games than series", { included_series: 9 }],
  ["bad fingerprint", { fingerprint: "abc" }],
  ["bad cutoff", { cutoff_utc: "2025-06-01" }],
  ["impossible cutoff", { cutoff_utc: "2025-02-30T00:00:00Z" }],
  ["bad source", { cutoff_source: "x" }],
  ["no leagues", { scope: { leagues: [], season: 2025 } }],
]) {
  test(`an incomplete or malformed asof.json is refused: ${label}`, () => {
    const bad = { ...goodAsOf(), ...over };
    for (const k of Object.keys(bad)) if (bad[k] === undefined) delete bad[k];
    assert.equal(typeof asOfProblem(bad), "string");
  });
}

test("ability keys are normalised: ' Salvo ' and 'salvo' are one key", () => {
  assert.equal(normalizeKey(" Salvo "), normalizeKey("salvo"));
  assert.equal(normalizeKey("Guided  Salvo"), "guided salvo");
});

test("the nearest callout wins; none when there are no callouts", () => {
  const cs = [{ name: "A", x: 0, y: 0 }, { name: "B", x: 10, y: 10 }];
  assert.equal(nearestCallout(cs, 9, 8).name, "B");
  assert.equal(nearestCallout([], 1, 1), null);
});

test("the four timed windows follow each other from 0 s", () => {
  assert.equal(WINDOWS[0][0], 0);
  for (let i = 1; i < WINDOWS.length; i++) assert.equal(WINDOWS[i][0], WINDOWS[i - 1][1]);
});
