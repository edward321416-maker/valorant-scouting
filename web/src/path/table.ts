// The table of all teams: which maps are strong or weak, who stands where, and what the screens say about it.
// Pure (no React, no fetch). Its data is the committed data/index.json.
import { listWords, mapName, shortTeam } from "./names.ts";

/** Fewer games on a map are too few to judge it. */
export const FEW_ON_MAP = 3;
/** Teams with fewer games in all stand at the end of the table, under "Few games". */
export const FEW_IN_ALL = 10;
/** Strong from this percentage of rounds won, weak up to `WEAK`. Judged by the rounded number, the one people see. */
export const STRONG = 55;
export const WEAK = 45;
/** Cloud9 and Cloud9 GC: first in their league, in blue, and without a page (we never show our own habits). */
export const OUR_TEAMS: ReadonlySet<string> = new Set(["79", "3429"]);
/** The league the table opens with. */
const HOME = "VCT Americas";

/** The sentence with the limits, beside the numbers. */
export const LIMITS = `Strong is ${STRONG}% of the rounds or more, weak is ${WEAK}% or less. Fewer than ${FEW_ON_MAP} games: not judged.`;

export type Grade = "strong" | "even" | "weak" | "few";
export const GRADES: readonly Grade[] = ["strong", "even", "weak", "few"];
export const GRADE_NAME: Readonly<Record<Grade, string>> = { strong: "Strong", even: "Even", weak: "Weak", few: "Few games" };

/** Rounds won out of rounds played, and the percentage as people see it. */
export interface Share {
  of: number;
  won: number;
  pct: number;
}
/** What a team did on one map. */
export interface OnMap extends Share {
  map: string;
  games: number;
  grade: Grade;
}
export interface Team {
  id: string;
  name: string;
  /** The short name of its league in the address. */
  league: string;
  ours: boolean;
  games: number;
  wins: number;
  /** The days of its first and last game, "2031-02-01". */
  from: string;
  to: string;
  /** Every map it has played. */
  maps: ReadonlyMap<string, OnMap>;
  /** The maps in play for it now, whether it has played them or not. */
  now: readonly string[];
  /** Over all maps; null when nothing is recorded. */
  attack: Share | null;
  defense: Share | null;
  pistol: Share | null;
}
export interface League {
  /** In the address: "vct-americas". */
  slug: string;
  label: string;
  /** The maps of its last event: the columns. */
  maps: readonly string[];
  /** Our own team, when it plays here. */
  us: Team | null;
  /** The others with enough games, the one that wins most of its maps first. */
  teams: readonly Team[];
  /** The others, in the same order. */
  few: readonly Team[];
}
export interface Table {
  leagues: readonly League[];
  /** The one that opens without a league in the address. */
  home: League;
  byId: ReadonlyMap<string, Team>;
}

// ---- reading data/index.json

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const day = (v: unknown): string | null => text(v)?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter((x): x is string => x !== null) : []);

function shareOf(v: unknown): Share | null {
  if (!isObj(v)) return null;
  const of = count(v.played);
  const won = count(v.won);
  return of > 0 && won <= of ? { of, won, pct: Math.round((100 * won) / of) } : null;
}

export function gradeOf(games: number, pct: number): Grade {
  return games < FEW_ON_MAP ? "few" : pct >= STRONG ? "strong" : pct <= WEAK ? "weak" : "even";
}

function readMap(v: unknown): OnMap | null {
  if (!isObj(v)) return null;
  const map = text(v.map)?.toLowerCase();
  const games = count(v.n_games);
  const share = shareOf(v.rounds);
  return map && games > 0 && share ? { map, games, ...share, grade: gradeOf(games, share.pct) } : null;
}

/** "Game Changers NA" is "GC North America"; a league without a short name keeps its own. */
const LABEL: Readonly<Record<string, string>> = {
  "Game Changers NA": "GC North America",
  "Game Changers Brazil": "GC Brazil",
  "Game Changers LATAM": "GC LATAM",
  "Game Changers EMEA": "GC EMEA",
  "Game Changers Asia-Pacific": "GC Asia-Pacific",
  "Game Changers Championship": "GC Championship",
};
const slugOf = (label: string) => fold(label).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** "2031", or "2031 and 2032" for games in two years. */
export function yearsOf(teams: readonly Pick<Team, "from" | "to">[]): string {
  const years = teams.flatMap((t) => [Number(t.from.slice(0, 4)), Number(t.to.slice(0, 4))]);
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? String(first) : last === first + 1 ? `${first} and ${last}` : `${first} to ${last}`;
}

