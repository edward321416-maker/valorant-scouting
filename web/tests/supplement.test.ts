// Fail-closed behaviour of the supplemental join, provenance, aggregate-only rows, windows and sides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAbilityEvidence, castRoundShare, isValid, recurrenceRate, recurringSetups } from "../src/reminders/evidence.ts";
import { WINDOWS, parseReminderAggregates } from "../src/reminders/aggregates.ts";
import { aggAbility, aggPlayer, aggregates, asOfWire, mapReport, supplemented, tendency, util } from "./fixtures.ts";

const rows = () => mapReport([util()], [tendency()]); // v2 has a tendency with eligible 12; the supplement must not inherit it
const first = (agg: Parameters<typeof supplemented>[0], team = "T1", m = rows()) => buildAbilityEvidence(m, supplemented(agg, team))[0];
const closed = (e: ReturnType<typeof first>, code: string) => {
  assert.equal(e.eligibleRounds, null, "no denominator");
  assert.deepEqual(e.setups, []);
  assert.equal(e.setup, null);
  assert.equal(recurrenceRate(e), null);
  assert.equal(castRoundShare(e), null);
  assert.equal(e.provenance, "unavailable");
  assert.ok(e.diagnostics.includes(code), `expected ${code}, got ${e.diagnostics.join(",")}`);
  assert.deepEqual(recurringSetups([e]), []);
};

test("v2-only mode is explicit: default and {mode:'v2-only'} use the legacy link", () => {
  for (const opts of [undefined, { supplement: { mode: "v2-only" as const } }]) {
    const e = buildAbilityEvidence(rows(), opts)[0];
    assert.equal(e.provenance, "v2-legacy");
    assert.equal(e.eligibleRounds, 12);
  }
});

test("supplement with the right team joins by ID and reports its provenance", () => {
  const e = first(aggregates([aggPlayer()]));
  assert.equal(e.provenance, "v2+aggregate");
  assert.equal(e.eligibleRounds, 20);
  assert.deepEqual(e.diagnostics, []);
});

test("wrong team, blank team and blank aggregate team fail closed", () => {
  closed(first(aggregates([aggPlayer()]), "OTHER"), "supplement_wrong_team");
  closed(first(aggregates([aggPlayer()]), ""), "supplement_team_unspecified");
  closed(first(aggregates([aggPlayer()]), "  "), "supplement_team_unspecified");
  const blankAgg = aggregates([aggPlayer()]);
  blankAgg.teamId = "";
  closed(first(blankAgg, ""), "supplement_team_unspecified");
});

test("supplement requested but unavailable fails closed and never falls back to the legacy link", () => {
  closed(first(null), "supplement_unavailable");
});

test("missing map, missing player and rejected rows fail closed (no legacy inference)", () => {
  const noMap = aggregates([aggPlayer()]);
  noMap.maps[0].map = "other";
  closed(first(noMap), "aggregate_missing_map");
  closed(first(aggregates([])), "aggregate_missing_player");
  const rej = aggregates([]);
  rej.rejected.push({ map: "fixture", playerId: "p1", agent: "tejo", side: "defense", reason: "duplicate" });
  closed(first(rej), "aggregate_rejected");
});

test("a duplicated player row in the file (dropped by the parser) fails closed", () => {
  const player = { player_id: "p1", agent: "tejo", side: "defense", eligible_rounds: 20, abilities: [] };
  const file = { schema_version: 1, kind: "reminder_aggregates", team_id: "T1", co_min_rounds: 2, maps: [{ map: "fixture", players: [player, player] }] };
  closed(first(parseReminderAggregates(file)), "aggregate_rejected");
});

test("duplicate v2 rows for one player/agent/side/slot do not receive the player denominator", () => {
  const m = mapReport([util({ ability: "A" }), util({ ability: "B" })], []);
  for (const e of buildAbilityEvidence(m, supplemented(aggregates([aggPlayer()])))) closed(e, "ambiguous_v2_row");
});

test("stale files (casts or rounds differ from the v2 row) fail closed", () => {
  const e = first(aggregates([aggPlayer(20, [aggAbility({ casts: 41 })])]));
  closed(e, "aggregate_stale");
  assert.ok(!isValid(e));
});

