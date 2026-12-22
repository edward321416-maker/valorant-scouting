import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAbilityEvidence, castRoundShare, intensity, isValid, recurrenceRate, recurringSetups } from "../src/reminders/evidence.ts";
import { mapReport, tendency, util } from "./fixtures.ts";

const one = (rows = [util()], ts = [tendency()]) => buildAbilityEvidence(mapReport(rows, ts))[0];

test("total casts, distinct cast rounds and eligible rounds are separate", () => {
  const e = one();
  assert.equal(e.totalCasts, 40);
  assert.equal(e.roundsWithCast, 10);
  assert.equal(e.eligibleRounds, 12);
  assert.equal(recurrenceRate(e), 0.5); // 6 / 12 eligible rounds
  assert.equal(castRoundShare(e), 10 / 12);
  assert.equal(intensity(e), 4); // casts per round with a cast: not a recurrence, not capped
});

test("intensity above 1 is never capped or confused with recurrence", () => {
  const e = one([util({ n_casts: 500, n_rounds: 5 })], [tendency({ n: 5, of: 12 })]);
  assert.equal(intensity(e), 100);
  assert.equal(recurrenceRate(e), 5 / 12);
});

test("without a stated denominator everything stays unknown (not 0)", () => {
  const e = one([util()], []);
  assert.equal(e.eligibleRounds, null);
  assert.equal(e.setup, null);
  assert.equal(recurrenceRate(e), null);
  assert.equal(castRoundShare(e), null);
  assert.deepEqual(recurringSetups([e]), []);
});

test("a valid zero stays a zero but has no rate", () => {
  const e = one([util({ n_casts: 0, n_rounds: 0 })], []);
  assert.equal(e.totalCasts, 0);
  assert.equal(e.roundsWithCast, 0);
  assert.ok(isValid(e));
  assert.equal(intensity(e), null);
});

const BAD: [string, number, number, number, number][] = [
  // label, casts, castRounds, setup n, setup of
  ["setup 15/10", 40, 10, 15, 10],
  ["denominator 1/0", 40, 10, 1, 0],
  ["0/0", 40, 10, 0, 0],
  ["negative n", 40, 10, -1, 12],
  ["negative of", 40, 10, 1, -12],
  ["NaN n", 40, 10, NaN, 12],
  ["Infinity of", 40, 10, 6, Infinity],
  ["fractional n", 40, 10, 2.5, 12],
  ["setup rounds above cast rounds", 40, 5, 6, 12],
  ["cast rounds above eligible", 40, 20, 6, 12],
  ["cast rounds above casts", 4, 10, 4, 12],
  ["negative casts", -1, 0, 0, 12],
  ["NaN casts", NaN, 0, 0, 12],
  ["unsafe integer casts", Number.MAX_SAFE_INTEGER + 2, 10, 6, 12],
];
for (const [label, casts, rounds, n, of] of BAD) {
  test(`invalid data is never rated or ranked: ${label}`, () => {
    const e = one([util({ n_casts: casts, n_rounds: rounds })], [tendency({ n, of })]);
    assert.ok(!isValid(e), "must carry an issue");
    assert.equal(recurrenceRate(e), null);
    assert.equal(castRoundShare(e), null);
    assert.equal(intensity(e), null);
    assert.deepEqual(recurringSetups([e]), []);
  });
}

test("an invalid row never outranks or hides valid rows", () => {
  const rows = [util({ player_id: "a", player_name: "Ann" }), util({ player_id: "b", player_name: "Bob" })];
  const ts = [
    tendency({ id: "ta", player_name: "Ann", text: "Ann (Tejo) uses Guided Salvo from A Link in the first 20 s", n: 15, of: 10 }),
    tendency({ id: "tb", player_name: "Bob", text: "Bob (Tejo) uses Guided Salvo from A Link in the first 20 s", n: 3, of: 12 }),
  ];
  assert.deepEqual(recurringSetups(buildAbilityEvidence(mapReport(rows, ts))).map((e) => e.playerName), ["Bob"]);
});

