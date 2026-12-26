// Pure helpers for turning a map plan into shelf text, positions and a path.
import type { MapGroup } from "../prep/groups.ts";
import { listWords, mapName } from "./names.ts";

/** Plan groups and their maps in plan order, for example a pick group with ["atlas"]. */
export type PlanGroups = readonly { group: MapGroup; maps: readonly string[] }[];

/** A shelf group kind; usual bans use "ban" rather than a separate kind. */
export type ShelfKey = "pick" | "practice" | "ban" | "hold";

/** A displayed group and its maps, for example { key: "pick", maps: ["atlas"] }. */
export interface ShelfGroup { key: ShelfKey; maps: string[] }

/** Shelf positions and usual bans; for example one pick stands alone in one. */
export interface Shelf {
  all: string[] | null; // Unknown maps, or null otherwise.
  groups: ShelfGroup[]; // Nonempty groups in shelf order.
  one: ShelfGroup | null; // A single pick in its own spot, or null.
  top: ShelfGroup[]; // Remaining pick and practice groups, or the first remaining group.
  bottom: ShelfGroup[]; // Remaining groups not shown on top or alone.
  usualBans: string[]; // Usual bans, also included in the ban group.
}

function mapsIn(groups: PlanGroups, group: MapGroup): string[] {
  return groups.filter((item) => item.group === group).flatMap((item) => item.maps);
}

/** Name picks and practice maps, or bans if there is no practice; for example "Pick Atlas. Practice Boreal." */
export function mapsTitle(groups: PlanGroups): string {
  if (!groups.length || groups.some((item) => item.group === "no_recommendation")) return "We don't know this stage's maps yet.";
  const pick = mapsIn(groups, "pick");
  const practice = mapsIn(groups, "practice");
  const ban = mapsIn(groups, "ban");
  let title = pick.length ? `Pick ${listWords(pick.map(mapName), "or")}.` : "No clear pick.";
  if (practice.length) title += ` Practice ${listWords(practice.map(mapName), "and")}.`;
  else if (ban.length) title += ` Ban ${listWords(ban.map(mapName), "and")}.`;
  return title;
}

/** Put a single pick alone, picks and practice on top, and the rest below; unknown maps use all instead.
 * For example, a pick of atlas stands alone while a practice of boreal goes on top. */
export function shelfOf(groups: PlanGroups): Shelf {
  const unknown = groups.find((item) => item.group === "no_recommendation");
  if (unknown) return { all: [...unknown.maps], groups: [], one: null, top: [], bottom: [], usualBans: [] };

  const usualBans = mapsIn(groups, "our_usual_bans");
  const candidates: ShelfGroup[] = [
    { key: "pick", maps: mapsIn(groups, "pick") },
    { key: "practice", maps: mapsIn(groups, "practice") },
    // Both kinds call for the same ban action, so usual bans stay with bans.
    { key: "ban", maps: [...mapsIn(groups, "ban"), ...usualBans] },
    { key: "hold", maps: mapsIn(groups, "hold") },
  ];
  const shelfGroups = candidates.filter((group) => group.maps.length > 0);
  const pick = shelfGroups.find((group) => group.key === "pick");
  // Give one clear pick its own spot; multiple picks stay together on top.
  const one = pick?.maps.length === 1 ? pick : null;
  const remaining = shelfGroups.filter((group) => group !== one);
  let top = remaining.filter((group) => group.key === "pick" || group.key === "practice");
  if (!top.length) top = remaining.slice(0, 1);
  const bottom = remaining.filter((group) => !top.includes(group));
  return { all: null, groups: shelfGroups, one, top, bottom, usualBans };
}

/** Use picks then practice for the path; otherwise use maps with players to watch, or all maps if none have players.
 * For example, without picks or practice, a watched atlas is used and an unwatched boreal is left out. */
export function pathMaps(groups: PlanGroups, watched: (map: string) => number): string[] {
  const shelf = shelfOf(groups);
  const preferred = shelf.groups.filter((group) => group.key === "pick" || group.key === "practice").flatMap((group) => group.maps);
  if (preferred.length) return preferred;
  const all = shelf.all ?? shelf.groups.flatMap((group) => group.maps);
  // With no pick or practice, choose maps with players so there is something to watch.
  const withPlayers = all.filter((map) => watched(map) >= 1);
  return withPlayers.length ? withPlayers : all;
}

/** The map after this one; the first one when this map is not among them; null after the last. */
export function mapAfter(maps: readonly string[], map: string): string | null {
  const at = maps.indexOf(map);
  return at < 0 ? (maps[0] ?? null) : (maps[at + 1] ?? null);
}

/** The map after this one on the path of a match. */
export function nextMap(groups: PlanGroups, watched: (map: string) => number, map: string): string | null {
  return mapAfter(pathMaps(groups, watched), map);
}
