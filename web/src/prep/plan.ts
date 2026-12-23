// The maps of a match in the order of the plan, each with the tag its card shows, and the one line about the pick.
// Pure, so it can be tested. The groups come from ./groups.ts (the same rule as the backtest).
// Every place that names a map's group (card, strip, the map's page, the sheet, After the match) takes it from here.
import { mapGroups, type GroupPrep, type MapGroup } from "./groups.ts";

/** What the pick line needs: the groups and the map to fall back on. */
export interface PickPrep extends GroupPrep {
  orders: GroupPrep["orders"] & { fallback_pick: { map: string } | null };
}
export interface PlanPrep extends PickPrep {
  teams: { us: { name: string } };
  orders: PickPrep["orders"] & { likely_banned: { map: string }[] };
}
export interface PlanItem {
  map: string;
  group: MapGroup;
  /** CSS modifier of the card: pick, practice, ban, usual or hold. */
  cls: string;
  /** "Pick" (or "Pick 1", "Pick 2" with two), "Practice 1", "Ban 2", "Cloud9 usually bans", "Not enough data", "No plan". */
  tag: string;
  /** 1, 2, ... in Practice and Ban, and in Pick when it has two or more maps; null elsewhere. */
  rank: number | null;
  /** Both teams often ban it (orders.likely_banned). */
  bothBan: boolean;
}

const CLS: Record<MapGroup, string> = { pick: "pick", practice: "practice", ban: "ban", our_usual_bans: "usual", hold: "hold", no_recommendation: "hold" };

/** The words of a group without its number. */
export const groupLabel = (g: MapGroup, us: string): string =>
  ({ pick: "Pick", practice: "Practice", ban: "Ban", our_usual_bans: `${us} usually bans`, hold: "Not enough data", no_recommendation: "No plan" })[g];

const rankOf = (g: MapGroup, i: number, size: number) => (g === "practice" || g === "ban" || (g === "pick" && size > 1) ? i + 1 : null);

export function planOrder(prep: PlanPrep): PlanItem[] {
  return mapGroups(prep).flatMap(({ group, maps }) =>
    maps.map((map, i) => {
      const rank = rankOf(group, i, maps.length);
      const tag = `${groupLabel(group, prep.teams.us.name)}${rank ? ` ${rank}` : ""}`;
      return { map, group, cls: CLS[group], tag, rank, bothBan: prep.orders.likely_banned.some((x) => x.map === map) };
    }),
  );
}

/** The plan's item for one map; null for a map that is not one of the match's maps. */
export const planItem = (prep: PlanPrep, map: string): PlanItem | null => planOrder(prep).find((x) => x.map === map) ?? null;

/**
 * The line about the pick: "If Bind is banned, take Haven." With two or more picks the map to take is the second
 * pick; with one, orders.fallback_pick. "No map stands out. If you need one, take X." when the plan has no pick (X is
 * fallback_pick, when there is one). Null with an unknown pool, or a pick with nothing else to fall back on (no
 * fallback, or the fallback is the pick itself).
 */
export function pickLine(prep: PickPrep): { pick: string | null; take: string | null } | null {
  if (prep.pool.status !== "known") return null;
  const picks = mapGroups(prep).find((g) => g.group === "pick")?.maps ?? [];
  const pick = picks[0] ?? null;
  const take = picks[1] ?? prep.orders.fallback_pick?.map ?? null;
  if (pick && (!take || take === pick)) return null;
  return { pick, take };
}