test("player present but the ability is missing from the supplement fails closed", () => {
  closed(first(aggregates([aggPlayer(20, [aggAbility({ slot: "ABILITY_1", name: "Other" })])])), "aggregate_missing_ability");
  closed(first(aggregates([aggPlayer(20, [])])), "aggregate_missing_ability");
});

test("ability needs slot AND display name to match, and only one candidate", () => {
  closed(first(aggregates([aggPlayer(20, [aggAbility({ name: "Renamed" })])])), "aggregate_ability_unmatched");
  closed(first(aggregates([aggPlayer(20, [aggAbility({ name: null })])])), "aggregate_ability_unmatched");
  closed(first(aggregates([aggPlayer(20, [aggAbility(), aggAbility({ key: "salvo2" })])])), "aggregate_ability_ambiguous");
});

test("tied top area stays unknown and does not fall back to the v2 top area", () => {
  const tie = aggAbility({ areas: [{ area: "A Link", casts: 10, rounds: 5 }, { area: "A Main", casts: 10, rounds: 5 }] });
  const e = first(aggregates([aggPlayer(20, [tie])]));
  assert.equal(e.overallCasterArea, null);
  assert.equal(e.provenance, "v2+aggregate");
  const unique = first(aggregates([aggPlayer()]));
  assert.equal(unique.overallCasterArea, "A Link");
});

test("an out-of-range or non-integer window in unparsed data is dropped without throwing", () => {
  for (const window of [4, -1, 1.5, NaN, Infinity]) {
    const bad = aggAbility({ co: [{ area: "B Link", window, rounds: 3, games: 2 }] });
    const e = first(aggregates([aggPlayer(20, [bad])]));
    assert.equal(e.setup, null);
    assert.ok(!isValid(e));
  }
});

test("v2 row with an unknown side is invalid and never defaults to defense", () => {
  const m = mapReport([util({ side: "both" as unknown as "attack" })], []);
  const [e] = buildAbilityEvidence(m, supplemented(aggregates([aggPlayer()])));
  assert.ok(!isValid(e));
  assert.equal(e.eligibleRounds, null);
  assert.ok(e.diagnostics.includes("unknown_side"));
  const [v2] = buildAbilityEvidence(m);
  assert.ok(!isValid(v2));
});

test("low-frequency abilities that exist only in the supplement are kept, with provenance", () => {
  const rare = aggAbility({ key: "rare", name: "Rare Thing", slot: "ABILITY_1", casts: 3, roundsWithCast: 2, areas: [{ area: "A Main", casts: 3, rounds: 2 }], co: [] });
  const out = buildAbilityEvidence(mapReport([util()], []), supplemented(aggregates([aggPlayer(20, [aggAbility(), rare])])));
  assert.equal(out.length, 2);
  const extra = out.find((e) => e.provenance === "aggregate-only")!;
  assert.equal(extra.ability, "Rare Thing");
  assert.equal(extra.totalCasts, 3);
  assert.equal(extra.roundsWithCast, 2);
  assert.equal(extra.eligibleRounds, 20);
  assert.equal(extra.playerName, "Fix");
  assert.ok(isValid(extra));
});

test("aggregate-only rows are never invented from zero data and never counted twice", () => {
  const zero = aggAbility({ key: "zero", name: "Zero", slot: "ABILITY_1", casts: 0, roundsWithCast: 0, areas: [], co: [] });
  const out = buildAbilityEvidence(mapReport([util()], []), supplemented(aggregates([aggPlayer(20, [aggAbility(), zero])])));
  assert.equal(out.length, 1); // the zero-cast ability is not turned into a row; the v2 row is not duplicated
  const twice = buildAbilityEvidence(mapReport([util(), util()], []), supplemented(aggregates([aggPlayer()])));
  assert.equal(twice.filter((e) => e.provenance === "aggregate-only").length, 0); // ambiguous v2 rows own the slot
});

test("a failed supplement produces no aggregate-only rows", () => {
  assert.equal(buildAbilityEvidence(mapReport([], []), supplemented(aggregates([aggPlayer()]), "OTHER")).length, 0);
  assert.equal(buildAbilityEvidence(mapReport([], []), supplemented(null)).length, 0);
});

