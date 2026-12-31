// Shared by the isolated producer and the two readers. Only canonical catalog keys
// or an explicit tie cross the summary boundary. Missing evidence never breaks a rate.
import { SCRIM_AGENTS } from "./scrims/agents.ts";
import type { Five } from "./scrims/model.ts";

const allowed = new Set<string>(SCRIM_AGENTS.map(({ key }) => key));
export type Composition = Five | "tie";

export function canonical(value: unknown): Five | null {
  if (!Array.isArray(value) || value.length !== 5) return null;
  const names = Array.from(value, (s) => typeof s === "string" ? s.trim().toLowerCase() : "");
  if (new Set(names).size !== 5) return null;
  const [a, b, c, d, e] = names.sort();
  const known = (key: string): key is Five[number] => allowed.has(key);
  return known(a) && known(b) && known(c) && known(d) && known(e) ? [a, b, c, d, e] : null;
}

export function validComposition(value: unknown, games: number): value is Composition {
  if (value === "tie") return games >= 2;
  return games > 0 && Array.isArray(value) && canonical(value) !== null && value.every((s) => allowed.has(s));
}

export function frequentFive(samples: readonly (Five | null)[]): Composition | null {
  const counts = new Map<string, { names: Five; count: number }>();
  for (const names of samples) {
    if (!names) return null;
    const key = names.join(",");
    counts.set(key, { names, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const [first, second] = [...counts.values()].sort((a, b) => b.count - a.count);
  if (!first) return null;
  return first.count === second?.count ? "tie" : first.names;
}

/** How many games each agent was used on one map, keys in alphabetical order. */
export type AgentGames = Record<string, number>;

/** Counts agents over the counted games of one map; null when any game has no clear five (never a partial count). */
export function agentGames(samples: readonly (Five | null)[]): AgentGames | null {
  if (!samples.length) return null;
  const counts = new Map<string, number>();
  for (const names of samples) {
    if (!names) return null;
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** `agents` of a map cell with `games` games: catalog agents only, whole counts from 1 to `games`, at least five agents (six for a tie), a total
 *  of exactly 5 x games, and every agent of a composition list present. One copy for the writer, the release check and the reader. */
export function validAgents(value: unknown, games: number, composition?: unknown): value is AgentGames {
  if (!Number.isInteger(games) || games <= 0 || typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length < (composition === "tie" ? 6 : 5)) return false; // two different fives have at least six agents between them
  let total = 0;
  for (const [name, n] of entries) {
    if (!allowed.has(name) || typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > games) return false;
    total += n;
  }
  if (total !== 5 * games) return false;
  return !Array.isArray(composition) || composition.every((name) => Object.hasOwn(value, name));
}
