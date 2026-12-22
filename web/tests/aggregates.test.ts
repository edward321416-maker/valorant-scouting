import { test } from "node:test";
import assert from "node:assert/strict";
import { asOfCompatible, parseReminderAggregates } from "../src/reminders/aggregates.ts";
import type { AsOfState } from "../src/reminders/aggregates.ts";
import { asOfWire } from "./fixtures.ts";

const ability = (o: Record<string, unknown> = {}) => ({
  key: "salvo", name: "Guided Salvo", slot: "ABILITY_2", casts: 10, rounds_with_cast: 5, areas: [["A Link", 8, 4]], co: [["A Link", 0, 3, 2]], outside_window: [1, 1], ...o,
});
const player = (o: Record<string, unknown> = {}) => ({ player_id: "p1", agent: "tejo", side: "defense", eligible_rounds: 20, abilities: [ability()], ...o });
const file = (players: unknown[] = [player()], o: Record<string, unknown> = {}) => ({
  schema_version: 1, kind: "reminder_aggregates", team_id: "T1", co_min_rounds: 2, maps: [{ map: "lotus", players }], ...o,
});

test("a valid file parses", () => {
  const f = parseReminderAggregates(file());
  assert.equal(f?.maps[0].players[0].eligibleRounds, 20);
  assert.equal(f?.rejected.length, 0);
});

test("wrong kind, version or team id invalidates the whole file", () => {
  assert.equal(parseReminderAggregates(file([player()], { kind: "x" })), null);
  assert.equal(parseReminderAggregates(file([player()], { schema_version: 2 })), null);
  assert.equal(parseReminderAggregates(file([player()], { team_id: "" })), null);
  assert.equal(parseReminderAggregates(null), null);
  assert.equal(parseReminderAggregates("text"), null);
});

const BAD: [string, Record<string, unknown>][] = [
  ["rounds above casts", { rounds_with_cast: 11 }],
  ["rounds above eligible", { rounds_with_cast: 21, casts: 30 }],
  ["negative casts", { casts: -1 }],
  ["NaN rounds", { rounds_with_cast: NaN }],
  ["fractional casts", { casts: 1.5 }],
  ["co rounds above cast rounds", { co: [["A Link", 0, 6, 2]] }],
  ["co below the stated minimum", { co: [["A Link", 0, 1, 1]] }],
  ["bad window index", { co: [["A Link", 4, 3, 2]] }],
  ["unknown area marker in co", { co: [["?", 0, 3, 2]] }],
  ["area casts above casts", { areas: [["A Link", 11, 4]] }],
  ["games above rounds", { co: [["A Link", 0, 3, 4]] }],
  ["games zero for a counted combination", { co: [["A Link", 0, 3, 0]] }],
  ["outside-window casts above casts", { outside_window: [11, 1] }],
  ["outside-window rounds above rounds", { outside_window: [1, 6] }],
  ["outside-window rounds above its casts", { outside_window: [1, 2] }],
  ["blank name", { name: "  " }],
  ["duplicate co entry", { co: [["A Link", 0, 3, 2], ["A Link", 0, 2, 2]] }],
];
for (const [label, over] of BAD) {
  test(`invalid ability row is dropped, never repaired: ${label}`, () => {
    const f = parseReminderAggregates(file([player({ abilities: [ability(over)] })]));
    assert.equal(f?.maps[0].players[0].abilities.length, 0);
    assert.equal(f?.rejected.length, 1);
  });
}

test("duplicate player/agent/side rows are ambiguous: both dropped", () => {
  const f = parseReminderAggregates(file([player(), player({ eligible_rounds: 30 })]));
  assert.equal(f?.maps[0].players.length, 0);
});

test("duplicate ability keys inside one player are dropped; duplicate map names drop every copy", () => {
  const f = parseReminderAggregates(file([player({ abilities: [ability(), ability()] })]));
  assert.equal(f?.maps[0].players[0].abilities.length, 0);
  const g = parseReminderAggregates({ ...file(), maps: [file().maps[0], file().maps[0], file().maps[0]] });
  assert.equal(g?.maps.length, 0);
});

