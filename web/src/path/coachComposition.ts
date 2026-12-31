// Shared by the isolated producer and the two readers. Only canonical catalog keys
// or an explicit tie cross the summary boundary. Missing evidence never breaks a rate.
import { MAX_GAMES, percentOf } from "./roundRules.ts";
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

/** How often each agent was used on one map and in how many of those games the team won, keys in alphabetical order. */
export type AgentGames = Record<string, { played: number; won: number }>;

/** Counts agents over the counted games of one map, `results[i]` being whether game i was won (true or false); null when any game has no clear
 *  five or no clear result (never a partial count). */
export function agentGames(samples: readonly (Five | null)[], results: readonly boolean[]): AgentGames | null {
  if (!samples.length || samples.length !== results.length || results.some((r) => typeof r !== "boolean")) return null;
  const counts = new Map<string, { played: number; won: number }>();
  for (const [i, names] of samples.entries()) {
    if (!names) return null;
    for (const name of names) {
      const c = counts.get(name) ?? { played: 0, won: 0 };
      c.played++;
      if (results[i]) c.won++;
      counts.set(name, c);
    }
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** `agents` of a map cell with `games` games and `rate`: catalog agents only, exactly `{ played, won }` each, whole counts with 1 <= played <= games and
 *  0 <= won <= played, at least five agents (six for a tie), every agent of a composition list present, and a total of exactly 5 x games played and
 *  5 x W won, where W = the games the team won on the map. W is read from the agents themselves (the sum of `won` over five), must be a whole number
 *  from 0 to `games` and must give `rate` by the map rate formula; then no agent has more wins than the map has (won <= W) or more losses than the map
 *  has (played - won <= games - W). `rounds` is not compared with W as well: up to 100 games the rate allows only one W, so the rounds are already
 *  checked against it, and more than 100 games of one five on one map before a match do not occur. One copy for the writer, the release check and the reader. */
export function validAgents(value: unknown, games: number, composition: unknown, rate: unknown): value is AgentGames {
  if (!Number.isInteger(games) || games <= 0 || games > MAX_GAMES || typeof rate !== "number" || typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length < (composition === "tie" ? 6 : 5)) return false; // two different fives have at least six agents between them
  let played = 0, won = 0;
  const uses: { p: number; w: number }[] = [];
  for (const [name, use] of entries) {
    if (!allowed.has(name) || typeof use !== "object" || use === null || Array.isArray(use)) return false;
    const keys = Object.keys(use);
    if (keys.length !== 2 || !keys.includes("played") || !keys.includes("won")) return false;
    const { played: p, won: w } = use as { played: unknown; won: unknown };
    if (typeof p !== "number" || typeof w !== "number" || !Number.isInteger(p) || !Number.isInteger(w)) return false;
    if (p < 1 || p > games || w < 0 || w > p) return false;
    played += p;
    won += w;
    uses.push({ p, w });
  }
  if (played !== 5 * games || won % 5 !== 0) return false;
  const wins = won / 5;
  if (wins > games || percentOf(wins, games) !== rate) return false;
  if (uses.some(({ p, w }) => w > wins || p - w > games - wins)) return false;
  return !Array.isArray(composition) || composition.every((name) => Object.hasOwn(value, name));
}
