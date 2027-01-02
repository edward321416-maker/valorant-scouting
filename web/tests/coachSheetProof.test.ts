import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, fresh, simulate, type Notes, type Plan, type Slots } from "../src/path/coachPlan.ts";
import { fixtureKey, readDraft } from "../src/path/coachDraft.ts";
import { ORDER_IDS, planOf, sheetFromPlan } from "../src/path/coachSheet.ts";
import { readSheets, writeSheets } from "../src/path/coachSheetDraft.ts";
import { SCRIM_AGENTS } from "../src/path/scrims/agents.ts";

const pool = ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"];
const f = { series: "900001", us: "10", them: "11", cutoff: 100, pool };

let seed = 20270102;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const one = <T>(items: readonly T[]) => items[random(items.length)];

function five(full: boolean): Slots {
  const rest: string[] = SCRIM_AGENTS.map((a) => a.key);
  return [0, 1, 2, 3, 4].map(() => full || random(3) ? rest.splice(random(rest.length), 1)[0] : null) as Slots;
}
function note(legacy: boolean): Notes {
  const flags = legacy || random(3) ? [] : one([["Main"], ["Sub"], ["Main", "Sub"]]);
  const result: Notes = {
    Main: five(flags.includes("Main")), Sub: five(flags.includes("Sub")), tier: one(["Main", "Sub"] as const),
    attack: one(["", "go A", "\"long\" call \\ with\tescapes"]), defense: one(["", "hold B"]),
  };
  if (random(2)) result.opponent = five(false);
  if (flags.length) result.example = Object.fromEntries(flags.map((tier) => [tier, true]));
  return result;
}
/** One old plan as the old screen would have written it: moves through advance, notes also where no set is. */
function oldPlan(legacy: boolean): Plan {
  let plan: Plan = { ...fresh(), first: one(["us", "them"] as const) };
  const format = legacy ? undefined : one([undefined, "bo3", "bo5", "upper-bo5"] as const);
  if (format) plan.format = format;
  if (format === "upper-bo5") plan.upper = one(["us", "them"] as const);
  const sets = !format || format === "bo3" ? 3 : 5;
  const length = random(4) ? random(6 + sets + 1) : 6 + sets;
  while (plan.moves.length < length) {
    const view = simulate(plan, pool);
    plan = advance(plan, pool, view.waiting >= 0 ? { side: one(["Attack", "Defense"] as const) } : { map: one(view.available) });
  }
  const notes: Record<string, Notes> = {};
  for (let i = random(5); i > 0; i--) notes[random(legacy ? 3 : 5) + ":" + one(pool)] = note(legacy);
  return { ...plan, notes, set: length === 6 + sets ? random(sets) : 0 };
}
const extended = (p: Plan) => p.format !== undefined || Object.values(p.notes).some((n) => n.example);

// Point 7
test("6,000 random old plans of both versions come back from their sheets unchanged", () => {
  const seen = { v1: 0, v2: 0, done: 0, noted: 0, lengths: new Set<number>(), orders: new Set<string>() };
  for (let round = 0; round < 3000; round++) {
    const version = round % 2 ? 2 : 1;
    let A = oldPlan(version === 1);
    const B = oldPlan(version === 1);
    if (version === 2 && !extended(A) && !extended(B)) A = { ...A, format: "bo3" };
    const raw = JSON.stringify({ version, fixture: fixtureKey(f), book: { active: one(["A", "B"] as const), A, B } });
    const old = readDraft(raw, f);
    assert.ok(old, "a draft the old reader takes: " + raw);
    for (const plan of [old.A, old.B]) {
      const sheet = sheetFromPlan(plan, pool);
      const back = planOf(sheet, pool);
      assert.deepEqual(back, plan);
      // The first save of a migrated draft must be one the new reader takes, or the edit would be dropped.
      const saved = readSheets(writeSheets({ active: "A", A: sheet, B: sheet }, f), f);
      assert.ok(saved, "the sheet is savable: " + raw);
      assert.deepEqual(planOf(saved.A, pool), plan);
      const before = simulate(plan, pool), after = simulate(back, pool);
      assert.deepEqual([after.turns, after.sets, after.done], [before.turns, before.sets, before.done]);
      // Only what the old line held: no row or answer is invented for a turn it had not reached.
      const held = ORDER_IDS.reduce((n, id) => n + Object.keys(sheet.orders[id].rows).length + Object.keys(sheet.orders[id].answers).length, 0);
      assert.equal(held, Math.min(6, plan.moves.filter((m) => "map" in m).length));
      seen[version === 1 ? "v1" : "v2"]++;
      if (before.done) seen.done++;
      if (Object.keys(plan.notes).some((k) => Number(k[0]) >= before.sets.length)) seen.noted++;
      seen.lengths.add(plan.moves.length);
      seen.orders.add(`${plan.format ?? "none"} ${plan.first} ${plan.upper ?? ""}`);
    }
  }
  assert.equal(seen.v1, 3000);
  assert.equal(seen.v2, 3000);
  assert.ok(seen.done > 500, "complete plans: " + seen.done);
  assert.ok(seen.noted > 100, "notes on sets the plan does not have: " + seen.noted);
  assert.equal(seen.lengths.size, 12, "every length from 0 to 11");
  assert.equal(seen.orders.size, 10, "both teams in every format, with and without the format field");
});
