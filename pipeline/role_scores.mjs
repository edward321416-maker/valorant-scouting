// Role adjustment for the win score (optimize_score.mjs): pure functions, no file access.
//
// Every role has another job, so its raw numbers differ (initiators assist more, duelists take more first duels) although
// all roles win about 50%. Each metric is therefore ranked against players of the same role, optionally leaning towards
// players of the same agent, and the weights may differ per role as far as the validation series support it.
import { percentiles } from "./player_scores.mjs";

// Roles as published by valorant-api.com/v1/agents (checked 2026-12-27); agent names as GRID writes them.
const AGENTS = {
  Controller: "astra brimstone clove harbor miks omen viper",
  Initiator: "breach fade gekko kay/o skye sova tejo",
  Duelist: "hush iso jett neon phoenix raze reyna waylay yoru",
  Sentinel: "chamber cypher deadlock killjoy sage veto vyse",
};
export const ROLES = Object.keys(AGENTS);
const ROLE_OF = new Map(ROLES.flatMap((r) => AGENTS[r].split(" ").map((a) => [a, r])));
/** Throws for an unknown agent: a silent default would score the player against the wrong group. */
export function roleOf(agent) {
  const role = ROLE_OF.get(String(agent).toLowerCase());
  if (!role) throw new Error(`Unknown agent "${agent}": add it to pipeline/role_scores.mjs`);
  return role;
}

/** Percentile (0-1) of each value among the rows with the same group key. */
export function groupPercentiles(values, groups) {
  const out = Array(values.length);
  for (const ids of Map.groupBy(values.keys(), (i) => groups[i]).values()) percentiles(ids.map((i) => values[i])).forEach((p, j) => (out[ids[j]] = p));
  return out;
}

/**
 * Role percentile mixed with the agent percentile. An agent with n rows counts n / (n + k), so rare agents stay close to
 * their role. k = Infinity: role only.
 */
export function rolePercentiles(values, roles, agents, k = Infinity) {
  const byRole = groupPercentiles(values, roles);
  if (k === Infinity) return byRole;
  const byAgent = groupPercentiles(values, agents);
  const n = new Map([...Map.groupBy(agents, (a) => a)].map(([a, l]) => [a, l.length]));
  return byRole.map((p, i) => {
    const w = n.get(agents[i]) / (n.get(agents[i]) + k);
    return w * byAgent[i] + (1 - w) * p;
  });
}

/** Mean score minus win rate per group, in points of 1,000: 0 means the group is neither favoured nor punished. */
export function groupBias(score, y, groups, minRows = 0) {
  const out = {};
  for (const [g, ids] of Map.groupBy(score.keys(), (i) => groups[i])) {
    if (ids.length < minRows) continue;
    const mean = (v) => ids.reduce((s, i) => s + v[i], 0) / ids.length;
    out[g] = { n: ids.length, mean_score: Math.round(mean(score)), win_rate: Math.round(1000 * mean(y)) / 10, bias: Math.round(mean(score) - 1000 * mean(y)) };
  }
  return out;
}
