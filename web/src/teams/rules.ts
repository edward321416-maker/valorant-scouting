// What the Teams screens claim about a team, and in which order they show teams and maps. Pure (no React, no fetch),
// so node --test can check it. The thresholds are written down in web/README.md ("Teams").
import type { TeamIndexEntry } from "../types.ts";

/** Fewer games on a map: too few to judge. The board shows a dot, the team page greys the card, no sentence names it. */
export const FEW_GAMES = 3;
/** Fewer maps in all: not on the board until "Show more", not ranked against the league. */
export const MIN_TEAM_MAPS = 10;
/** A map is strong from this share of rounds won, weak up to `WEAK`. */
export const STRONG = 0.55;
export const WEAK = 0.45;
/** Attack and defense differ when the team's gap to the league's average gap is at least this. */
export const SIDE_GAP = 0.03;
/** Fewer teams of its league to compare with: the side sentence compares with every team with MIN_TEAM_MAPS maps. */
export const MIN_PEERS = 5;
/** Our own teams stay on top of their league: Cloud9 and Cloud9 GC. */
export const OUR_TEAMS: ReadonlySet<string> = new Set(["79", "3429"]);
/** The league the board opens without one in the address. */
export const HOME_LEAGUE = "VCT Americas";

export interface Count {
  played: number;
  won: number;
}
export interface TeamMap {
  map: string;
  n: number; // maps played
  w: number; // maps won
  rate: number; // share of rounds won
  rounds: Count;
  thin: boolean; // fewer than FEW_GAMES games
}
/** A team as the Teams screens use it: from index.json, with the name to show. */
export interface Team {
  id: string;
  name: string;
  category: string;
  n: number;
  w: number;
  first: string;
  last: string;
  attack: Count;
  defense: Count;
  pistol: Count;
  maps: TeamMap[];
  lineup: { date: string; player_ids: string[]; names?: string[]; n_games: number } | null;
}

const none = (): Count => ({ played: 0, won: 0 });
export const share = (c: Count) => (c.played ? c.won / c.played : 0);

export function teamOf(e: TeamIndexEntry, name: string): Team {
  return {
    id: e.team_id,
    name,
    category: e.category,
    n: e.n_games,
    w: e.n_wins,
    first: e.first_played ?? e.last_played,
    last: e.last_played,
    attack: e.rounds?.attack ?? none(),
    defense: e.rounds?.defense ?? none(),
    pistol: e.pistol ?? none(),
    maps: (e.maps ?? []).map((m) => ({ map: m.map, n: m.n_games, w: m.n_wins, rate: share(m.rounds), rounds: m.rounds, thin: m.n_games < FEW_GAMES })),
    lineup: e.lineup ?? null,
  };
}

/** "lotus" -> "Lotus" (the same as the rest of the app). */
export const title = (s: string) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());
const words = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

/** Maps with FEW_GAMES or more games, most rounds won first (more games first on a tie). */
export const solid = (t: Team) => t.maps.filter((m) => !m.thin).sort((a, b) => b.rate - a.rate || b.n - a.n);

/** Best and weakest map: from two maps with FEW_GAMES or more games on; null before that. */
export function bestAndWeakest(t: Team): { best: TeamMap; weakest: TeamMap } | null {
  const s = solid(t);
  return s.length >= 2 ? { best: s[0], weakest: s[s.length - 1] } : null;
}

/** The teams the team is compared with: its league's teams with MIN_TEAM_MAPS or more maps (itself included when it has them). */
export const peersOf = (t: Team, all: readonly Team[]) => all.filter((x) => x.category === t.category && x.n >= MIN_TEAM_MAPS);

