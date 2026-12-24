// Team names as the team app shows them, and the search of the top bar. Pure, so it can be tested.
import type { TeamIndexEntry } from "../types.ts";

/** "MIBR (1)" -> "MIBR": the number only tells same-named teams apart in the data. */
export const plainName = (n: string) => n.replace(/\s*\(\d+\)$/, "").trim();

/**
 * The name to show for every team, by id: without the data's "(1)". Two teams of one league with the same name get
 * their years: "Shopify Rebellion Gold 2025", "... 2026" (or "2025–26" for a team that played in both).
 */
export function displayNames(teams: readonly Pick<TeamIndexEntry, "team_id" | "name" | "category" | "last_played" | "first_played">[]): Map<string, string> {
  const groups = new Map<string, typeof teams[number][]>();
  for (const t of teams) {
    const k = `${plainName(t.name)}|${t.category}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out = new Map<string, string>();
  for (const list of groups.values()) {
    for (const t of list) {
      const base = plainName(t.name);
      if (list.length === 1) {
        out.set(t.team_id, base);
        continue;
      }
      const a = (t.first_played ?? t.last_played).slice(0, 4);
      const b = t.last_played.slice(0, 4);
      out.set(t.team_id, `${base} ${a === b ? a : `${a}–${b.slice(2)}`}`);
    }
  }
  return out;
}

/** Lower case without accents: "KRÜ" and "kru", "Leviatán" and "leviatan" are the same. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The teams whose name has the query in it, any league, most maps first. Nothing for an empty query. */
export function findTeams<T extends { name: string; n: number }>(teams: readonly T[], query: string): T[] {
  const q = fold(query.trim());
  if (!q) return [];
  return teams.filter((t) => fold(t.name).includes(q)).sort((a, b) => b.n - a.n);
}

/** "Game Changers NA" -> "GC North America": the league's short name on its button and next to a search hit. */
const SHORT: Readonly<Record<string, string>> = {
  "Game Changers NA": "GC North America",
  "Game Changers Brazil": "GC Brazil",
  "Game Changers LATAM": "GC LATAM",
  "Game Changers EMEA": "GC EMEA",
  "Game Changers Asia-Pacific": "GC Asia-Pacific",
  "Game Changers Championship": "GC Championship",
};
export const leagueShort = (c: string) => SHORT[c] ?? c;
