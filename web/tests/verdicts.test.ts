// After the match (src/prep/verdicts.ts): only verdicts that are true, for the shapes of the nine matches. The
// fixtures are made up; they copy only the shape of each plan and veto (how many picks, which lists overlap, what
// Cloud9 did), not a real match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterMatch, type AfterPrep, type AfterRow } from "../src/prep/verdicts.ts";

const US = "1";
const THEM = "2";
type Orders = AfterPrep["orders"];
const MAPS = ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"];
const prep = (o: Partial<Orders>, cls: Record<string, string> = {}, status = "known"): AfterPrep => ({
  teams: { us: { team_id: US }, them: { team_id: THEM } },
  pool: { status, maps: status === "known" ? MAPS : [] },
  maps: MAPS.map((map) => ({ map, class: cls[map] ?? "hold", tags: [] })),
  orders: { pick_order: [], practice_order: [], ban_order: [], our_usual_bans: [], fallback_pick: null, ...o },
});
const at = (...maps: string[]) => maps.map((map) => ({ map }));
/** A complete best-of-3 veto: them ban, us ban, them pick, us pick, them ban, us ban, decider. */
const veto = (themBan1: string, usBan1: string, themPick: string, usPick: string, themBan2: string, usBan2: string, decider: string, played: string[]) => ({
  veto: {
    format: "best-of-3",
    actions: [
      { action: "ban", team_id: THEM, map: themBan1 },
      { action: "ban", team_id: US, map: usBan1 },
      { action: "pick", team_id: THEM, map: themPick },
      { action: "pick", team_id: US, map: usPick },
      { action: "ban", team_id: THEM, map: themBan2 },
      { action: "ban", team_id: US, map: usBan2 },
      { action: "decider", team_id: null, map: decider },
    ],
  },
  maps: played.map((map) => ({ map })),
});
const rows = (appeared: number, back: number, other: number): AfterRow[] => [
  ...Array.from({ length: appeared }, (_, i) => ({ list: "candidates", result: "appeared", in_25pct: i < back })),
  ...Array.from({ length: other }, () => ({ list: "candidates", result: "map_not_played" })),
  { list: "near_misses", result: "appeared", in_25pct: true },
];
const table = (s: ReturnType<typeof afterMatch>) => [s.pick.suggested, s.pick.verdict, s.bans.suggested, s.bans.verdict, s.practice.suggested, s.practice.happened, s.practice.verdict];

test("one pick with a fallback; Cloud9 picked a map of our ban list", () => {
  const p = prep({ pick_order: at("bind"), fallback_pick: { map: "haven" }, practice_order: at("lotus", "haven"), ban_order: at("corrode", "icebox", "ascent") }, { bind: "pick", haven: "practice", lotus: "practice", corrode: "ban", icebox: "ban", ascent: "ban" });
  const s = afterMatch(p, veto("bind", "icebox", "haven", "corrode", "sunset", "ascent", "lotus", ["haven", "corrode", "lotus"]), rows(16, 12, 8));
  assert.deepEqual(table(s), ["Bind, else Haven", "✗ differed", "Corrode, Icebox, Ascent", "✓ in our list", "Lotus, Haven", "Lotus, Haven played", "✓ all played"]);
  assert.deepEqual(s.bannedButPicked, ["corrode"]);
  assert.deepEqual(s.habits, { heading: "Habits: 12 of 16 that had a chance came back in at least a quarter of the rounds", table: true, noChance: "8 habits had no chance: the map was not played, or the player was on another agent or side." });
});

test("two picks: the second is the map to take; no bans of Cloud9 in our list", () => {
  const p = prep({ pick_order: at("bind", "haven"), practice_order: at("lotus"), ban_order: at("corrode") }, { bind: "pick", haven: "pick", lotus: "practice", corrode: "ban" });
  const s = afterMatch(p, veto("lotus", "bind", "haven", "icebox", "ascent", "sunset", "corrode", ["haven", "icebox"]), rows(7, 5, 16));
  assert.deepEqual(table(s), ["Bind, else Haven", "✗ differed", "Corrode", "✗ differed", "Lotus", "none played", "0 of 1 played"]);
});

test("Cloud9 picked our second choice", () => {
  const p = prep({ pick_order: at("bind", "haven"), ban_order: at("lotus") }, { bind: "pick", haven: "pick", lotus: "ban" });
  const s = afterMatch(p, veto("bind", "lotus", "corrode", "haven", "ascent", "sunset", "icebox", ["corrode", "haven"]), rows(1, 1, 0));
  assert.equal(s.pick.verdict, "our second choice");
  assert.equal(s.habits.noChance, null);
});

test("no veto on record: what we suggested, and no verdict", () => {
  const p = prep({ fallback_pick: { map: "haven" }, practice_order: [{ map: "haven" }, { map: "corrode" }], ban_order: at("lotus", "icebox") }, { haven: "practice", lotus: "ban", icebox: "ban" });
  const s = afterMatch(p, { veto: { format: "best-of-3", actions: [] }, maps: at("corrode", "icebox", "lotus") }, rows(6, 4, 14));
  assert.equal(s.vetoKnown, false);
  assert.deepEqual(table(s), ["No pick map; Haven if one is needed", "", "Lotus, Icebox", "", "Haven, Corrode", "Corrode played", "1 of 2 played"]);
});

