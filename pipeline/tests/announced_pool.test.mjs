import test from "node:test";
import assert from "node:assert/strict";
import { buildMatchPrep } from "../match_prep.mjs";
import { validAnnouncement } from "../../web/src/prep/announced.ts";

const maps = ["alpha", "beta", "delta", "eta", "gamma", "theta", "zeta"];
const source = { published: "2031-01-02", url: "https://example.test/primer" };
const scope = { leagues: ["Example"], season: 2031 };
const asOf = { schema: 1, target_series_id: "next", cutoff_utc: "2031-01-03T00:00:00Z", scope };
const prep = (options = {}) => buildMatchPrep({
  asOf, usTeamId: "a", themTeamId: "b", targetStage: "Stage 2",
  announcements: [{ ...source, league: "Example", season: 2031, stage: "Stage 2", maps }],
  ...options,
});

test("an announcement supplies only the pool, after its UTC day and for an exact fixture", () => {
  const result = prep();
  assert.deepEqual(result.pool, { status: "known", stage: "Stage 2", source_series_id: null, maps, announced: source });
  assert.ok(result.maps.every(m => m.veto_this_stage.them.vetoes_seen === 0));
  for (const change of [
    { asOf: { ...asOf, cutoff_utc: "2031-01-03T01:00:00+02:00" } },
    { targetStage: "Stage 1" }, { targetLeague: "Elsewhere" },
    ...[{ ...scope, season: 2032 }, { ...scope, leagues: ["Other"] }, { ...scope, leagues: [] },
      { ...scope, leagues: ["Example", "Other"] }].map(scope => ({ asOf: { ...asOf, scope } })),
  ]) assert.equal(prep(change).pool.status, "unknown");
  assert.equal(prep({ targetLeague: "Example", asOf: { ...asOf, scope: { ...scope, leagues: ["Other", "Example"] } } }).pool.status, "known");
});

test("a complete prior veto wins and carries no announcement", () => {
  const actions = ["ban", "ban", "pick", "pick", "ban", "ban", "decider"].map((action, i) =>
    ({ action, team_id: i === 6 ? null : i % 2 ? "b" : "a", map: maps[i] }));
  const observed = (scheduled_start) => prep({
    series: [{ series_id: "old", event: "Example Stage 2", scheduled_start }],
    vetoBySeries: { old: { format: "best-of-3", actions } },
  }).pool;
  assert.deepEqual(observed("2031-01-01"), { status: "known", stage: "Stage 2", source_series_id: "old", maps });
  assert.deepEqual(observed(asOf.cutoff_utc).announced, source);
});

test("public and browser readers reject malformed or inconsistent announcements", () => {
  const data = prep();
  const valid = patch => validAnnouncement({ ...data, pool: { ...data.pool, ...patch } });
  assert.ok(valid({}));
  assert.ok(validAnnouncement({ pool: { status: "unknown" } }));
  for (const announced of [null, {}, { ...source, extra: true }, { ...source, published: "2031-02-30" },
    { ...source, published: "2031-01-03" }, { ...source, url: "http://example.test/" }]) assert.ok(!valid({ announced }));
  for (const patch of [{ status: "unknown" }, { source_series_id: "old" }, { maps: maps.slice(1) }]) assert.ok(!valid(patch));
});
