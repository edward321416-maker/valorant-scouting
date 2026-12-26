// The way a screen of the five or of a habit stands on: Cloud9's match, or a team of the table. The screens are the same;
// what is above them and where they lead comes from here. Pure.
import { watchedOn } from "./five.ts";
import type { PathParts } from "./matchPath.ts";
import { mapName, shortTeam } from "./names.ts";
import { hrefOf, type Place } from "./route.ts";
import { mapAfter, pathMaps, type PlanGroups } from "./shelf.ts";
import { teamMaps, type League, type Team } from "./table.ts";

/** What a link says and where it goes. */
export type Step = [label: string, href: string];

export interface Walk {
  /** The team on screen. */
  them: string;
  /** What every address on this way starts with. */
  at: Pick<Place, "match"> | Pick<Place, "team">;
  /** The screens above a map, for the line on top. The last one shows the maps. */
  above: readonly Step[];
  /** The maps "Next map" goes through. */
  maps: readonly string[];
  /** Where the way leads after the last map. */
  end: Step | null;
}

export function matchWalk(match: { series: string; them: { name: string } }, groups: PlanGroups, path: PathParts | null, hasSheet: boolean): Walk {
  const at = { match: match.series };
  const them = shortTeam(match.them.name);
  return {
    them,
    at,
    above: [["Opponents", hrefOf({})], [them, hrefOf(at)]],
    maps: pathMaps(groups, (m) => watchedOn(path?.maps[m])),
    end: hasSheet ? ["Sheet for the players", hrefOf({ ...at, view: "sheet" })] : null,
  };
}

/** Where a row of the table leads: to Cloud9's match against this team, else to the team's maps. Our own two have no page. */
export function teamPlace(team: Team, matchOf: (team: string) => string | null): Partial<Place> {
  if (team.ours) return { teams: team.league };
  const match = matchOf(team.id);
  return match ? { match } : { team: team.id };
}

/** From the strongest map to the weakest, only the ones with somebody to watch; when there are none, all of them. */
export function teamWalk(team: Team, league: League, path: PathParts | null): Walk {
  const at = { team: team.id };
  const table: Step = ["All teams", hrefOf({ teams: league.slug })];
  const all = teamMaps(team);
  const watched = all.filter((m) => watchedOn(path?.maps[m]) > 0);
  return { them: team.name, at, above: [table, [team.name, hrefOf(at)]], maps: watched.length ? watched : all, end: table };
}

/** What comes after the last screen of a map. */
export function stepAfter(walk: Walk, map: string): Step | null {
  const next = mapAfter(walk.maps, map);
  return next ? [`Next map: ${mapName(next)}`, hrefOf({ ...walk.at, map: next })] : walk.end;
}