/** The sentence the team page opens with. */
export function say(t: Team, all: readonly Team[]): string {
  const s = solid(t);
  if (s.length < 2) return `Only ${t.n} maps so far, too few to name a strong or a weak map.`;
  const strong = s.filter((m) => m.rate >= STRONG).slice(0, 2).map((m) => title(m.map));
  const weak = s.filter((m) => m.rate <= WEAK).reverse().slice(0, 2).map((m) => title(m.map));
  const a = strong.length ? `Strong on ${words(strong)}` : "No clearly strong map";
  const b = weak.length ? `weak on ${words(weak)}` : "no clearly weak map";
  const peers = peersOf(t, all);
  const p = peers.length >= MIN_PEERS ? peers : all.filter((x) => x.n >= MIN_TEAM_MAPS);
  const sum = (f: (x: Team) => Count): Count => ({ played: p.reduce((q, x) => q + f(x).played, 0), won: p.reduce((q, x) => q + f(x).won, 0) });
  const lAtk = sum((x) => x.attack);
  const lDef = sum((x) => x.defense);
  // Nothing to compare with, or no rounds recorded: no side sentence rather than "About the same" from 0 of 0.
  const known = p.length > 0 && t.attack.played > 0 && t.defense.played > 0 && lAtk.played > 0 && lDef.played > 0;
  const d = known ? share(t.defense) - share(lDef) - (share(t.attack) - share(lAtk)) : 0;
  const side = !known ? "" : d >= SIDE_GAP ? " Better on defense than on attack." : d <= -SIDE_GAP ? " Better on attack than on defense." : " About the same on attack and defense.";
  return strong.length || weak.length ? `${a}, ${b}.${side}` : `Close to even on every map.${side}`;
}

// ---- the board

/** Most maps won (as a share) first, then more maps. */
export const byWins = (a: Team, b: Team) => share({ played: b.n, won: b.w }) - share({ played: a.n, won: a.w }) || b.n - a.n;

/**
 * The board's rows for a league: our team first, then the teams with MIN_TEAM_MAPS or more maps, then (with `more`)
 * the others, each group by share of maps won. A league without a team of MIN_TEAM_MAPS maps shows all. `hidden`: how
 * many the button would add; `firstMore`: the index of the first row it added (-1 when none).
 */
export function boardRows(all: readonly Team[], league: string, more: boolean): { rows: Team[]; hidden: number; firstMore: number } {
  const teams = all.filter((t) => t.category === league).sort(byWins);
  const big = teams.filter((t) => t.n >= MIN_TEAM_MAPS);
  const small = teams.filter((t) => t.n < MIN_TEAM_MAPS);
  const base = !big.length ? small : more ? [...big, ...small] : big;
  const us = base.find((t) => OUR_TEAMS.has(t.id));
  const rows = us ? [us, ...base.filter((t) => t !== us)] : base;
  const firstMore = big.length && more && small.length ? rows.findIndex((t) => t.n < MIN_TEAM_MAPS && t !== us) : -1;
  return { rows, hidden: teams.length - base.length, firstMore };
}

/** The board's columns: the maps of all the league's teams, most played first (a tie in the order of the rows). */
export function boardMaps(all: readonly Team[], league: string): string[] {
  const count = new Map<string, number>();
  for (const t of boardRows(all, league, true).rows) for (const m of t.maps) count.set(m.map, (count.get(m.map) ?? 0) + m.n);
  return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
}

/** The six shades of a square, from dark (loses most rounds) to light: by the number on the square, so 49 is always dark and 50 light. */
export const SHADE_LIMITS = [0.4, 0.45, 0.5, 0.55, 0.6];
export function shade(rate: number): number {
  const r = Math.round(rate * 100) / 100;
  const i = SHADE_LIMITS.findIndex((x) => r < x);
  return i < 0 ? SHADE_LIMITS.length : i;
}
export const isLight = (rate: number) => shade(rate) >= 3;
export const pct = (rate: number) => Math.round(rate * 100);
const mapsWord = (n: number) => `${n} ${n === 1 ? "map" : "maps"}`;

/** "NRG on Corrode: 52 of 81 rounds won, 4 maps" (and ", too few to judge" under FEW_GAMES). */
export function squareLabel(t: Team, m: TeamMap): string {
  return `${t.name} on ${title(m.map)}: ${m.rounds.won} of ${m.rounds.played} rounds won, ${mapsWord(m.n)}${m.thin ? ", too few to judge" : ""}`;
}

// ---- the team page: the comparison with the league