test("casts after 100 s are reported separately; the four v2 windows keep their meaning", () => {
  assert.deepEqual(WINDOWS, [[0, 20], [20, 40], [40, 60], [60, 100]]);
  const e = first(aggregates([aggPlayer(20, [aggAbility({ outsideWindow: { casts: 6, rounds: 4 } })])]));
  assert.equal(e.outsideWindowCasts, 6);
  assert.equal(e.outsideWindowRounds, 4);
  assert.equal(e.totalCasts, 40); // total casts still include them
  const legacy = buildAbilityEvidence(rows())[0];
  assert.equal(legacy.outsideWindowCasts, null); // unknown in v2-only mode, not 0
});

test("outside-window counts above casts or rounds are invalid", () => {
  const e = first(aggregates([aggPlayer(20, [aggAbility({ outsideWindow: { casts: 41, rounds: 4 } })])]));
  assert.ok(!isValid(e));
});

test("single-match repeats are labelled, not presented as proven across matches", () => {
  const e = first(aggregates([aggPlayer()]));
  assert.equal(e.setups[0].gamesMatching, 3);
  assert.equal(e.setups[0].acrossMatches, true);
  assert.equal(e.setups[1].gamesMatching, 1);
  assert.equal(e.setups[1].acrossMatches, false);
  const unknown = first(aggregates([aggPlayer(20, [aggAbility({ co: [{ area: "B Link", window: 0, rounds: 7, games: null }] })])]));
  assert.equal(unknown.setups[0].acrossMatches, null);
});

test("games above rounds is invalid", () => {
  const e = first(aggregates([aggPlayer(20, [aggAbility({ co: [{ area: "B Link", window: 0, rounds: 3, games: 4 }] })])]));
  assert.ok(!isValid(e));
});

const rare = (o = {}) => aggAbility({ key: "rare", name: "Rare Thing", slot: "ABILITY_1", casts: 3, roundsWithCast: 2, areas: [{ area: "A Main", casts: 3, rounds: 2 }], co: [], ...o });
const extras = (m: ReturnType<typeof mapReport>, agg: ReturnType<typeof aggregates>) =>
  buildAbilityEvidence(m, supplemented(agg)).filter((e) => e.provenance === "aggregate-only");

test("a v2 row rejected for a malformed side still owns its ability: no aggregate-only twin on any side", () => {
  const badSide = util({ ability: "Rare Thing", slot: "ABILITY_1", n_casts: 3, n_rounds: 2, side: "attacker" as unknown as "attack" });
  const m = mapReport([badSide], []);
  const agg = aggregates([aggPlayer(20, [rare()]), aggPlayer(20, [rare()], { side: "attack" })]);
  assert.equal(extras(m, agg).length, 0);
  const out = buildAbilityEvidence(m, supplemented(agg));
  assert.equal(out.length, 1);
  assert.ok(!isValid(out[0]));
});

test("a valid v2 row claims only its own side", () => {
  const m = mapReport([util({ ability: "Rare Thing", slot: "ABILITY_1", n_casts: 3, n_rounds: 2, side: "defense" })], []);
  const agg = aggregates([aggPlayer(20, [rare()]), aggPlayer(20, [rare()], { side: "attack" })]);
  const e = extras(m, agg);
  assert.equal(e.length, 1);
  assert.equal(e[0].side, "attack");
});

test("aggregate-only is valid only below v2's own 5-cast cut", () => {
  const at = (casts: number) => buildAbilityEvidence(mapReport([], []), supplemented(aggregates([aggPlayer(20, [rare({ casts, roundsWithCast: Math.min(2, casts) })])])));
  const four = at(4)[0];
  assert.equal(four.provenance, "aggregate-only");
  assert.ok(isValid(four));
  const five = at(5)[0];
  assert.equal(five.provenance, "unavailable");
  assert.ok(five.diagnostics.includes("aggregate_only_over_cut"));
  assert.equal(five.eligibleRounds, null);
  assert.deepEqual(five.setups, []);
  assert.deepEqual(recurringSetups([five]), []);
  assert.equal(at(500)[0].provenance, "unavailable");
});

