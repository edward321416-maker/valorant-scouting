// The maps of a match in the order of the plan, each with the tag its card shows, and the one line about the pick.
// Pure, so it can be tested. The groups come from ./groups.ts (the same rule as the backtest).
import { mapGroups, type GroupPrep, type MapGroup } from "./groups.ts";

export interface PlanPrep extends GroupPrep {
  teams: { us: { name: string } };
  orders: GroupPrep["orders"] & { fallback_pick: { map: string } | null; likely_banned: { map: string }[] };
}
export interface PlanItem {
  map: string;
  group: MapGroup;
  /** CSS modifier of the card: pick, practice, ban, usual or hold. */
  cls: string;
  /** "Pick", "Practice 1", "Ban 2", "Cloud9 usually bans", "Not enough data". */
  tag: string;
  /** Both teams often ban it (orders.likely_banned). */
  bothBan: boolean;
}

const NO_DATA = "Not enough data";
const CLS: Record<MapGroup, string> = { pick: "pick", practice: "practice", ban: "ban", our_usual_bans: "usual", hold: "hold", no_recommendation: "hold" };

export function planOrder(prep: PlanPrep): PlanItem[] {
  const tag = (g: MapGroup, n: number) =>
    g === "pick" ? "Pick" : g === "practice" ? `Practice ${n}` : g === "ban" ? `Ban ${n}` : g === "our_usual_bans" ? `${prep.teams.us.name} usually bans` : NO_DATA;
  return mapGroups(prep).flatMap(({ group, maps }) =>
    maps.map((map, i) => ({ map, group, cls: CLS[group], tag: tag(group, i + 1), bothBan: prep.orders.likely_banned.some((x) => x.map === map) })),
  );
}

/**
 * The line about the pick: "If Bind is banned, take Haven." with a pick and a map to fall back on; "No map stands out.
 * If you need one, take X." when the plan has no pick (X only when there is one). Null with an unknown pool or a pick
 * without a fallback.
 */
export function pickLine(prep: PlanPrep): { pick: string | null; take: string | null } | null {
  if (prep.pool.status !== "known") return null;
  const pick = mapGroups(prep).find((g) => g.group === "pick")?.maps[0] ?? null;
  const take = prep.orders.fallback_pick?.map ?? null;
  if (pick && !take) return null;
  return { pick, take };
}
