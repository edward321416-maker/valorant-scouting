// Invented match preps only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, groupOfMap, mapGroups, type GroupPrep } from "../src/prep/groups.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { groupOf } from "../../pipeline/backtest_match_prep.mjs";

type Cls = "pick" | "practice" | "ban" | "hold";
const m = (map: string, cls: Cls, tags: string[] = []) => ({ map, class: cls, tags });
const prep = (maps: ReturnType<typeof m>[], o: Partial<Record<"pick_order" | "practice_order" | "ban_order" | "our_usual_bans", string[]>>, known = true): GroupPrep => ({
  pool: { status: known ? "known" : "unknown", maps: known ? maps.map((x) => x.map) : [] },
  maps,
  orders: {
    pick_order: (o.pick_order ?? []).map((map) => ({ map })),
    practice_order: (o.practice_order ?? []).map((map, i) => ({ map, rank: i + 1 })),
    ban_order: (o.ban_order ?? []).map((map, i) => ({ map, rank: i + 1 })),
    our_usual_bans: (o.our_usual_bans ?? []).map((map) => ({ map })),
  },
});

// The NRG match as it is today (2843069): no map lands in the new group.
const NRG = prep(
  [
    m("ascent", "ban", ["them_often_bans", "us_often_bans", "thin_evidence"]), m("bind", "pick", ["them_often_bans", "thin_evidence"]),
    m("corrode", "ban", ["thin_evidence"]), m("haven", "practice"), m("icebox", "ban", ["us_often_bans"]), m("lotus", "practice"),
    m("sunset", "hold", ["them_often_bans", "us_often_bans", "thin_evidence"]),
  ],
  { pick_order: ["bind"], practice_order: ["lotus", "haven"], ban_order: ["corrode", "icebox", "ascent"], our_usual_bans: ["sunset", "ascent", "icebox"] },
);

// A practice map and a pick map that Cloud9 often bans (so neither order names them), and a hold map Cloud9 often bans.
const USUAL = prep(
  [
    m("bind", "pick"), m("lotus", "practice", ["us_often_bans"]), m("haven", "pick", ["us_often_bans", "thin_evidence"]),
    m("corrode", "ban"), m("sunset", "hold", ["us_often_bans"]), m("abyss", "hold"), m("split", "practice"),
  ],
  { pick_order: ["bind"], practice_order: ["split"], ban_order: ["corrode"], our_usual_bans: ["haven", "lotus", "sunset"] },
);

test("groups come in page order and name each map once", () => {
  assert.deepEqual(GROUPS, ["pick", "practice", "ban", "our_usual_bans", "hold", "no_recommendation"]);
  const g = mapGroups(USUAL);
  assert.deepEqual(g.map((x) => x.group), ["pick", "practice", "ban", "our_usual_bans", "hold"]);
  assert.deepEqual(g.find((x) => x.group === "our_usual_bans")!.maps, ["haven", "lotus"]); // in our_usual_bans order
  assert.deepEqual(g.find((x) => x.group === "hold")!.maps, ["sunset", "abyss"]); // class hold only, in map order
  const all = g.flatMap((x) => x.maps).sort();
  assert.deepEqual(all, USUAL.maps.map((x) => x.map).sort());
});

test("Not enough data holds only maps whose class is hold", () => {
  for (const p of [NRG, USUAL]) {
    for (const x of p.maps) if (groupOfMap(p, x.map) === "hold") assert.equal(x.class, "hold", x.map);
  }
  assert.equal(groupOfMap(USUAL, "sunset"), "hold"); // hold and often banned by Cloud9: stays under Not enough data
});

test("the NRG page keeps its groups", () => {
  assert.deepEqual(
    mapGroups(NRG).map((x) => [x.group, x.maps]),
    [["pick", ["bind"]], ["practice", ["lotus", "haven"]], ["ban", ["corrode", "icebox", "ascent"]], ["hold", ["sunset"]]],
  );
});

test("an unknown pool is one group without a recommendation", () => {
  const p = prep([m("bind", "pick"), m("lotus", "hold")], {}, false);
  assert.deepEqual(mapGroups(p), [{ group: "no_recommendation", maps: ["bind", "lotus"] }]);
  assert.equal(groupOfMap(p, "bind"), "no_recommendation");
});

test("the backtest's groupOf gives the same group as the page", () => {
  for (const p of [NRG, USUAL, prep([m("bind", "pick")], {}, false)]) {
    for (const x of p.maps) assert.equal(groupOf(p, x.map), groupOfMap(p, x.map), x.map);
  }
  // Many invented preps: random classes, tags and orders, including ones the rule would never make.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pickOf = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const names = ["abyss", "ascent", "bind", "corrode", "haven", "icebox", "lotus"];
  for (let k = 0; k < 500; k++) {
    const maps = names.map((n) => m(n, pickOf<Cls>(["pick", "practice", "ban", "hold"]), rnd() < 0.4 ? ["us_often_bans"] : []));
    const some = () => names.filter(() => rnd() < 0.25);
    const p = prep(maps, { pick_order: some(), practice_order: some(), ban_order: some(), our_usual_bans: some() }, rnd() > 0.1);
    for (const x of p.maps) assert.equal(groupOf(p, x.map), groupOfMap(p, x.map), `${k} ${x.map}`);
  }
});