/** The names within one league: short, and with their years when two teams would have the same one. */
function nameTeams(teams: readonly { id: string; name: string; from: string; to: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const short = (t: { name: string }) => shortTeam(t.name) || t.name;
  for (const t of teams) {
    const name = short(t);
    const same = teams.filter((x) => fold(short(x)) === fold(name));
    const years = (x: (typeof teams)[number]) => yearsOf([x]);
    if (same.length === 1) out.set(t.id, name);
    // The same name in the same years: only the number of the data tells them apart.
    else out.set(t.id, same.some((x) => x.id !== t.id && years(x) === years(t)) ? t.name : `${name} ${years(t)}`);
  }
  return out;
}

const byWins = (a: Team, b: Team) => b.wins / b.games - a.wins / a.games || b.games - a.games || a.name.localeCompare(b.name, "en");

/** data/index.json, or null when it is something else (or older than the maps in play, schema 4). */
export function readTable(v: unknown): Table | null {
  if (!isObj(v) || !Array.isArray(v.teams) || !Array.isArray(v.leagues)) return null;
  const rows = v.teams.flatMap((x) => {
    if (!isObj(x)) return [];
    const id = text(x.team_id);
    const name = text(x.name);
    const category = text(x.category);
    const to = day(x.last_played);
    const games = count(x.n_games);
    if (!id || !name || !category || !to || !games) return [];
    return [{ raw: x, id, name, category, games, from: day(x.first_played) ?? to, to }];
  });
  const leagues: League[] = [];
  const byId = new Map<string, Team>();
  for (const l of v.leagues) {
    const category = isObj(l) ? text(l.category) : null;
    const maps = isObj(l) ? texts(l.maps).map((m) => m.toLowerCase()) : [];
    if (!category || !maps.length) continue;
    const label = LABEL[category] ?? category;
    const slug = slugOf(label);
    const here = rows.filter((r) => r.category === category);
    const names = nameTeams(here);
    const teams = here.map(({ raw, id, games, from, to }): Team => {
      const played = (Array.isArray(raw.maps) ? raw.maps : []).map(readMap).filter((m): m is OnMap => m !== null);
      const rounds = isObj(raw.rounds) ? raw.rounds : {};
      return {
        id,
        name: names.get(id)!,
        league: slug,
        ours: OUR_TEAMS.has(id),
        games,
        wins: Math.min(count(raw.n_wins), games),
        from,
        to,
        maps: new Map(played.map((m) => [m.map, m])),
        now: texts(raw.current_maps).map((m) => m.toLowerCase()),
        attack: shareOf(rounds.attack),
        defense: shareOf(rounds.defense),
        pistol: shareOf(raw.pistol),
      };
    });
    if (!teams.length) continue;
    teams.sort(byWins);
    for (const t of teams) byId.set(t.id, t);
    const others = teams.filter((t) => !t.ours);
    leagues.push({
      slug,
      label,
      maps,
      us: teams.find((t) => t.ours) ?? null,
      teams: others.filter((t) => t.games >= FEW_IN_ALL),
      few: others.filter((t) => t.games < FEW_IN_ALL),
    });
  }
  const home = leagues.find((l) => l.label === HOME) ?? leagues[0];
  return home ? { leagues, home, byId } : null;
}

/** Which games the numbers of a league count: "GC Brazil 2030 and 2031". */
export const whichGames = (l: League) => `${l.label} ${yearsOf([...(l.us ? [l.us] : []), ...l.teams, ...l.few])}`;

// ---- the table

const NUMBER = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const inWords = (n: number) => NUMBER[n] ?? String(n);

/** "Red Foxes are strong on six of seven maps.": the team that is strong on most maps; of two, the one that stands higher. */
export function tableTitle(l: League): string {
  if (!l.teams.length) return "Too few games to compare these teams.";
  const strongOn = (t: Team) => l.maps.filter((m) => t.maps.get(m)?.grade === "strong").length;
  const top = l.teams.reduce((a, t) => (strongOn(t) > strongOn(a) ? t : a));
  const n = strongOn(top);
  const all = l.maps.length;
  if (!n) return "No team is strong on any map here.";
  return `${top.name} are strong on ${n === all ? (all === 1 ? "the only map" : `all ${inWords(all)} maps`) : `${inWords(n)} of ${inWords(all)} maps`}.`;
}

const byRate = (a: OnMap, b: OnMap) => b.won / b.of - a.won / a.of || b.games - a.games || a.map.localeCompare(b.map);
const judged = (t: Team, maps: readonly string[]) => maps.flatMap((m) => t.maps.get(m) ?? []).filter((m) => m.grade !== "few").sort(byRate);

/** The strongest and the weakest of these maps; null with fewer than two that can be judged. */
export function endsOf(t: Team, maps: readonly string[]): { best: OnMap; weakest: OnMap } | null {
  const list = judged(t, maps);
  return list.length > 1 ? { best: list[0], weakest: list[list.length - 1] } : null;
}

/** "12 games" */
export const gamesWords = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;

/** What a square says to somebody who cannot see it: "Red Foxes on Lotus: strong". */
export function squareLabel(t: Team, map: string): string {
  const on = t.maps.get(map);
  return `${t.name} on ${mapName(map)}: ${on ? GRADE_NAME[on.grade].toLowerCase() : "not played"}`;
}
/** The numbers behind a square, for the mouse. */
export function squareTitle(t: Team, map: string): string {
  const on = t.maps.get(map);
  return on ? `${on.pct}% of rounds, ${gamesWords(on.games)}` : "Not played";
}

// ---- one team

/** "Red Foxes are strongest on Bind, weakest on Lotus." */
export function teamTitle(t: Team): string {
  const ends = endsOf(t, t.now);
  if (!ends) return `${t.name} have too few games to compare maps.`;
  if (ends.best.pct === ends.weakest.pct) return `${t.name} win about as many rounds on every map.`;
  return `${t.name} are strongest on ${mapName(ends.best.map)}, weakest on ${mapName(ends.weakest.map)}.`;
}

/** The maps in play the team has played, by grade: the strongest first, among few games the most played first. */
export function teamGroups(t: Team): { grade: Grade; maps: OnMap[] }[] {
  const played = t.now.flatMap((m) => t.maps.get(m) ?? []);
  return GRADES.map((grade) => ({
    grade,
    maps: played.filter((m) => m.grade === grade).sort(grade === "few" ? (a, b) => b.games - a.games || a.map.localeCompare(b.map) : byRate),
  })).filter((g) => g.maps.length > 0);
}
/** The same maps in one row, in the order of the screens. */
export const teamMaps = (t: Team): string[] => teamGroups(t).flatMap((g) => g.maps.map((m) => m.map));

export interface ShelfRow {
  /** How many maps a row has room for: the same in every row, so that the pictures are equally large. */
  of: number;
  /** `goesOn`: the group began in the row above. */
  groups: { grade: Grade; goesOn: boolean; maps: OnMap[] }[];
}
/** Up to four maps stand in one row, more in two. A group that does not end in the first row goes on in the second. */
export function teamShelf(t: Team): ShelfRow[] {
  const flat = teamGroups(t).flatMap((g) => g.maps);
  const of = flat.length <= 4 ? Math.max(3, flat.length) : Math.ceil(flat.length / 2);
  const rows: ShelfRow[] = [];
  flat.forEach((m, i) => {
    if (i % of === 0) rows.push({ of, groups: [] });
    const { groups } = rows[rows.length - 1];
    const last = groups[groups.length - 1];
    if (last?.grade === m.grade) last.maps.push(m);
    else groups.push({ grade: m.grade, goesOn: i > 0 && !last && flat[i - 1].grade === m.grade, maps: [m] });
  });
  return rows;
}

/** "45 games in 2031. Not played: Abyss and Split." */
export function teamLine(t: Team): string {
  const never = t.now.filter((m) => !t.maps.has(m)).map(mapName);
  return `${gamesWords(t.games)} in ${yearsOf([t])}.${never.length ? ` Not played: ${listWords(never, "and")}.` : ""}`;
}

/** Over all maps, for the numbers behind the sentence. */
export function sidesOf(t: Team): { label: string; share: Share }[] {
  return [
    { label: "Attack", share: t.attack },
    { label: "Defense", share: t.defense },
    { label: "Pistol rounds", share: t.pistol },
  ].flatMap(({ label, share }) => (share ? [{ label, share }] : []));
}

// ---- find a team

/** Lower case without accents and with single spaces, so that "luna" finds "LÜNA". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").toLowerCase();
}

/** How many teams the search shows at once. */
export const HITS = 8;

/** The teams of every league whose name has these letters: names that start with them first, then the one with more games. */
export function findTeams(table: Table, query: string): { hits: Team[]; more: number } {
  const q = fold(query.trim());
  if (!q) return { hits: [], more: 0 };
  const starts = (t: Team) => (fold(t.name).startsWith(q) ? 0 : 1);
  const all = [...table.byId.values()].filter((t) => fold(t.name).includes(q)).sort((a, b) => starts(a) - starts(b) || b.games - a.games || a.name.localeCompare(b.name, "en"));
  return { hits: all.slice(0, HITS), more: Math.max(0, all.length - HITS) };
}
