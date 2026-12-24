// The team page's players and "What they repeat". Pure, so it can be tested.
import type { MapReport, Tendency, TeamReport } from "../types.ts";

/** A utility habit as the row shows it, read from the pattern's text (pipeline/build_web_snapshots.mjs writes it). */
export interface HabitText {
  player: string;
  agent: string;
  ability: string;
  area: string;
  /** "first 20 s", "20–40 s", "after 60 s" */
  when: string;
}

const UTILITY = /^(.+?) \(([^()]+)\) uses (.+?) from (.+?) (?:in the (first \d+ s)|at (\d+–\d+ s)|(after \d+ s))$/;

/** "Ethan (Kay/O) uses ZERO/point from Mid Window in the first 20 s" -> its parts; null when the text has another form. */
export function readHabit(text: string): HabitText | null {
  const m = UTILITY.exec(text);
  if (!m) return null;
  return { player: m[1], agent: m[2], ability: m[3], area: m[4], when: m[5] ?? m[6] ?? m[7] };
}

/** A habit must come from at least this many rounds and games to be listed. */
export const HABIT_MIN_ROUNDS = 8;
export const HABIT_MIN_GAMES = 3;
export const HABIT_ROWS = 5;

export type MapHabit = Tendency & { map: string };

/** Utility habits of these players: 8 or more rounds, seen in 3 or more games, best rate first, five rows. */
export function habitsOf(report: TeamReport, names: ReadonlySet<string>): MapHabit[] {
  return report.maps
    .flatMap((m) => m.tendencies.map((t) => ({ ...t, map: m.map })))
    .filter((t) => t.kind === "utility" && t.of >= HABIT_MIN_ROUNDS && (t.n_games ?? 0) >= HABIT_MIN_GAMES && !!t.player_name && names.has(t.player_name))
    .sort((a, b) => b.n / b.of - a.n / a.of)
    .slice(0, HABIT_ROWS);
}

export interface Player {
  id: string;
  name: string;
  /** Every name the team file has for the player (habits name players by name). */
  names: string[];
  n: number;
  /** Agents with maps, most first. */
  agents: { agent: string; n: number }[];
}

/**
 * The players of the lineup with their agents and counts for this team only, most maps first. `current`: their names in
 * the last game (index.json `lineup.names`), shown when given; habits are found under any of a player's names.
 */
export function lineupPlayers(maps: readonly MapReport[], ids: readonly string[], current: readonly string[] = []): Player[] {
  return ids
    .map((id, i) => {
      const names: string[] = current[i] ? [current[i]] : [];
      const agents = new Map<string, number>();
      for (const m of maps)
        for (const p of m.players) {
          if (p.player_id !== id) continue;
          if (!names.includes(p.name)) names.push(p.name);
          for (const a of p.agents) agents.set(a.agent, (agents.get(a.agent) ?? 0) + a.n_games);
        }
      const list = [...agents].map(([agent, n]) => ({ agent, n })).sort((a, b) => b.n - a.n);
      return { id, name: names[0] ?? id, names, n: list.reduce((s, a) => s + a.n, 0), agents: list };
    })
    .sort((a, b) => b.n - a.n);
}

/** The name a habit row shows: the player's current name when the habit was seen under an older one. */
export function currentName(players: readonly Player[], name: string): string {
  return players.find((p) => p.names.includes(name))?.name ?? name;
}

/** "Initiator", or "Duelist, initiator" when no role has 60% of the player's maps; null without roles. */
export function roleOf(p: Player, roleByAgent: Readonly<Record<string, string>>): string | null {
  const count = new Map<string, number>();
  for (const a of p.agents) {
    const r = roleByAgent[a.agent];
    if (r) count.set(r, (count.get(r) ?? 0) + a.n);
  }
  const l = [...count].sort((a, b) => b[1] - a[1]);
  if (!l.length || !p.n) return null;
  return l[0][1] / p.n >= 0.6 || !l[1] ? l[0][0] : `${l[0][0]}, ${l[1][0].toLowerCase()}`;
}