test("invalid eligible rounds drop the player", () => {
  for (const bad of [-1, NaN, Infinity, "5", null]) {
    assert.equal(parseReminderAggregates(file([player({ eligible_rounds: bad })]))?.maps[0].players.length, 0);
  }
});

test("rejections are structured so evidence can tell which row was dropped", () => {
  const f = parseReminderAggregates(file([player(), player({ eligible_rounds: 30 }), player({ player_id: "p2", agent: "omen", abilities: [ability({ casts: -1 })] })]));
  const dup = f?.rejected.find((r) => r.reason.includes("duplicate"));
  assert.deepEqual([dup?.map, dup?.playerId, dup?.agent, dup?.side], ["lotus", "p1", "tejo", "defense"]);
  const bad = f?.rejected.find((r) => r.playerId === "p2");
  assert.equal(bad?.map, "lotus");
});

test("optional fields: files without name, games or outside_window parse with unknowns", () => {
  const f = parseReminderAggregates(file([player({ abilities: [{ key: "k", slot: "ABILITY_1", casts: 4, rounds_with_cast: 3, areas: [], co: [["A Link", 0, 2]] }] })]));
  const ab = f?.maps[0].players[0].abilities[0];
  assert.equal(ab?.name, null);
  assert.equal(ab?.outsideWindow, null);
  assert.equal(ab?.co[0].games, null);
});

test("ability keys are normalised before the duplicate check", () => {
  const f = parseReminderAggregates(file([player({ abilities: [ability({ key: "rare" }), ability({ key: " Rare " })] })]));
  assert.equal(f?.maps[0].players[0].abilities.length, 0);
  assert.equal(f?.rejected.length, 2);
});

test("co_dropped: optional count, 0 means the list is complete", () => {
  const f = parseReminderAggregates(file([player({ abilities: [ability({ co_dropped: 4 }), ability({ key: "b", slot: "ABILITY_1", co_dropped: 0 }), ability({ key: "c", slot: "GRENADE" })] })]));
  assert.deepEqual(f?.maps[0].players[0].abilities.map((a) => a.coDropped), [4, 0, null]);
  for (const bad of [-1, 1.5, NaN, "2"]) {
    assert.equal(parseReminderAggregates(file([player({ abilities: [ability({ co_dropped: bad })] })]))?.maps[0].players[0].abilities.length, 0);
  }
});

test("as_of: only an explicit null means full season; a missing key is unknown; a valid block is parsed", () => {
  assert.equal(parseReminderAggregates(file())?.asOf, "missing");
  assert.equal(parseReminderAggregates(file([player()], { as_of: null }))?.asOf, null);
  const asOf = parseReminderAggregates(file([player()], { as_of: asOfWire() }))?.asOf;
  assert.ok(asOf && asOf !== "missing");
  assert.equal(asOf.cutoffUtc, "2025-06-01T18:00:00Z");
  assert.equal(asOf.fingerprint, "a".repeat(64));
  assert.equal(asOf.scope.season, 2025);
  assert.deepEqual(asOf.scope.leagues, ["VCT Americas"]);
});

const BAD_ASOF: [string, Record<string, unknown>][] = [
  ["schema 2", { schema: 2 }],
  ["blank series", { target_series_id: " " }],
  ["cutoff without Z", { cutoff_utc: "2025-06-01T18:00:00+09:00" }],
  ["cutoff not a date", { cutoff_utc: "2025-02-30T00:00:00Z" }],
  ["unknown source", { cutoff_source: "guess" }],
  ["no leagues", { scope: { leagues: [], season: 2025 } }],
  ["blank league", { scope: { leagues: [" "], season: 2025 } }],
  ["fractional season", { scope: { leagues: ["VCT Americas"], season: 2025.5 } }],
  ["negative series count", { included_series: -1 }],
  ["NaN games", { included_games: NaN }],
  ["unknown top-level field", { extra: 1 }],
  ["unknown scope field", { scope: { leagues: ["VCT Americas"], season: 2025, region: "x" } }],
  ["0 series but games", { included_series: 0, included_games: 5 }],
  ["series but 0 games", { included_series: 3, included_games: 0 }],
  ["fewer games than series", { included_series: 10, included_games: 4 }],
  ["short fingerprint", { fingerprint: "abc" }],
  ["uppercase fingerprint", { fingerprint: "A".repeat(64) }],
  ["non-hex fingerprint", { fingerprint: "g".repeat(64) }],
];
for (const [label, over] of BAD_ASOF) {
  test(`a malformed as_of rejects the whole file: ${label}`, () => {
    assert.equal(parseReminderAggregates(file([player()], { as_of: asOfWire(over) })), null);
  });
}
test("as_of that is not an object rejects the file", () => {
  for (const v of ["x", 5, [], true]) assert.equal(parseReminderAggregates(file([player()], { as_of: v })), null);
});