test("duplicate (player, agent, side) aggregate rows are rejected in the extra loop too, without the parser", () => {
  const agg = aggregates([aggPlayer(20, [rare()]), aggPlayer(25, [rare()])]);
  assert.equal(extras(mapReport([], []), agg).length, 0);
});

test("ability keys are normalised in the extra loop: ' rare ' and 'rare' are one key, so neither makes a row", () => {
  const agg = aggregates([aggPlayer(20, [rare(), rare({ key: " Rare ", slot: "ABILITY_2" })])]);
  assert.equal(extras(mapReport([], []), agg).length, 0);
});

test("setupsComplete says whether the setup list was cut", () => {
  const withDropped = (coDropped: number | null) => first(aggregates([aggPlayer(20, [aggAbility({ coDropped })])]));
  assert.equal(withDropped(0).setupsComplete, true);
  assert.equal(withDropped(3).setupsComplete, false);
  assert.equal(withDropped(null).setupsComplete, null);
  assert.equal(buildAbilityEvidence(rows())[0].setupsComplete, null);
});

test("as-of travels with the evidence", () => {
  const cut = parseReminderAggregates({ schema_version: 1, kind: "reminder_aggregates", team_id: "T1", co_min_rounds: 2, as_of: asOfWire(), maps: [{ map: "fixture", players: [{ player_id: "p1", agent: "tejo", side: "defense", eligible_rounds: 20, abilities: [{ key: "salvo", name: "Guided Salvo", slot: "ABILITY_2", casts: 40, rounds_with_cast: 10, areas: [], co: [] }] }] }] });
  const e = first(cut);
  assert.equal(e.asOf.state, "cutoff");
  assert.equal(e.asOf.state === "cutoff" && e.asOf.info.cutoffUtc, "2025-06-01T18:00:00Z");
  assert.equal(first(aggregates([aggPlayer()])).asOf.state, "full-season");
  assert.equal(buildAbilityEvidence(rows())[0].asOf.state, "unknown"); // v2-only snapshots carry no as-of
  assert.equal(first(aggregates([aggPlayer()]), "OTHER").asOf.state, "unknown"); // failed supplement: unknown
});

test("a file without the as_of key is unknown, not full season", () => {
  const f = parseReminderAggregates({ schema_version: 1, kind: "reminder_aggregates", team_id: "T1", co_min_rounds: 2, maps: [{ map: "fixture", players: [{ player_id: "p1", agent: "tejo", side: "defense", eligible_rounds: 20, abilities: [{ key: "salvo", name: "Guided Salvo", slot: "ABILITY_2", casts: 40, rounds_with_cast: 10, areas: [], co: [] }] }] }] });
  assert.equal(first(f).asOf.state, "unknown");
  assert.equal(first(aggregates([aggPlayer()])).asOf.state, "full-season"); // explicit null
});

test("aggregate-only over the cut is listed in issues as well as diagnostics", () => {
  const e = buildAbilityEvidence(mapReport([], []), supplemented(aggregates([aggPlayer(20, [rare({ casts: 9, roundsWithCast: 2 })])])))[0];
  assert.ok(e.diagnostics.includes("aggregate_only_over_cut"));
  assert.ok(e.issues.length > 0);
});

test("no silent loss: an invalid v2 side that blocks aggregate rows leaves a trace on its own row", () => {
  const badSide = util({ ability: "Rare Thing", slot: "ABILITY_1", n_casts: 3, n_rounds: 2, side: "attacker" as unknown as "attack" });
  const agg = aggregates([aggPlayer(20, [rare()]), aggPlayer(20, [rare()], { side: "attack" })]);
  const out = buildAbilityEvidence(mapReport([badSide], []), supplemented(agg));
  assert.equal(out.length, 1);
  assert.ok(out[0].diagnostics.includes("blocks_aggregate_only_row"));
});

