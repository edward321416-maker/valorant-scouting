// Address parsing, formatting and settling for path.html. Pure, so it can be tested.
import { C9_PLAYERS } from "../prep/names.ts";
import { hrefOfScrims, readScrimPlace, type ScrimPlace } from "./scrims/route.ts";

export type AfterView = "after" | "after-maps";

/** Which screen the address means. Nothing set: the opponents. */
export interface Place {
  match: string | null;
  map: string | null;
  /** On the veto screen: the map whose record is open under the cards. Only with a match, and without a map or a view. */
  open: string | null;
  /** The player whose habit is on screen. */
  habit: string | null;
  show: "why" | "clip" | "tell" | "map" | null;
  /** The clip the video starts with, or the one that goes along with a line, "<series>-<game>-<round>"; null: the usual one. */
  clip: string | null;
  /** Instead of a map: the sheet for our players, or after the match what became of the habits and of the maps we advised. */
  view: "sheet" | AfterView | null;
  /** On the sheet: the one of our players whose page is on screen. */
  player: string | null;
  /** Instead of a match: a team of the table. Its maps, fives and habits have the same addresses as those of a match. */
  team: string | null;
  /** Instead of a match: the table of all teams, with the short name of a league ("": the one it opens with). */
  teams: string | null;
  /** Instead of a match or team: our own scrim log screens. */
  scrims?: ScrimPlace;
  /** View only. Draft values never go in a URL. */
  coach?: "veto" | "prep" | "brief";
  slot?: string;
}

/** What exists for a match or a team, so that a wrong address can be corrected. */
export interface MatchFacts {
  maps: readonly string[];
  games(map: string): number;
  /** The players with a habit screen on this map, in order. */
  habits(map: string): readonly string[];
  /** The clips of this player's habit. */
  clips(map: string, player: string): readonly string[];
  /** There is a sheet: something to write a line about, or a saved line. */
  sheet: boolean;
  /** The ones of our players who have a line. */
  players: readonly string[];
  /** The screens after the match that have something to say, in order. */
  after: readonly AfterView[];
  /** The maps have numbers behind them. Not said: when there are maps. */
  numbers?: boolean;
}

/** What the table knows, to correct an address before a team or a league is on screen. */
export interface TableFacts {
  /** The short names of the leagues; the table opens with `home`. */
  leagues: readonly string[];
  home: string;
  /** The league a team stands in; null when there is no such team. */
  leagueOf(team: string): string | null;
  /** One of our own two: a row of the table without a page. */
  ours(team: string): boolean;
  /** Cloud9's match against this team, when there is one: its screens say more. */
  matchOf(team: string): string | null;
}

const ID_RE = /^\d{1,12}$/;
const CLIP_RE = /^\d{1,12}-\d{1,2}-\d{1,2}$/;

const NONE: Place = { match: null, map: null, open: null, habit: null, show: null, clip: null, view: null, player: null, team: null, teams: null };

/** Parse ?match=<1-12 digits> with &map=<lower>&habit=<1-12 digits>&show=why|clip|tell|map&clip=<s-g-r>, with &view=sheet&player=<ours>,
 *  or with &view=after|after-maps&show=why; ?team=<1-12 digits> with a map and a habit, but without a line to tell; or
 *  ?teams=<league>&show=why. */
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  const scrims = readScrimPlace(q);
  if (scrims) return { ...NONE, scrims };
  const id = (name: string) => {
    const v = q.get(name);
    return v && ID_RE.test(v) ? v : null;
  };
  const match = id("match");
  const team = match ? null : id("team");
  if (!match && !team) {
    const teams = q.get("teams")?.trim().toLowerCase() ?? null;
    return { ...NONE, teams, show: teams !== null && q.get("show") === "why" ? "why" : null };
  }
  const view = match ? q.get("view") : null;
  if (view === "after" || view === "after-maps") return { ...NONE, match, view, show: q.get("show") === "why" ? "why" : null };
  if (view === "sheet") {
    const player = C9_PLAYERS.find((p) => p === q.get("player")) ?? null;
    return { ...NONE, match, view, player };
  }
  const map = q.get("map")?.trim().toLowerCase() || null;
  const open = match && !map ? q.get("open")?.trim().toLowerCase() || null : null;
  const rawHabit = q.get("habit");
  const habit = map && rawHabit && ID_RE.test(rawHabit) ? rawHabit : null;
  const rawShow = q.get("show");
  const show = rawShow === "why" || (habit && (rawShow === "map" || rawShow === "clip" || (rawShow === "tell" && match))) ? rawShow : null;
  const rawClip = q.get("clip");
  const clip = (show === "clip" || show === "tell") && rawClip && CLIP_RE.test(rawClip) ? rawClip : null;
  // Keep the selection as a return address on the reasons screen.
  const coach = q.get("coach");
  if (match && !map && !show && (coach === "veto" || coach === "prep" || coach === "brief")) {
    const slot = q.get("slot");
    if (coach === "prep" && slot && /^(our|their)-[1-5]$/.test(slot)) return { ...NONE, match, coach, slot };
    return { ...NONE, match, coach, open: coach === "veto" ? open : null };
  }
  return { ...NONE, match, team, map, open, habit, show, clip };
}