test("two picks and no practice: none and a dash", () => {
  const p = prep({ pick_order: at("bind", "haven"), ban_order: at("lotus") }, { bind: "pick", haven: "pick", lotus: "ban" });
  const s = afterMatch(p, veto("bind", "sunset", "haven", "corrode", "icebox", "ascent", "lotus", ["corrode", "haven", "lotus"]), rows(17, 10, 11));
  assert.deepEqual(table(s), ["Bind, else Haven", "✗ differed", "Lotus", "✗ differed", "none", "–", ""]);
});

test("a ban map that went to Practice is in Practice only, and no pick but the fallback", () => {
  const p = prep(
    { fallback_pick: { map: "haven" }, practice_order: [{ map: "haven" }, { map: "lotus" }, { map: "corrode" }], ban_order: at("ascent", "icebox", "lotus") },
    { haven: "practice", lotus: "ban", ascent: "ban", icebox: "ban" },
  );
  const s = afterMatch(p, veto("bind", "corrode", "ascent", "lotus", "icebox", "sunset", "haven", ["ascent", "lotus"]), rows(9, 6, 5));
  assert.deepEqual(table(s), ["No pick map; Haven if one is needed", "✗ differed", "Ascent, Icebox", "✗ differed", "Haven, Lotus, Corrode", "Lotus played", "1 of 3 played"]);
  assert.deepEqual(s.bannedButPicked, []);
});

test("two picks and no ban suggested: no verdict on the bans", () => {
  const p = prep({ pick_order: at("haven", "lotus") }, { haven: "pick", lotus: "pick" });
  const s = afterMatch(p, veto("icebox", "sunset", "lotus", "bind", "corrode", "haven", "ascent", ["bind", "lotus"]), rows(3, 1, 9));
  assert.deepEqual(table(s), ["Haven, else Lotus", "✗ differed", "none", "", "none", "–", ""]);
});

test("one pick and nothing to fall back on; one of two bans in our list", () => {
  const p = prep({ pick_order: at("haven"), ban_order: at("lotus", "icebox") }, { haven: "pick", lotus: "ban", icebox: "ban" });
  const s = afterMatch(p, veto("sunset", "icebox", "lotus", "haven", "corrode", "ascent", "bind", ["lotus", "haven"]), rows(8, 5, 7));
  assert.deepEqual(table(s), ["Haven", "✓ same", "Lotus, Icebox", "1 of 2 in our list", "none", "–", ""]);
});

test("one pick, same as Cloud9's; bans differed", () => {
  const p = prep({ pick_order: at("lotus"), ban_order: at("ascent") }, { lotus: "pick", ascent: "ban" });
  const s = afterMatch(p, veto("bind", "icebox", "corrode", "lotus", "sunset", "haven", "ascent", ["corrode", "lotus", "ascent"]), rows(2, 1, 1));
  assert.deepEqual(table(s), ["Lotus", "✓ same", "Ascent", "✗ differed", "none", "–", ""]);
  assert.equal(s.habits.noChance, "1 habit had no chance: the map was not played, or the player was on another agent or side.");
});

test("unknown pool: nothing suggested, no verdicts; no habit had a chance: no table", () => {
  const p = prep({}, { ascent: "pick", haven: "pick", lotus: "practice" }, "unknown");
  const s = afterMatch(p, veto("lotus", "icebox", "haven", "bind", "sunset", "ascent", "corrode", ["haven", "bind"]), rows(0, 0, 11));
  assert.deepEqual(table(s), ["none", "", "none", "", "none", "–", ""]);
  assert.deepEqual(s.habits, { heading: "Habits: none of the 11 had a chance in this match", table: false, noChance: "A habit has a chance when its map is played and the player is on its agent and side." });
});

test("three picks: a later pick of ours is not a miss", () => {
  const p = prep({ pick_order: at("bind", "haven", "lotus") }, { bind: "pick", haven: "pick", lotus: "pick" });
  const s = afterMatch(p, veto("bind", "sunset", "haven", "lotus", "icebox", "ascent", "corrode", ["haven", "lotus", "corrode"]), rows(1, 1, 0));
  assert.deepEqual([s.pick.suggested, s.pick.verdict], ["Bind, else Haven", "in our picks"]);
  const second = afterMatch(p, veto("bind", "sunset", "lotus", "haven", "icebox", "ascent", "corrode", ["lotus", "haven", "corrode"]), rows(1, 1, 0));
  assert.equal(second.pick.verdict, "our second choice");
});

test("no maps in the outcome: practice is not recorded and has no verdict", () => {
  const p = prep({ pick_order: at("bind"), practice_order: at("lotus") }, { bind: "pick", lotus: "practice" });
  const s = afterMatch(p, { veto: { format: "best-of-3", actions: [] }, maps: [] }, rows(0, 0, 3));
  assert.deepEqual([s.practice.suggested, s.practice.happened, s.practice.verdict], ["Lotus", "not recorded", ""]);
});

test("the opponent's first ban is named only when the record starts from the first step", () => {
  const p = prep({ pick_order: at("bind") }, { bind: "pick" });
  const full = veto("lotus", "icebox", "haven", "bind", "sunset", "ascent", "corrode", ["haven", "bind", "corrode"]);
  assert.equal(afterMatch(p, full, []).firstThemBan, "lotus");
  // Partial: the first steps only.
  assert.equal(afterMatch(p, { ...full, veto: { ...full.veto, actions: full.veto.actions.slice(0, 3) } }, []).firstThemBan, "lotus");
  // Unexpected: starts with a pick.
  const odd = { ...full, veto: { ...full.veto, actions: [full.veto.actions[2], ...full.veto.actions.slice(0, 2)] } };
  assert.equal(afterMatch(p, odd, []).status, "unexpected");
  assert.equal(afterMatch(p, odd, []).firstThemBan, null);
});