test("ranking is by recurrence, then bigger denominator, deterministically", () => {
  const rows = ["a", "b", "c"].map((id) => util({ player_id: id, player_name: id.toUpperCase() }));
  const t = (id: string, n: number, of: number) =>
    tendency({ id: `t${id}`, player_name: id.toUpperCase(), text: `${id.toUpperCase()} (Tejo) uses Guided Salvo from A Link in the first 20 s`, n, of });
  const out = recurringSetups(buildAbilityEvidence(mapReport(rows, [t("a", 5, 10), t("b", 10, 20), t("c", 9, 10)]))).map((e) => e.playerName);
  assert.deepEqual(out, ["C", "B", "A"]); // 0.9, then 0.5 with 20 eligible before 0.5 with 10
});

test("legacy text: Pulse vs Pulse from Above is ambiguous, so unknown", () => {
  const rows = [util({ ability: "Pulse", slot: "ABILITY_1" }), util({ ability: "Pulse from Above", slot: "ABILITY_2" })];
  const t = tendency({ text: "Fix (Tejo) uses Pulse from Above from A Main in the first 20 s" });
  for (const e of buildAbilityEvidence(mapReport(rows, [t]))) {
    assert.equal(e.setup, null);
    assert.equal(e.eligibleRounds, null);
  }
});

test("legacy text: a unique ability name is linked and its area and window are read", () => {
  const e = one([util({ ability: "Pulse from Above" })], [tendency({ text: "Fix (Tejo) uses Pulse from Above from A Main at 20–40 s" })]);
  assert.equal(e.setup?.area, "A Main");
  assert.equal(e.setup?.windowIndex, 1);
  assert.equal(e.setup?.source, "legacy-text");
});

test("legacy text: player names containing 'uses' or 'from' do not shift the split", () => {
  const name = "uses from";
  const e = one([util({ player_name: name })], [tendency({ player_name: name, text: `${name} (Tejo) uses Guided Salvo from A Link in the first 20 s` })]);
  assert.equal(e.setup?.area, "A Link");
  assert.equal(e.eligibleRounds, 12);
});

test("legacy text: same name on two player IDs is ambiguous, even when only one has utility", () => {
  const rows = [util({ player_id: "1", player_name: "Alex" })];
  const players = [
    { player_id: "1", name: "Alex", agents: [{ agent: "tejo", n_games: 3 }] },
    { player_id: "2", name: "Alex", agents: [{ agent: "omen", n_games: 3 }] },
  ];
  const t = tendency({ player_name: "Alex", text: "Alex (Tejo) uses Guided Salvo from A Link in the first 20 s" });
  const [e] = buildAbilityEvidence(mapReport(rows, [t], players));
  assert.equal(e.setup, null);
  assert.equal(e.eligibleRounds, null);
});

test("legacy text: other player, side or ability, and two tendencies for one row, are not linked", () => {
  for (const t of [tendency({ player_name: "Other" }), tendency({ side: "attack" }), tendency({ text: "Fix (Tejo) uses Other from A Link in the first 20 s" })]) {
    assert.equal(one([util()], [t]).setup, null);
  }
  assert.equal(one([util()], [tendency(), tendency({ id: "t2" })]).setup, null);
});

test("legacy text: a text without a known window or with an unknown area is not linked", () => {
  assert.equal(one([util()], [tendency({ text: "Fix (Tejo) uses Guided Salvo from A Link sometime" })]).setup, null);
  assert.equal(one([util()], [tendency({ text: "Fix (Tejo) uses Guided Salvo from ? in the first 20 s" })]).setup, null);
});

test("unknown area markers normalise to null; overall and window areas are separate fields", () => {
  for (const marker of ["?", "", "  ", "unknown", "N/A"]) assert.equal(one([util({ top_area: marker })], []).overallCasterArea, null);
  const e = one([util({ top_area: "A Main" })], [tendency({ text: "Fix (Tejo) uses Guided Salvo from B Link in the first 20 s" })]);
  assert.equal(e.overallCasterArea, "A Main");
  assert.equal(e.setup?.area, "B Link");
});

test("round IDs are never invented", () => {
  assert.equal(one().roundIds, null);
});