/** 1 + the number of teams with a higher value: ties share a rank. */
export const rankOf = (values: readonly number[], me: number) => 1 + values.filter((v) => v > me + 1e-9).length;
export const ord = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

export interface Strip {
  key: string;
  label: string;
  note: string;
  value: number;
  /** The other teams' values as positions 0..100 on the strip; the team's own position. */
  others: number[];
  at: number;
  /** "6th of 12", or null when the team is not ranked. */
  rank: string | null;
}
export interface Comparison {
  head: string;
  /** False: nobody to compare with, show the numbers without the strips. */
  strips: boolean;
  rows: Strip[];
}

const MEASURES: { key: string; label: string; note: string; of: (t: Team) => Count }[] = [
  { key: "maps", label: "Maps won", note: "Share of maps won", of: (t) => ({ played: t.n, won: t.w }) },
  { key: "attack", label: "Attack", note: "Attack rounds won", of: (t) => t.attack },
  { key: "defense", label: "Defense", note: "Defense rounds won", of: (t) => t.defense },
  { key: "pistol", label: "Pistols", note: "Pistol rounds won", of: (t) => t.pistol },
];

export function compare(t: Team, all: readonly Team[]): Comparison {
  const peers = peersOf(t, all);
  const ranked = peers.some((x) => x.id === t.id);
  const list = ranked ? peers : [...peers, t];
  const others = list.filter((x) => x.id !== t.id);
  const leagueSize = all.filter((x) => x.category === t.category).length;
  const tail = peers.length === leagueSize ? "" : ` with ${MIN_TEAM_MAPS} or more maps`;
  const teams = (n: number) => `${n} ${n === 1 ? "team" : "teams"}`;
  const head = !others.length
    ? ranked
      ? `The only team of ${t.category}${tail}, nobody to compare with`
      : `${t.n} maps, too few to compare`
    : ranked
      ? `Among the ${teams(list.length)} of ${t.category}${tail}`
      : `Next to the ${teams(peers.length)} of ${t.category}${tail}. ${t.n} maps are too few to rank`;
  const rows = MEASURES.map(({ key, label, note, of }) => {
    const v = (x: Team) => share(of(x));
    const values = list.map(v);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const x = (q: number) => (hi === lo ? 50 : ((q - lo) / (hi - lo)) * 100);
    const me = v(t);
    return { key, label, note, value: me, others: others.map((o) => x(v(o))), at: x(me), rank: ranked && others.length ? `${ord(rankOf(values, me))} of ${list.length}` : null };
  });
  return { head, strips: others.length > 0, rows };
}

// ---- dates

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2025-08-31" -> "Aug 31, 2025" (the date as written, no time zone). */
export function day(iso: string, year = true): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ""}`;
}
/** "Jan 16 to Aug 31, 2025", or with both years when they differ. */
export function span(from: string, to: string): string {
  return from.slice(0, 4) === to.slice(0, 4) ? `${day(from, false)} to ${day(to)}` : `${day(from)} to ${day(to)}`;
}
/** When the maps of these teams are from. */
export function mapsSpan(teams: readonly Team[]): string | null {
  if (!teams.length) return null;
  const from = teams.reduce((a, t) => (t.first < a ? t.first : a), teams[0].first);
  const to = teams.reduce((a, t) => (t.last > a ? t.last : a), teams[0].last);
  return `Maps from ${span(from, to)}`;
}

/** "Their last lineup, Aug 31, 2025. These five played 27 of 49 maps together." (the second sentence only when not all). */
export function lineupLine(t: Team): string | null {
  const l = t.lineup;
  if (!l) return null;
  const who = l.player_ids.length === 5 ? "These five" : `These ${l.player_ids.length}`;
  return `Their last lineup, ${day(l.date)}.${l.n_games < t.n ? ` ${who} played ${l.n_games} of ${t.n} maps together.` : ""}`;
}

/** "Cloud9 GC" -> "CG": what a team without art shows. */
export function initials(n: string): string {
  return (
    n
      .replace(/[^\p{L}\p{N} ]/gu, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || n.slice(0, 2)
  );
}
