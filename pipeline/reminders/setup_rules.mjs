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
