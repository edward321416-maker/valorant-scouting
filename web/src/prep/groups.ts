// Which group of the left rail each map belongs to. Pure, and the backtest (pipeline/backtest_match_prep.mjs groupOf)
// gives the same answer (tests/groups.test.ts compares them).
//  1. Pick, Practice, Ban: the first of these orders that names the map.
//  2. "Cloud9 usually bans": a map no order above names, whose class is not hold, and which Cloud9 often bans.
//     (The rule leaves a pick or practice map out of its order only for that reason.)
//  3. Not enough data: maps whose class is hold.
//  With an unknown pool there is no recommendation at all: every map is in one group.
export const GROUPS = ["pick", "practice", "ban", "our_usual_bans", "hold", "no_recommendation"] as const;
export type MapGroup = (typeof GROUPS)[number];

export interface GroupPrep {
  pool: { status: string; maps: string[] };
  maps: { map: string; class: string; tags: string[] }[];
  orders: { pick_order: { map: string }[]; practice_order: { map: string }[]; ban_order: { map: string }[]; our_usual_bans: { map: string }[] };
}

const ORDERED = [
  ["pick", "pick_order"],
  ["practice", "practice_order"],
  ["ban", "ban_order"],
] as const;

export function groupOfMap(prep: GroupPrep, map: string): MapGroup {
  if (prep.pool.status !== "known") return "no_recommendation";
  for (const [g, key] of ORDERED) if (prep.orders[key].some((x) => x.map === map)) return g;
  const m = prep.maps.find((x) => x.map === map);
  if (m && m.class !== "hold" && m.tags.includes("us_often_bans")) return "our_usual_bans";
  // Class hold. (A pick, practice or ban map that no order names and Cloud9 does not often ban never comes from the rule.)
  return "hold";
}

/** The rail's groups in page order, each with its maps in the order the plan gives them. Empty groups are left out. */
export function mapGroups(prep: GroupPrep): { group: MapGroup; maps: string[] }[] {
  const all = prep.maps.map((m) => m.map);
  if (prep.pool.status !== "known") return all.length ? [{ group: "no_recommendation", maps: all }] : [];
  const source: Record<Exclude<MapGroup, "no_recommendation">, string[]> = {
    pick: prep.orders.pick_order.map((x) => x.map),
    practice: prep.orders.practice_order.map((x) => x.map),
    ban: prep.orders.ban_order.map((x) => x.map),
    our_usual_bans: [...prep.orders.our_usual_bans.map((x) => x.map), ...all],
    hold: all,
  };
  const out: { group: MapGroup; maps: string[] }[] = [];
  for (const g of GROUPS) {
    if (g === "no_recommendation") continue;
    const maps = [...new Set(source[g])].filter((x) => all.includes(x) && groupOfMap(prep, x) === g);
    if (maps.length) out.push({ group: g, maps });
  }
  return out;
}
