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