/** Canonical query string for a place in fixed parameter order, dropping parts that do not count. */
export function hrefOf(p: Partial<Place>): string {
  if (p.scrims) return hrefOfScrims(p.scrims);
  if (!p.match && !p.team) return typeof p.teams === "string" ? `?teams=${encodeURIComponent(p.teams)}${p.show === "why" ? "&show=why" : ""}` : "?";
  if (p.match && p.view === "sheet") return `?match=${p.match}&view=sheet${p.player ? `&player=${p.player}` : ""}`;
  if (p.match && p.view) return `?match=${p.match}&view=${p.view}${p.show === "why" ? "&show=why" : ""}`;
  const map = p.map ? p.map.toLowerCase() : null;
  const habit = map && p.habit ? p.habit : null;
  const show = p.show === "why" || (habit && (p.show === "map" || p.show === "clip" || (p.show === "tell" && p.match))) ? p.show : null;
  const clip = (show === "clip" || show === "tell") && p.clip ? p.clip : null;
  let out = p.match ? `?match=${p.match}` : `?team=${p.team}`;
  if (p.match && !map && !show && p.coach) out += `&coach=${p.coach}`;
  if (p.coach === "prep" && p.slot) out += `&slot=${p.slot}`;
  if (p.match && !map && p.open) out += `&open=${p.open.toLowerCase()}`;
  if (map) out += `&map=${map}`;
  if (habit) out += `&habit=${habit}`;
  if (show) out += `&show=${show}`;
  if (clip) out += `&clip=${clip}`;
  return out;
}

/** Where an address of the table or of a team leads: a team we have a match against to that match, our own teams to their row,
 *  an unknown team or league to the table as it opens. */
export function settleTeams(p: Place, table: TableFacts): Place {
  if (p.team) {
    const league = table.leagueOf(p.team);
    if (!league) return { ...NONE, teams: table.home };
    if (table.ours(p.team)) return { ...NONE, teams: league };
    const match = table.matchOf(p.team);
    return match ? { ...p, team: null, match } : p;
  }
  const known = p.teams !== null && table.leagues.includes(p.teams);
  return { ...NONE, teams: known ? p.teams : table.home, show: p.show === "why" ? "why" : null };
}

/** The closest screen of this match or team that exists. `match`: null when there is no such match. */
export function settle(p: Place, match: MatchFacts | null): Place {
  if ((!p.match && !p.team) || !match) return { ...NONE };
  const at = (rest: Partial<Place>): Place => ({ ...NONE, match: p.match, team: p.team, ...rest });
  if (p.view === "sheet") return match.sheet ? at({ view: "sheet", player: p.player && match.players.includes(p.player) ? p.player : null }) : at({});
  // One of the two may have nothing to say: then the other one.
  if (p.view) return match.after.includes(p.view) ? at({ view: p.view, show: p.show === "why" ? "why" : null }) : at({ view: match.after[0] ?? null });
  if (!p.map) {
    const why = p.show === "why" && !p.habit && (match.numbers ?? match.maps.length > 0);
    // An unknown map in open= is dropped: the veto screen without a panel, as with a good record (5.10).
    return at({ ...(p.coach === "prep" && p.slot ? { slot: p.slot } : {}), ...(p.coach && p.match && !why ? { coach: p.coach } : {}), show: why ? "why" : null, open: p.open && match.maps.includes(p.open) ? p.open : null });
  }
  const { map, habit } = p;
  if (!match.maps.includes(map)) return at({});
  if (!habit) return at({ map, show: p.show === "why" && match.games(map) > 0 ? "why" : null });
  if (!match.habits(map).includes(habit)) return at({ map });
  if (p.show !== "clip" && p.show !== "tell") return at({ map, habit, show: p.show });
  // A line can be written without a clip; a video cannot be shown without one.
  const clips = match.clips(map, habit);
  if (p.show === "clip" && !clips.length) return at({ map, habit });
  return at({ map, habit, show: p.show, clip: p.clip && clips.includes(p.clip) ? p.clip : null });
}
