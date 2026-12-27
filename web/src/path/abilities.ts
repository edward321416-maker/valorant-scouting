// What a player does with a basic ability, in plain words that fit into "skuba [throws Snake Bite] from A Lobby".
// The names are the game's own; the match data writes some of them in capitals, so they are looked up by their letters.

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const SAYS: Readonly<Record<string, string>> = {
  "astra Nebula": "smokes",
  "breach Flashpoint": "flashes",
  "breach Fault Line": "fires Fault Line",
  "breach Aftershock": "fires Aftershock",
  "brimstone Sky Smoke": "smokes",
  "brimstone Stim Beacon": "drops a Stim Beacon",
  "brimstone Incendiary": "shoots Incendiary",
  "chamber Rendezvous": "sets Rendezvous",
  "chamber Trademark": "sets a Trademark",
  "clove Ruse": "smokes",
  "clove Meddle": "throws Meddle",
  "cypher Cyber Cage": "sets a Cyber Cage",
  "cypher Spycam": "sets a Spycam",
  "cypher Trapwire": "sets a Trapwire",
  "deadlock Sonic Sensor": "sets a Sonic Sensor",
  "deadlock Barrier Mesh": "throws Barrier Mesh",
  "deadlock GravNet": "throws GravNet",
  "fade Seize": "throws Seize",
  "fade Haunt": "throws Haunt",
  "fade Prowler": "sends a Prowler",
  "gekko Wingman": "sends Wingman",
  "gekko Dizzy": "sends Dizzy",
  "gekko Mosh Pit": "throws Mosh Pit",
  "harbor High Tide": "sets the wall",
  "harbor Storm Surge": "throws Storm Surge",
  "harbor Cove": "throws Cove",
  "iso Undercut": "throws Undercut",
  "jett Cloudburst": "throws Cloudburst",
  "jett Tailwind": "dashes",
  "kay/o FRAG/ment": "throws FRAG/ment",
  "kay/o FLASH/drive": "flashes",
  "kay/o ZERO/point": "throws ZERO/point",
  "killjoy Nanoswarm": "throws a Nanoswarm",
  "killjoy Alarmbot": "sets an Alarmbot",
  "killjoy Turret": "sets a Turret",
  "neon Relay Bolt": "throws Relay Bolt",
  "neon Fast Lane": "sets the walls",
  "omen Paranoia": "sends Paranoia",
  "omen Dark Cover": "smokes",
  "omen Shrouded Step": "teleports",
  "phoenix Blaze": "sets the wall",
  "phoenix Hot Hands": "throws Hot Hands",
  "phoenix Curveball": "flashes",
  "raze Blast Pack": "throws a Blast Pack",
  "raze Paint Shells": "throws Paint Shells",
  "raze Boom Bot": "sends a Boom Bot",
  "reyna Leer": "throws Leer",
  "sage Slow Orb": "throws a Slow Orb",
  "sage Barrier Orb": "sets the wall",
  "skye Trailblazer": "sends Trailblazer",
  "skye Guiding Light": "flashes",
  "sova Shock Bolt": "shoots Shock Bolt",
  "sova Recon Bolt": "shoots Recon Bolt",
  "sova Owl Drone": "flies the Owl Drone",
  "tejo Guided Salvo": "fires Guided Salvo",
  "tejo Special Delivery": "throws Special Delivery",
  "tejo Stealth Drone": "flies the Stealth Drone",
  "veto Interceptor": "sets an Interceptor",
  "veto Crosscut": "sets Crosscut",
  "veto Chokehold": "throws Chokehold",
  "viper Poison Cloud": "throws Poison Cloud",
  "viper Snake Bite": "throws Snake Bite",
  "viper Toxic Screen": "sets the wall",
  "vyse Shear": "sets Shear",
  "vyse Arc Rose": "flashes",
  "vyse Razorvine": "sets Razorvine",
  "waylay Saturate": "throws Saturate",
  "waylay Lightspeed": "dashes",
  "yoru Fakeout": "sends a Fakeout",
  "yoru Blindside": "flashes",
  "yoru Gatecrash": "sets a Gatecrash",
};

/** Before the round nobody can be flashed yet: these abilities are only put in place. */
const BEFORE_ROUND: Readonly<Record<string, string>> = { "vyse Arc Rose": "sets Arc Rose" };

const byLetters = (t: Readonly<Record<string, string>>) => new Map(Object.entries(t).map(([k, v]) => [letters(k), v]));
const says = byLetters(SAYS);
const before = byLetters(BEFORE_ROUND);

/** "throws Snake Bite"; an ability the table does not know (a new agent, an ultimate): "uses Waveform". `name`: the ability's name as the page shows it. */
export function doesWhat(agent: string, name: string, beforeRound: boolean): string {
  const key = letters(agent + name);
  return (beforeRound ? before.get(key) : undefined) ?? says.get(key) ?? `uses ${name}`;
}

/** What somebody did, as a thing: "Birch's flash". Everything else goes by the ability's own name: "ash's Paint Shells". */
const THING: Readonly<Record<string, string>> = { flashes: "flash", smokes: "smoke", dashes: "dash", teleports: "teleport", "sets the wall": "wall", "sets the walls": "walls" };

/** "flash", "smoke", "Paint Shells". `name` and `beforeRound` as in `doesWhat`. */
export const whatThing = (agent: string, name: string, beforeRound: boolean): string => THING[doesWhat(agent, name, beforeRound)] ?? name;