test("no silent loss: skipped duplicate players, duplicate keys and invalid counts become unavailable rows with a code", () => {
  const m = mapReport([], []);
  const dupPlayers = buildAbilityEvidence(m, supplemented(aggregates([aggPlayer(20, [rare()]), aggPlayer(25, [rare()])])));
  assert.equal(dupPlayers.length, 2);
  assert.ok(dupPlayers.every((e) => e.provenance === "unavailable" && e.diagnostics.includes("aggregate_duplicate_player")));
  const dupKeys = buildAbilityEvidence(m, supplemented(aggregates([aggPlayer(20, [rare(), rare({ key: " Rare ", slot: "ABILITY_2" })])])));
  assert.equal(dupKeys.length, 2);
  assert.ok(dupKeys.every((e) => e.diagnostics.includes("aggregate_duplicate_key")));
  const badCount = buildAbilityEvidence(m, supplemented(aggregates([aggPlayer(20, [rare({ casts: NaN })])])));
  assert.equal(badCount.length, 1);
  assert.ok(badCount[0].diagnostics.includes("aggregate_invalid_count"));
});

test("two different keys in one slot are ambiguous for aggregate-only rows too", () => {
  const out = buildAbilityEvidence(mapReport([], []), supplemented(aggregates([aggPlayer(20, [rare(), rare({ key: "other", name: "Other" })])])));
  assert.equal(out.length, 2);
  assert.ok(out.every((e) => e.provenance === "unavailable" && e.diagnostics.includes("aggregate_ability_ambiguous")));
});

test("setupsComplete is false when an invalid setup was discarded, even if nothing was cut", () => {
  const bad = aggAbility({ coDropped: 0, co: [{ area: "B Link", window: 9, rounds: 3, games: 2 }, { area: "A Link", window: 0, rounds: 3, games: 2 }] });
  const e = first(aggregates([aggPlayer(20, [bad])]));
  assert.equal(e.setupsComplete, false);
});

// --- last lineup and map pool (a reminder may only cover those) ---------------------------------------

const ctx = (o: Partial<NonNullable<ReturnType<typeof aggregates>["context"]>> = {}) => ({ lastSeriesId: "S1", lastLineup: ["p1"], poolMaps: ["fixture"], stage: "Stage 2", ...o });
const withCtx = (players: Parameters<typeof aggregates>[0], c: ReturnType<typeof ctx> | null) => ({ ...aggregates(players), context: c });

test("player in the last lineup on a pool map: no flags, context known", () => {
  const e = first(withCtx([aggPlayer()], ctx()));
  assert.deepEqual(e.flags, []);
  assert.equal(e.contextKnown, true);
  assert.equal(recurringSetups([e]).length, 1);
});

test("a departed player is flagged not_in_last_lineup and never offered, but the row stays in the data", () => {
  const out = buildAbilityEvidence(mapReport([util()], []), supplemented(withCtx([aggPlayer()], ctx({ lastLineup: ["someone-else"] }))));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].flags, ["not_in_last_lineup"]);
  assert.ok(out[0].setups.length > 0); // data kept
  assert.deepEqual(recurringSetups(out), []);
});

test("a map outside the pool is flagged out_of_pool and never offered", () => {
  const e = first(withCtx([aggPlayer()], ctx({ poolMaps: ["lotus"] })));
  assert.deepEqual(e.flags, ["out_of_pool"]);
  assert.deepEqual(recurringSetups([e]), []);
  const both = first(withCtx([aggPlayer()], ctx({ poolMaps: ["lotus"], lastLineup: ["x"] })));
  assert.deepEqual([...both.flags].sort(), ["not_in_last_lineup", "out_of_pool"]);
});

test("aggregate-only rows are flagged too", () => {
  const out = buildAbilityEvidence(mapReport([], []), supplemented(withCtx([aggPlayer(20, [rare()])], ctx({ lastLineup: ["x"] }))));
  assert.equal(out[0].provenance, "aggregate-only");
  assert.deepEqual(out[0].flags, ["not_in_last_lineup"]);
});

test("without a context nothing can be flagged: contextKnown is false and requireContext refuses the rows", () => {
  const e = first(withCtx([aggPlayer()], null));
  assert.deepEqual(e.flags, []);
  assert.equal(e.contextKnown, false);
  assert.equal(recurringSetups([e]).length, 1);
  assert.deepEqual(recurringSetups([e], { requireContext: true }), []);
  assert.equal(buildAbilityEvidence(rows())[0].contextKnown, false); // v2-only
});