test("sources are compatible only when their as-of state is known and identical", () => {
  const cutWith = (over: Record<string, unknown>): AsOfState => {
    const f = parseReminderAggregates(file([player()], { as_of: asOfWire(over) }));
    assert.ok(f && f.asOf && f.asOf !== "missing");
    return { state: "cutoff", info: f.asOf };
  };
  const cut = (fp: string) => cutWith({ fingerprint: fp });
  assert.equal(asOfCompatible(cut("a".repeat(64)), cutWith({ target_series_id: "S-OTHER" })), false); // same fingerprint, other target
  assert.equal(asOfCompatible(cut("a".repeat(64)), cutWith({ cutoff_utc: "2025-06-02T18:00:00Z" })), false); // same fingerprint, other cutoff
  const full: AsOfState = { state: "full-season" };
  const unknown: AsOfState = { state: "unknown" };
  assert.equal(asOfCompatible(cut("a".repeat(64)), cut("a".repeat(64))), true);
  assert.equal(asOfCompatible(cut("a".repeat(64)), cut("b".repeat(64))), false);
  assert.equal(asOfCompatible(full, full), true);
  assert.equal(asOfCompatible(full, cut("a".repeat(64))), false);
  assert.equal(asOfCompatible(unknown, unknown), false);
  assert.equal(asOfCompatible(unknown, full), false);
});

test("0 series and 0 games is a valid (empty) as_of", () => {
  assert.ok(parseReminderAggregates(file([player()], { as_of: asOfWire({ included_series: 0, included_games: 0 }) })));
});

test("areas_dropped: optional count", () => {
  const f = parseReminderAggregates(file([player({ abilities: [ability({ areas_dropped: 2 }), ability({ key: "b", slot: "ABILITY_1" })] })]));
  assert.deepEqual(f?.maps[0].players[0].abilities.map((a) => a.areasDropped), [2, null]);
  assert.equal(parseReminderAggregates(file([player({ abilities: [ability({ areas_dropped: -1 })] })]))?.maps[0].players[0].abilities.length, 0);
});

const ctxWire = (o: Record<string, unknown> = {}) => ({ last_series_id: "S1", last_lineup: ["p1", "p2"], pool_maps: ["lotus", "haven"], stage: "VCT Americas - Stage 2 2025", ...o });

test("team_context: absent or null is unknown; a valid block is parsed", () => {
  assert.equal(parseReminderAggregates(file())?.context, null);
  assert.equal(parseReminderAggregates(file([player()], { team_context: null }))?.context, null);
  const c = parseReminderAggregates(file([player()], { team_context: ctxWire() }))?.context;
  assert.deepEqual(c?.lastLineup, ["p1", "p2"]);
  assert.deepEqual(c?.poolMaps, ["lotus", "haven"]);
  assert.equal(c?.lastSeriesId, "S1");
});

for (const [label, over] of [
  ["empty lineup", { last_lineup: [] }],
  ["blank player", { last_lineup: [" "] }],
  ["duplicate player", { last_lineup: ["p1", "p1"] }],
  ["empty pool", { pool_maps: [] }],
  ["blank map", { pool_maps: [""] }],
  ["blank series", { last_series_id: " " }],
  ["unknown field", { extra: 1 }],
  ["lineup not a list", { last_lineup: "p1" }],
] as [string, Record<string, unknown>][]) {
  test(`a malformed team_context rejects the file: ${label}`, () => {
    assert.equal(parseReminderAggregates(file([player()], { team_context: ctxWire(over) })), null);
  });
}
