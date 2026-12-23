import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLine, planOrder, type PlanPrep } from "../src/prep/plan.ts";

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
  assert.deepEqual(planOrder(unknown).map((x) => x.tag), ["Not enough data", "Not enough data"]);
  assert.equal(pickLine(unknown), null);
});
