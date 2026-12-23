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
// setupTableProblems() and setupShareProblems() check the table against the data; build_web_snapshots.mjs stops on a contradiction.
// Not in the table although placed before the round: Chamber's Rendezvous is recorded when he teleports, not when the anchor is
// placed; Barrier Mesh and Barrier Orb are round utility, their few buy-phase casts look like any other buy-phase cast.
export const SETUP_MAX_OUT = new Map([
  ...["turret", "alarmbot", "spycam", "trademark", "shear", "chokehold", "interceptor", "toxic-screen", "poison-cloud", "gatecrash"].map((k) => [k, 1]),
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

export const CHECK_MIN_SETUP_SHARE = 1 / 3; // share of an ability's rounds with a cast before the barrier drop
// Abilities outside the table that are often cast before the drop, and why they are still not a set-up.
export const SETUP_SHARE_EXCEPTIONS = new Map([
  ["stars", "placed from anywhere on the map (NO_PLACE_KEYS): the caster's spot says nothing"],
  ["high-gear", "movement: Neon runs during the buy phase, nothing stays in place"],
]);

/**
 * Per ability, the rounds (game, round, player) in which it is recorded at all, before or after the barrier drop, and
 * the share of them with a cast before the drop. A table entry below CHECK_MIN_SETUP_SHARE, or an ability outside the
 * table (and outside SETUP_SHARE_EXCEPTIONS) at or above it, is a contradiction; only with CHECK_MIN_ROUNDS rounds.
 * @returns {{problems: string[], stats: Record<string, {rounds:number, before:number, share:number, inTable:boolean}>}}
 */
export function setupShareProblems(setupCasts, afterCasts, table = SETUP_MAX_OUT, exceptions = SETUP_SHARE_EXCEPTIONS) {
  const all = new Map(); // key -> Set of rounds
  const before = new Map();
  const add = (m, c) => {
    const key = normalize(c[3]);
    if (!m.has(key)) m.set(key, new Set());
    m.get(key).add(`${c[0]}|${c[1]}|${c[2]}`);
  };
  for (const c of setupCasts) {
    add(all, c);
    add(before, c);
  }
  for (const c of afterCasts) add(all, c);
  const problems = [];
  const stats = {};
  for (const [key, rs] of [...all].sort((a, b) => a[0].localeCompare(b[0]))) {
    const b = before.get(key)?.size ?? 0;
    const share = b / rs.size;
    const inTable = table.has(key);
    stats[key] = { rounds: rs.size, before: b, share, inTable };
    if (rs.size < CHECK_MIN_ROUNDS) continue;
    if (inTable ? share < CHECK_MIN_SETUP_SHARE : share >= CHECK_MIN_SETUP_SHARE && !exceptions.has(key)) problems.push(key);
  }
  for (const key of table.keys()) if (!stats[key]) stats[key] = { rounds: 0, before: 0, share: 0, inTable: true };
  return { problems, stats };
}
