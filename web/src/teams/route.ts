// The team app's address (the hash, so a view can be bookmarked). Pure, so it can be tested.
//
//   (nothing) or #league=<category>   the board of that league (VCT Americas without one)
//   #team=<id>                        a team's page
//   #team=<id>&map=<map>              one map of the team, as before
// An unknown league is the home league, an unknown team the board, an unknown map the team's page.
import { HOME_LEAGUE } from "./rules.ts";

export type Screen = { kind: "board"; league: string } | { kind: "team"; team: string } | { kind: "map"; team: string; map: string };

export interface Known {
  categories: readonly string[];
  /** The maps of a team, or null when there is no such team. */
  mapsOf: (team: string) => readonly string[] | null;
}

export function readScreen(hash: string, known: Known): Screen {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const team = p.get("team");
  const maps = team ? known.mapsOf(team) : null;
  if (team && maps) {
    const raw = p.get("map")?.toLowerCase() ?? null;
    return raw && maps.includes(raw) ? { kind: "map", team, map: raw } : { kind: "team", team };
  }
  const want = p.get("league")?.toLowerCase() ?? null;
  const home = known.categories.includes(HOME_LEAGUE) ? HOME_LEAGUE : (known.categories[0] ?? HOME_LEAGUE);
  return { kind: "board", league: known.categories.find((c) => c.toLowerCase() === want) ?? home };
}

export const boardHref = (league: string) => `#${new URLSearchParams({ league })}`;
export const teamHref = (team: string) => `#${new URLSearchParams({ team })}`;
export const mapHref = (team: string, map: string) => `#${new URLSearchParams({ team, map })}`;
export const hrefOf = (s: Screen) => (s.kind === "board" ? boardHref(s.league) : s.kind === "team" ? teamHref(s.team) : mapHref(s.team, s.map));
