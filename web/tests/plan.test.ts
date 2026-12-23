import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLine, planItem, planOrder, type PlanPrep } from "../src/prep/plan.ts";

const m = (map: string, cls = "practice", tags: string[] = []) => ({ map, class: cls, tags });
const base = (orders: Partial<PlanPrep["orders"]>, maps = [m("bind", "pick"), m("haven"), m("lotus"), m("sunset", "ban"), m("ascent", "hold")]): PlanPrep => ({
  teams: { us: { name: "Cloud9" } },
  pool: { status: "known", maps: maps.map((x) => x.map) },
  maps,
  orders: { pick_order: [], practice_order: [], ban_order: [], our_usual_bans: [], fallback_pick: null, likely_banned: [], ...orders },
});

test("plan order with a pick: pick, practice in order, ban in order, then not enough data; both-often-ban is marked", () => {
  const p = base({ pick_order: [{ map: "bind" }], practice_order: [{ map: "lotus" }, { map: "haven" }], ban_order: [{ map: "sunset" }], fallback_pick: { map: "haven" }, likely_banned: [{ map: "sunset" }] });
  assert.deepEqual(
    planOrder(p).map((x) => [x.map, x.tag, x.cls, x.bothBan]),
    [["bind", "Pick", "pick", false], ["lotus", "Practice 1", "practice", false], ["haven", "Practice 2", "practice", false], ["sunset", "Ban 1", "ban", true], ["ascent", "Not enough data", "hold", false]],
  );
  assert.deepEqual(pickLine(p), { pick: "bind", take: "haven" });
  assert.equal(pickLine({ ...p, orders: { ...p.orders, fallback_pick: null } }), null);
});

test("plan order without a pick: no map stands out, with the map to take if one is needed", () => {
  const p = base({ practice_order: [{ map: "haven" }, { map: "bind" }, { map: "lotus" }], ban_order: [{ map: "sunset" }], fallback_pick: { map: "haven" } }, [m("bind"), m("haven"), m("lotus"), m("sunset", "ban"), m("ascent", "hold")]);
  assert.deepEqual(planOrder(p).map((x) => x.tag), ["Practice 1", "Practice 2", "Practice 3", "Ban 1", "Not enough data"]);
  assert.deepEqual(pickLine(p), { pick: null, take: "haven" });
  assert.deepEqual(pickLine({ ...p, orders: { ...p.orders, fallback_pick: null } }), { pick: null, take: null });
});

test("a map Cloud9 usually bans gets its own tag; an unknown pool has no plan", () => {
  const p = base({ pick_order: [{ map: "bind" }], our_usual_bans: [{ map: "haven" }] }, [m("bind", "pick"), m("haven", "practice", ["us_often_bans"])]);
  assert.deepEqual(planOrder(p).map((x) => [x.map, x.tag, x.cls]), [["bind", "Pick", "pick"], ["haven", "Cloud9 usually bans", "usual"]]);
  const unknown = { ...p, pool: { status: "unknown", maps: [] } };
  assert.deepEqual(planOrder(unknown).map((x) => [x.tag, x.cls]), [["No plan", "hold"], ["No plan", "hold"]]);
  assert.equal(pickLine(unknown), null);
});

test("two picks are numbered, and the second is the map to take if the first is banned", () => {
  const p = base({ pick_order: [{ map: "bind" }, { map: "haven" }], practice_order: [{ map: "lotus" }], ban_order: [{ map: "sunset" }] }, [m("bind", "pick"), m("haven", "pick"), m("lotus"), m("sunset", "ban"), m("ascent", "hold")]);
  assert.deepEqual(planOrder(p).map((x) => [x.tag, x.rank]), [["Pick 1", 1], ["Pick 2", 2], ["Practice 1", 1], ["Ban 1", 1], ["Not enough data", null]]);
  assert.deepEqual(pickLine(p), { pick: "bind", take: "haven" });
  // One pick: the fallback of the file; none: no line.
  const one = base({ pick_order: [{ map: "bind" }], fallback_pick: { map: "lotus" } });
  assert.equal(planOrder(one)[0].tag, "Pick");
  assert.deepEqual(pickLine(one), { pick: "bind", take: "lotus" });
  assert.equal(pickLine(base({ pick_order: [{ map: "bind" }] })), null);
});

// The map's page and After the match take the tag from planItem; it must be the card's for every map.
test("the tag of every map's page is its card's: known pool, unknown pool, two picks, a ban map in Practice", () => {
  const preps: PlanPrep[] = [
    base({ pick_order: [{ map: "bind" }], practice_order: [{ map: "lotus" }, { map: "haven" }], ban_order: [{ map: "sunset" }], fallback_pick: { map: "haven" } }),
    { ...base({}, [m("ascent", "pick"), m("lotus"), m("abyss", "hold")]), pool: { status: "unknown", maps: [] } },
    base({ pick_order: [{ map: "bind" }, { map: "haven" }], ban_order: [{ map: "sunset" }] }, [m("bind", "pick"), m("haven", "pick"), m("sunset", "ban"), m("ascent", "hold")]),
    base(
      { practice_order: [{ map: "haven" }, { map: "sunset" }, { map: "ascent" }], ban_order: [{ map: "lotus" }, { map: "bind" }, { map: "sunset" }], fallback_pick: { map: "haven" } },
      [m("bind", "ban"), m("haven"), m("lotus", "ban"), m("sunset", "ban"), m("ascent", "hold")],
    ),
  ];
  for (const p of preps) for (const card of planOrder(p)) assert.deepEqual(planItem(p, card.map), card);
  const overflow = planOrder(preps[3]);
  assert.deepEqual(overflow.map((x) => [x.map, x.tag]), [["haven", "Practice 1"], ["sunset", "Practice 2"], ["ascent", "Practice 3"], ["lotus", "Ban 1"], ["bind", "Ban 2"]]);
  assert.equal(planItem(preps[0], "split"), null);
});

test("no pick line when the map to fall back on is the pick itself", () => {
  assert.equal(pickLine(base({ pick_order: [{ map: "bind" }], fallback_pick: { map: "bind" } })), null);
});
