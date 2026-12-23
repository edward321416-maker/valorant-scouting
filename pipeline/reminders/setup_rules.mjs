// Rules for the "setup" window: casts before a round's barrier drops (the buy phase), which belong to THAT round.
// Each constant is visible and provisional: change it here, nowhere else. Keys are normalized ability keys (lower case).

export const SETUP_WINDOW = 4; // window index: 0..3 are the timed windows after the barrier drops (0-20, 20-40, 40-60, 60-100 s)
export const SETUP_LABEL = "setup (before the barrier drops)";

// The setup window runs from the round's own start event to its barrier drop: no fixed length (the first round of a half has a longer buy phase).
// A cast after a round was won and before the next round started belongs to neither round and is only counted (`between`).

// Abilities placed from anywhere on the map (Astra's stars): where the caster stood says nothing about a place,
// so they are left out of EVERY window, the timed ones and the setup window.
export const NO_PLACE_KEYS = new Set(["stars"]);

// What a set-up is: utility that stays where it was put until the round starts, and how many of it a player can have
// out at once. Everything not in this table is not a set-up and is left out of the setup window (guns, dashes, throws
// that are gone when the round starts). The timed windows do not use it. Listed in docs/data-contract.md.
//  1: only the last cast of the round before the barrier drop counts (a repeat moves the one device somewhere else).
//  2: every cast counts, a place once per round.
// setupTableProblems() checks each entry against the casts after the barrier drop; build_web_snapshots.mjs stops on a contradiction.
export const SETUP_MAX_OUT = new Map([
  ...["turret", "alarmbot", "spycam", "trademark", "rendezvous", "barrier-mesh", "shear", "chokehold", "interceptor", "toxic-screen", "poison-cloud", "gatecrash", "barrier-orb"].map((k) => [k, 1]),
  ...["trapwire", "cyber-cage", "nanoswarm", "sonic-sensor", "razorvine", "crosscut"].map((k) => [k, 2]),
]);

const normalize = (k) => String(k).trim().replace(/\s+/g, " ").toLowerCase(); // same as normalizeKey() in aggregate.mjs

/**
 * The setup casts the table keeps, from tuples [game, round, player, ability, slot, x, y, rel] (rel negative): only
 * abilities in SETUP_MAX_OUT; an entry with 1 only its last cast before the barrier dropped in each round (per game,
 * player and ability), an entry with 2 all casts. `keep(cast)` drops casts before the rules apply.
 * Returns the casts of 2-entries in input order, then the 1-entries. Pure; used by aggregateGame() and build_web_snapshots.mjs.
 */
export function keptSetupCasts(casts, keep = () => true) {
  const last = new Map(); // "game|player|round|key" -> the cast that stood last
  const out = [];
  for (const c of casts) {
    const [gid, n, pid, ability, , , , rel] = c;
    const key = normalize(ability);
    const max = SETUP_MAX_OUT.get(key);
    if (!max || NO_PLACE_KEYS.has(key) || !keep(c)) continue;
    if (max === 1) {
      const k = `${gid}|${pid}|${n}|${key}`;
      if (!last.has(k) || rel > last.get(k)[7]) last.set(k, c);
    } else out.push(c);
  }
  out.push(...last.values());
  return out;
}

export const CHECK_PAIR_S = 12; // two casts this close in one round mean two out at once
export const CHECK_MIN_ROUNDS = 200; // entries with fewer rounds of data are not judged
export const CHECK_MAX_PAIR_SHARE = 0.1; // a 1-entry with pairs in this share of its rounds or more is contradicted

/**
 * Checks SETUP_MAX_OUT against casts AFTER the barrier drop (tuples as above, rel >= 0): per entry, the rounds
 * (game, round, player) with a cast and those with two casts within CHECK_PAIR_S. An entry with 1 is contradicted by
 * pairs in CHECK_MAX_PAIR_SHARE of its rounds or more, an entry with 2 by no pair at all; only with CHECK_MIN_ROUNDS rounds.
 * @returns {{problems: string[], stats: Record<string, {max:number, rounds:number, pairs:number}>}}
 */
export function setupTableProblems(casts, table = SETUP_MAX_OUT) {
  const times = new Map(); // key -> Map "game|round|player" -> rel[]
  for (const [gid, n, pid, ability, , , , rel] of casts) {
    const key = normalize(ability);
    if (!table.has(key)) continue;
    if (!times.has(key)) times.set(key, new Map());
    const m = times.get(key);
    const r = `${gid}|${n}|${pid}`;
    if (!m.has(r)) m.set(r, []);
    m.get(r).push(rel);
  }
  const problems = [];
  const stats = {};
  for (const [key, max] of table) {
    let rounds = 0;
    let pairs = 0;
    for (const ts of times.get(key)?.values() ?? []) {
      rounds++;
      ts.sort((a, b) => a - b);
      if (ts.some((t, i) => i > 0 && t - ts[i - 1] <= CHECK_PAIR_S)) pairs++;
    }
    stats[key] = { max, rounds, pairs };
    if (rounds < CHECK_MIN_ROUNDS) continue;
    if (max === 1 ? pairs / rounds >= CHECK_MAX_PAIR_SHARE : pairs === 0) problems.push(key);
  }
  return { problems, stats };
}
