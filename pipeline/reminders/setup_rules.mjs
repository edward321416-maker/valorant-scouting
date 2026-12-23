// Rules for the "setup" window: casts before a round's barrier drops (the buy phase), which belong to THAT round.
// Each constant is visible and provisional: change it here, nowhere else. Keys are normalized ability keys (lower case).

export const SETUP_WINDOW = 4; // window index: 0..3 are the timed windows after the barrier drops (0-20, 20-40, 40-60, 60-100 s)
export const SETUP_LABEL = "setup (before the barrier drops)";

// The setup window runs from the round's own start event to its barrier drop: no fixed length (the first round of a half has a longer buy phase).
// A cast after a round was won and before the next round started belongs to neither round and is only counted (`between`).

// Casts that move the caster: left out of the setup window.
export const MOVEMENT_KEYS = new Set(["high-gear", "updraft", "tailwind", "blast-pack", "shrouded-step", "dismiss", "run-it-back"]);

// Abilities placed from anywhere on the map (Astra's stars): where the caster stood says nothing about a place,
// so they are left out of EVERY window, the timed ones and the setup window.
export const NO_PLACE_KEYS = new Set(["stars"]);

// A device that exists once: only where it stood LAST before the barrier dropped counts. Abilities with several charges
// (Trapwire, Cyber Cage, Nanoswarm, Sonic Sensor, Shear ...) are not listed: each area counts once per round.
export const SINGLE_DEVICE_KEYS = new Set(["turret", "alarmbot", "spycam", "trademark", "toxic-screen", "gatecrash", "razorvine", "boom-bot", "barrier-orb"]);

const normalize = (k) => String(k).trim().replace(/\s+/g, " ").toLowerCase(); // same as normalizeKey() in aggregate.mjs

/**
 * The setup casts these rules keep, from tuples [game, round, player, ability, slot, x, y, rel] (rel negative):
 * no MOVEMENT_KEYS, no NO_PLACE_KEYS; a SINGLE_DEVICE_KEYS ability only its last cast before the barrier dropped in each
 * round (per game, player and ability); every other ability, all casts. `keep(cast)` drops casts before the rules apply.
 * Returns the other casts in input order, then the devices. Pure; used by aggregateGame() and build_web_snapshots.mjs.
 */
export function keptSetupCasts(casts, keep = () => true) {
  const lastDevice = new Map(); // "game|player|round|key" -> the cast that stood last
  const out = [];
  for (const c of casts) {
    const [gid, n, pid, ability, , , , rel] = c;
    const key = normalize(ability);
    if (!keep(c) || MOVEMENT_KEYS.has(key) || NO_PLACE_KEYS.has(key)) continue;
    if (SINGLE_DEVICE_KEYS.has(key)) {
      const k = `${gid}|${pid}|${n}|${key}`;
      if (!lastDevice.has(k) || rel > lastDevice.get(k)[7]) lastDevice.set(k, c);
    } else out.push(c);
  }
  out.push(...lastDevice.values());
  return out;
}
