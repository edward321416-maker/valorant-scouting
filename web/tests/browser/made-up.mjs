// Nine made-up matches for looking at the new page (path.html) and for its browser check: every kind of map plan, and
// line-ups that are stable, new, or partly gone. Teams, players, dates and results are invented and set in 2031; the
// team ids are real ones only so that the page finds the game's own team cards (900 has none on purpose).
//
//   node web/tests/browser/made-up.mjs <folder outside this repository>
//   PREP_DATA_DIR=<that folder> npm run dev        (in web/), then open /path.html
//
// Writes matches.json and, per match, match_prep.json, reminder_candidates.json, match_scenes.json and match_path.json,
// and how the match went: match_outcome.json and reminder_outcome.json (match_path and reminder_outcome are built by the
// pipeline's own code); the first match also has example_lines.json. Three matches have a file or two less on purpose.
// Also paths/<team id>.json for a few teams of the made-up table (made-up-teams.mjs, which has the table itself).
// It never writes inside the repository: the data guard blocks these file names there, made up or not.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { crowdOf } from "../../../pipeline/path/crowd.mjs";
import { gridArea } from "../../../pipeline/reminders/areas.mjs";
import { latestLineup, mapFive, teamGames } from "../../../pipeline/path/five.mjs";
import { pathHabits } from "../../../pipeline/path/habits.mjs";
import { buildMatchPath } from "../../../pipeline/path/match_path.mjs";
import { TEAM_PATH_KIND, TEAM_PATH_SCHEMA_VERSION } from "../../../pipeline/path/team_path.mjs";
import { buildOutcome } from "../../../pipeline/reminders/outcome.mjs";
import { habitKey } from "../../../pipeline/reminders/scenes.mjs";
import { readClose } from "../../src/path/close.ts";
import { madeUpIndex, SHOWN } from "./made-up-teams.mjs";

const DAY = 86400000;
const US = { id: "79", name: "Cloud9" };

// Who plays: five names, then who played earlier in the season (used where a map says `gone`).
const TEAMS = {
  97: { name: "Red Foxes", now: ["ash", "Birch", "cedar", "elm", "Juniperberry"], before: ["gum"] },
  337: { name: "Blue Herons", now: ["basil", "Mint", "sage", "thyme", "dill"], before: ["Clove"] },
  1079: { name: "Grey Owls", now: ["flint", "Slate", "chalk", "marl", "Opal"], before: ["onyx"] },
  1611: { name: "Teal Otters", now: ["brook", "Delta", "fjord", "lagoon", "tide"], before: ["marsh"] },
  96: { name: "Gold Toads", now: ["amber", "Copper", "nickel", "tin", "zinc"], before: ["Brass", "cobalt", "iron"] },
  53367: { name: "Violet Crabs", now: ["iris", "Lilac", "pansy", "tulip", "aster"], before: ["poppy"] },
  281: { name: "Green Moths eSports", now: ["fern", "Moss", "reed", "clover", "ivy"], before: ["sedge"] },
  99: { name: "Night Cats", now: ["orion", "Vega", "lyra", "rigel", "nova"], before: ["mira", "Altair"] },
  900: { name: "White Storks (1)", now: ["north", "Gale", "breeze", "zephyr", "squall"], before: ["mist"] },
  // Teams of the table without a match.
  6101: { name: "Copper Jays", now: ["pepper", "Clover", "anise", "cumin", "saffron"], before: [] },
  6102: { name: "Thunder Valley Salamanders", now: ["comet", "Pulsar", "quasar", "nebula", "Meteor"], before: ["halo", "corona", "Eclipse", "zenith", "umbra"] },
  6103: { name: "Ivory Magpies", now: ["linen", "Velvet", "tweed", "denim", "satin"], before: [] },
  6104: { name: "Pale Kestrels", now: ["cello", "Viola", "banjo", "lute", "harp"], before: [] },
  6105: { name: "Winter Sparrows", now: ["almond", "Hazel", "pecan", "walnut", "cashew"], before: [] },
  6106: { name: "Dusty Swifts", now: ["arrow", "Quiver", "bolt", "shaft", "nock"], before: [] },
};

// The plan of each match, newest first. `rate`: share of rounds won by Cloud9 and by the opponent, with their games.
// `five`: [games on the map, how many of them in a row with the same five agents, players who are gone, who has a habit].
const MATCHES = [
  { series: "900001", them: 97, day: "2031-08-29", stage: "Stage 2", pick: ["ascent"], practice: ["pearl", "split"], ban: ["lotus", "haven"], usual: ["icebox"], hold: ["bind"], fallback: "pearl",
    five: { ascent: [5, 5, 0, [0]], pearl: [8, 3, 0, [0, 1, 2]], split: [6, 3, 0, [0, 1, 4]], lotus: [2, 1, 0, [0]], haven: [4, 2, 1, []], icebox: [2, 2, 0, []], bind: [3, 1, 0, [0]] } },
  { series: "900002", them: 337, day: "2031-08-24", stage: "Stage 2", pick: ["lotus", "corrode"], practice: ["sunset"], ban: ["bind"], usual: ["split"], hold: ["haven", "icebox"], fallback: null,
    five: { lotus: [7, 4, 0, [0, 1]], corrode: [4, 4, 0, [0]], sunset: [5, 1, 0, []], bind: [6, 2, 0, [0]], split: [3, 3, 0, []], haven: [1, 1, 0, []], icebox: [0, 0, 0, []] } },
  { series: "900003", them: 1079, day: "2031-08-22", stage: "Stage 2", pick: [], practice: ["split", "ascent"], ban: ["pearl", "bind"], usual: ["haven"], hold: ["icebox", "corrode"], fallback: "ascent",
    five: { split: [5, 2, 0, []], ascent: [9, 6, 0, [0]], pearl: [3, 3, 0, []], bind: [4, 1, 0, []], haven: [2, 2, 0, []], icebox: [2, 1, 1, []], corrode: [1, 1, 0, []] } },
  { series: "900004", them: 1611, day: "2031-08-21", stage: "Stage 2", pick: ["icebox", "sunset"], practice: [], ban: ["haven"], usual: ["pearl", "lotus"], hold: ["ascent", "split"], fallback: null,
    five: { icebox: [6, 6, 0, [0, 1]], sunset: [4, 2, 0, [0]], haven: [5, 3, 0, [0]], pearl: [3, 1, 0, []], lotus: [2, 2, 0, []], ascent: [1, 1, 0, []], split: [0, 0, 0, []] } },
  { series: "900005", them: 96, day: "2031-08-17", stage: "Stage 2", pick: [], practice: ["bind", "sunset", "icebox"], ban: ["corrode", "pearl"], usual: [], hold: ["lotus", "ascent"], fallback: "bind",
    five: { bind: [11, 4, 0, [0]], sunset: [6, 2, 0, [0]], icebox: [2, 2, 3, []], corrode: [3, 1, 2, []], pearl: [5, 5, 0, []], lotus: [1, 1, 1, []], ascent: [4, 1, 0, []] } },
  { series: "900006", them: 53367, day: "2031-08-08", stage: "Stage 2", pick: ["corrode", "haven"], practice: [], ban: [], usual: ["ascent", "bind"], hold: ["lotus", "pearl", "sunset"], fallback: null,
    five: { corrode: [4, 4, 0, [0]], haven: [6, 2, 0, [0, 1, 2, 3, 4]], ascent: [3, 2, 0, [0]], bind: [2, 1, 0, []], lotus: [2, 2, 0, []], pearl: [1, 1, 0, []], sunset: [1, 1, 0, []] } },
  { series: "900007", them: 281, day: "2031-07-27", stage: "Stage 2", without: ["match_scenes.json", "reminder_outcome.json"], pick: ["split"], practice: [], ban: ["sunset", "corrode"], usual: [], hold: ["pearl", "haven", "ascent", "lotus", "breeze", "summit"], fallback: "haven",
    five: { split: [5, 3, 0, [0]], sunset: [4, 4, 0, []], corrode: [2, 1, 0, []], pearl: [2, 2, 0, []], haven: [1, 1, 0, []], ascent: [3, 1, 0, []], lotus: [1, 1, 0, []], breeze: [2, 2, 0, [0]], summit: [2, 2, 0, [0]] } },
  { series: "900008", them: 99, day: "2031-07-18", stage: "Stage 2", without: ["reminder_candidates.json"], last: "Stage 1", pick: [], practice: [], ban: [], usual: [], hold: ["abyss", "ascent", "bind", "fracture", "haven", "lotus", "pearl", "sunset"], pool: "unknown", fallback: null,
    five: { abyss: [2, 1, 0, []], ascent: [6, 3, 0, [0]], bind: [4, 4, 0, []], fracture: [3, 2, 2, []], haven: [7, 2, 0, [0, 1]], lotus: [5, 1, 0, []], pearl: [3, 3, 0, []], sunset: [0, 0, 0, []] } },
  { series: "900009", them: 900, day: "2031-04-06", stage: "Stage 1", pick: ["haven"], practice: [], ban: ["fracture"], usual: [], hold: ["abyss", "bind", "corrode", "icebox", "sunset"], fallback: null,
    five: { haven: [3, 3, 0, [0]], fracture: [2, 2, 0, [0]], abyss: [1, 1, 0, []], bind: [2, 1, 0, []], corrode: [0, 0, 0, []], icebox: [1, 1, 0, []], sunset: [1, 1, 0, []] } },
];

// Five agents per map; the sixth takes the place of the last one in games before the line-up was settled.
const COMPS = {
  abyss: ["jett", "sova", "omen", "cypher", "kay/o", "astra"], breeze: ["jett", "sova", "viper", "cypher", "kay/o", "skye"], ascent: ["jett", "sova", "omen", "killjoy", "kay/o", "phoenix"], bind: ["raze", "brimstone", "viper", "skye", "cypher", "gekko"],
  corrode: ["waylay", "sova", "viper", "vyse", "omen", "breach"], fracture: ["neon", "breach", "brimstone", "chamber", "fade", "raze"], haven: ["neon", "sova", "omen", "killjoy", "breach", "iso"],
  icebox: ["jett", "sova", "viper", "killjoy", "harbor", "sage"], lotus: ["raze", "fade", "omen", "vyse", "viper", "clove"], pearl: ["yoru", "fade", "astra", "deadlock", "kay/o", "tejo"],
  split: ["raze", "skye", "clove", "cypher", "breach", "viper"], sunset: ["neon", "gekko", "omen", "cypher", "breach", "reyna"],
  summit: ["sova", "jett", "omen", "cypher", "kay/o", "skye"],
};
// Where the habits happen (by player) and where the others can be, as ratios of the minimap's width and height.
const AREAS = { abyss: ["A Main", "B Main"], ascent: ["B Main", "A Lobby", "A Main"], bind: ["A Lobby", "B Long", "A Short"], breeze: ["B Main"], corrode: ["A Main", "B Lobby"], fracture: ["B Main", "A Main"], haven: ["C Lobby", "A Sewer", "C Long", "B Back", "A Lobby"], icebox: ["B Garage", "A Belt"], lotus: ["A Lobby", "C Lobby", "B Main"], pearl: ["B Ramp", "A Main", "B Main"], split: ["A Lobby", "B Lobby", "A Ramps", "B Tower", "Defender Spawn"], summit: ["A Main"], sunset: ["A Lobby", "B Main"] };
export const SPOTS = {
  abyss: { "A Main": [0.63, 0.19], "B Main": [0.62, 0.86], "Attacker Spawn": [0.9, 0.42], "Defender Spawn": [0.07, 0.42] },
  ascent: { "B Main": [0.41, 0.71], "A Lobby": [0.6, 0.26], "A Main": [0.48, 0.2], "A Garden": [0.29, 0.31], "B Boat House": [0.27, 0.89], "Attacker Spawn": [0.82, 0.57], "Defender Spawn": [0.13, 0.43] },
  bind: { "A Lobby": [0.76, 0.61], "B Long": [0.19, 0.52], "A Short": [0.62, 0.5], "B Window": [0.32, 0.45], "Attacker Spawn": [0.58, 0.94], "Defender Spawn": [0.52, 0.1] },
  breeze: { "B Main": [0.142, 0.524], "Attacker Spawn": [0.456, 0.878], "Defender Spawn": [0.595, 0.126] },
  corrode: { "A Main": [0.61, 0.09], "B Lobby": [0.72, 0.62], "Attacker Spawn": [0.92, 0.5], "Defender Spawn": [0.12, 0.5] },
  fracture: { "B Main": [0.14, 0.69], "A Main": [0.83, 0.7], "Attacker Spawn": [0.48, 0.82], "Defender Spawn": [0.5, 0.44] },
  haven: { "C Lobby": [0.66, 0.77], "A Sewer": [0.5, 0.38], "C Long": [0.64, 0.89], "B Back": [0.29, 0.5], "A Lobby": [0.62, 0.38], "Attacker Spawn": [0.9, 0.51], "Defender Spawn": [0.14, 0.42] },
  icebox: { "B Garage": [0.36, 0.39], "A Belt": [0.4, 0.82], "Attacker Spawn": [0.14, 0.59], "Defender Spawn": [0.95, 0.57] },
  lotus: { "A Lobby": [0.67, 0.72], "C Lobby": [0.34, 0.82], "B Main": [0.45, 0.57], "A Tree": [0.85, 0.47], "Attacker Spawn": [0.51, 0.82], "Defender Spawn": [0.58, 0.22] },
  pearl: { "B Ramp": [0.18, 0.78], "A Main": [0.899, 0.493], "B Main": [0.077, 0.528], "A Restaurant": [0.7, 0.57], "B Tower": [0.26, 0.25], "A Secret": [0.833, 0.171], "Attacker Spawn": [0.43, 0.94], "Defender Spawn": [0.51, 0.06] },
  split: { "A Lobby": [0.65, 0.17], "B Lobby": [0.69, 0.8], "A Ramps": [0.47, 0.36], "B Tower": [0.43, 0.68], "A Rafters": [0.35, 0.27], "Attacker Spawn": [0.85, 0.55], "Defender Spawn": [0.14, 0.53] },
  summit: { "A Main": [0.7, 0.603], "Attacker Spawn": [0.481, 0.878], "Defender Spawn": [0.505, 0.13] },
  sunset: { "A Lobby": [0.716, 0.622], "B Main": [0.06, 0.67], "Mid Top": [0.34, 0.36], "Attacker Spawn": [0.47, 0.97], "Defender Spawn": [0.34, 0.22] },
};
const areas = JSON.parse(readFileSync(new URL("../../public/models/areas.json", import.meta.url), "utf8"));
const areaAt = Object.fromEntries(Object.keys(SPOTS).map((map) => [map, gridArea(areas.maps[map], areas.size, (u, v) => [u, v])]));
const floorMaps = Object.fromEntries(Object.keys(SPOTS).map((map) => [
  map,
  readClose(areas.maps[map], JSON.parse(readFileSync(new URL(`../../public/models/close/${map}.json`, import.meta.url), "utf8"))),
]));
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function habitSpot(map, area, rounds, legacy) {
  const ground = floorMaps[map];
  const room = ground.names.indexOf(area);
  const home = SPOTS[map][area];
  const floor = ground.cells.filter((cell) => cell.room === room);
  const distance = ({ u, v }) => Math.hypot(u - home[0], v - home[1]);
  const nearest = floor.reduce((a, b) => distance(a) < distance(b) ? a : b);
  const pin = ground.isFloor(...home) ? home : [nearest.u, nearest.v];
  const [u, v] = pin;
  if (legacy) return { u, v };
  const { metres } = ground;
  const near = rounds - Math.floor(rounds / 4);
  const points = [pin];
  const allowed = (p) => ground.isFloor(...p) && areaAt[map](...p) === area;
  for (let i = 1; i < rounds; i++) {
    const radius = i < near ? 1.8 * Math.sqrt(i / (near - 1)) : 3.1 + 4.8 * (i - near) / (rounds - near);
    const tries = Array.from({ length: 96 }, (_, turn) => {
      const angle = (i + turn) * GOLDEN_ANGLE;
      const r = i < near ? radius * (1 - 0.95 * Math.floor(turn / 16) / 5) : 3 + ((radius - 3 + 0.55 * Math.floor(turn / 16)) % 5);
      return [u + r * Math.cos(angle) / metres, v + r * Math.sin(angle) / metres];
    });
    const point = tries.find((p) => allowed(p) && !points.some(([x, y]) => p[0] === x && p[1] === y));
    if (!point) throw new Error(`No floor for round ${i + 1} in ${map}: ${area}`);
    points.push(point);
  }
  return { u, v, near, points };
}
const ABILITY = { jett: ["cloudburst", "Cloudburst"], sova: ["recon-bolt", "Recon Bolt"], omen: ["dark-cover", "Dark Cover"], killjoy: ["alarmbot", "ALARMBOT"], "kay/o": ["zero-point", "ZERO/point"], raze: ["paint-shells", "Paint Shells"], brimstone: ["incendiary", "Incendiary"], viper: ["snake-bite", "Snake Bite"], skye: ["guiding-light", "Guiding Light"], cypher: ["trapwire", "Trapwire"], waylay: ["saturate", "Saturate"], vyse: ["arc-rose", "Arc Rose"], neon: ["relay-bolt", "Relay Bolt"], breach: ["fault-line", "Fault Line"], chamber: ["trademark", "Trademark"], fade: ["haunt", "Haunt"], harbor: ["cove", "Cove"], yoru: ["blindside", "BLINDSIDE"], astra: ["nebula", "Nebula"], deadlock: ["gravnet", "GravNet"], clove: ["ruse", "Ruse"], gekko: ["dizzy", "Dizzy"] };

// A habit is plain unless something here says otherwise. `games`: rounds it was seen in and rounds it could have been
// seen in, oldest game first. `league`: how often other players of the agent do it, and how many they are. `near`: how
// many of the other four are at that site, round by round, over and over; `spike`: where it goes then ("-" nowhere, "?"
// not known). `videos`: games with a recording (they get the series id of a public broadcast in prep/recordings.ts).
const PLAIN = { games: [[4, 9], [5, 12], [4, 8]], league: [0.1, 12], kind: "own", near: "00010", spike: "AAAAB", videos: 0 };
const HABITS = {
  "900001 ascent 0": { league: [0.04, 15], near: "0001", spike: "BBBA", videos: 3 },
  "900001 pearl 0": { league: [0.25, 11], near: "112030010", spike: "BABAB", videos: 1 },
  "900001 pearl 1": { games: [[6, 9], [9, 12]], league: [0, 4], kind: "unknown", near: "1101", videos: 2 },
  "900001 pearl 2": { window: 1, league: [0.3, 14], near: "0021300", videos: 0 },
  "900001 split 0": { league: [0.03, 22], near: "33431", spike: "ABCAB", videos: 3 },
  "900001 split 1": { window: 0, league: [0, 16], near: "2232", videos: 3 },
  "900001 split 4": { league: [0.02, 10], near: null, videos: 1 },
  "900001 lotus 0": { near: "0130240313", spike: "A?", league: [0.2, 13] },
  "900001 bind 0": { games: [[2, 6], [5, 11], [1, 4], [6, 12], [3, 9], [8, 13], [12, 22]], other: 3, videos: 2, near: "11012", spike: "-" },
  "900002 lotus 0": { near: "4", spike: "AAB", league: [0.4, 10], kind: "mixed" },
  "900002 lotus 1": { near: "0122301", league: [0.05, 18], videos: 1 },
  "900002 corrode 0": { near: "", videos: 1, games: [[1, 2], [1, 3], [7, 11]] },
  "900002 bind 0": { window: 2, area: "Attacker Spawn", near: null, spike: "AB" },
  "900003 ascent 0": { window: 3, league: [0, 1], kind: "unknown", near: "0011" },
  "900004 icebox 0": { games: [[1, 1], [1, 2], [6, 8]], videos: 1 },
  "900004 icebox 1": { league: [null, 0], kind: "unknown", near: "0001" },
  "900004 sunset 0": { league: [0.1, 1], kind: "unknown" },
  "900004 haven 0": { league: [0.15, 3], kind: "unknown", near: "20212" },
  "900005 bind 0": { league: [0.02, 6], kind: "unknown" },
  "900005 sunset 0": { league: [0.55, 21], kind: "mixed", games: [[9, 10], [11, 12], [10, 10]] },
  "900006 haven 1": { near: "0010", league: [0.06, 17] },
  "900006 haven 3": { near: "0", league: [0.08, 17] },
  "6101 ascent 0": { league: [0.07, 14], near: "0010", videos: 2 },
  "6101 haven 1": { league: [0.12, 19], near: "1101", videos: 3 },
  "6101 lotus 0": { league: [0.22, 24], near: "3343", spike: "AAC", videos: 1 },
  "6102 pearl 1": { games: [[7, 12], [6, 9], [9, 11]], league: [0.18, 9], kind: "unknown", near: "0121" },
  "6104 haven 0": { games: [[3, 6], [4, 9], [3, 7]], league: [0.05, 21], near: "00010" },
};
// Seen as well, but not on the path (`common`: most others do it too): player, side, window, ability, place.
const ALSO = {
  "900001 pearl": [[0, "defense", 4, "gatecrash", "GATECRASH", "B Tower"], [3, "defense", 4, "sonic-sensor", "Sonic Sensor", "A Restaurant"], [4, "attack", 0, "flash-drive", "FLASH/drive", "B Main"], [3, "attack", 1, "gravnet", "GravNet", "A Main"]],
  "900001 split": [[2, "attack", 0, "ruse", "Ruse", "B Lobby"], [3, "defense", 4, "spycam", "Spycam", "A Rafters"]],
  "900001 icebox": [[0, "attack", 2, "updraft", "Updraft", "A Belt"], [3, "defense", 4, "turret", "TURRET", "Defender Spawn"]],
  "900002 sunset": [[1, "attack", 0, "wingman", "Wingman", "A Lobby"]],
};
// The example lines of the first match: the habit (map and player, as above), who needs to know, what they should do.
const EXAMPLE = {
  "900001": [
    ["ascent", 0, "OXY", "Hold your angle, don't chase."],
    ["lotus", 0, "OXY", "Don't stack behind the door."],
    ["pearl", 0, "OXY", "Look away, then swing."],
    ["pearl", 1, "v1c", "Shoot the eye first.", "Ten rounds of A Main, shoot it before you move."],
    ["split", 1, "Xeppaa", "Turn around and wait."],
    ["pearl", 2, "neT", "Fall back when it lands."],
    ["split", 4, "neT", "Count to three before you go."],
    ["bind", 0, "mitch", "Play from the back first."],
  ],
};
// How the matches went; one match has no such files. `veto`: who did what, in this order ("last": the map that was left).
// `maps`: the rounds of Cloud9 and of the opponent, in the order they were played. `seen`: for a habit (map and player,
// as above) the rounds it was seen in and the rounds it could have been seen in, when that is not 5 of 11; "agent": the
// player was on another agent.
const AFTER = {
  "900001": { veto: "them ban icebox, us ban haven, them pick lotus, us pick pearl, them ban ascent, us ban bind, last split", maps: { lotus: [5, 13], pearl: [13, 10], split: [11, 13] }, seen: { "pearl 1": [1, 12], "split 4": "agent" } },
  "900002": { veto: "us ban split, them ban bind, us pick lotus, them pick sunset, us ban haven, them ban icebox, last corrode", maps: { lotus: [13, 4], sunset: [14, 12] }, seen: { "lotus 0": [2, 8] } },
  "900003": { veto: "", maps: { split: [10, 13], ascent: [13, 7], haven: [13, 11] }, seen: { "ascent 0": "agent" } },
  "900004": { veto: "us ban haven, them ban pearl, us pick icebox, them pick sunset", maps: { icebox: [13, 8], sunset: [9, 13], ascent: [13, 11] }, seen: { "icebox 1": [2, 12], "sunset 0": [0, 11] } },
  "900005": { veto: "us ban corrode, them ban pearl, us pick sunset, them pick bind, us ban ascent, them ban icebox, last lotus", maps: { sunset: [13, 10], bind: [4, 13], lotus: [14, 12] }, seen: { "sunset 0": [3, 5], "bind 0": [1, 12] } },
  "900006": { veto: "them ban bind, us ban lotus, them pick haven, us pick corrode, them ban pearl, us ban sunset, last ascent", maps: { haven: [13, 6], corrode: [7, 13], ascent: [13, 11] }, seen: { "haven 2": [2, 11], "haven 4": [0, 11] } },
  "900007": { veto: "us ban sunset, them ban corrode, us pick split, them pick pearl, us ban ascent, them ban lotus, last haven", maps: { split: [13, 8], pearl: [8, 13], haven: [13, 10] } },
  "900009": { veto: "them ban haven, us ban fracture, them pick sunset, us pick bind, them ban abyss, us ban icebox, last corrode", maps: { sunset: [13, 5], bind: [13, 9] } },
};
const WITH_VIDEO = ["2748744", "2748745", "2748746"];
const RIVALS = ["Blue Herons", "Grey Owls", "Teal Otters", "Red Foxes", "Night Cats", "Violet Crabs"];
const GROUPS = ["pick", "practice", "ban", "usual", "hold"];

const mapsOf = (m) => GROUPS.flatMap((g) => m[g]);
const iso = (ms) => new Date(ms).toISOString();
const item = (map, i) => ({ map, rank: i + 1, gap: 0, tags: [], reasons: [] });

/** The season's games of the opponent and who played them, as rows of the tables the pipeline reads. */
function tables(m, cutoff) {
  const id = String(m.them);
  const team = TEAMS[m.them];
  const games = [];
  const rosters = [];
  let n = 0;
  mapsOf(m).forEach((map, mi) => {
    const [count, inRow, gone] = m.five[map];
    for (let i = 0; i < count; i++) {
      const game = `${m.series}-${map}-${i}`;
      // Newest first; a map whose five are partly gone was last played before the line-up changed, in spring.
      const at = cutoff - (gone ? 120 + mi : 4 + mi) * DAY - i * 9 * DAY;
      const rival = RIVALS.filter((r) => r !== team.name)[(mi + i) % 5];
      games.push({ title: "val", session_valid: "True", game_id: game, series_id: `8${m.series.slice(-2)}${String(++n).padStart(3, "0")}`, game_number: "1", map: map[0].toUpperCase() + map.slice(1), started_at: iso(at), team1_id: id, team1_name: team.name, team2_id: "1", team2_name: rival });
      const agents = i < inRow ? COMPS[map].slice(0, 5) : [...COMPS[map].slice(0, 4), COMPS[map][5]];
      agents.forEach((agent, p) => {
        const left = p < gone;
        rosters.push({ title: "val", game_id: game, team_id: id, player_id: `${id}${left ? 7 + p : 1 + p}`, player_name: left ? team.before[p] : team.now[p], character_name: agent, participation_status: "active" });
      });
    }
  });
  return { games, rosters };
}

const SECOND = { 0: 8, 1: 27, 2: 45, 3: 71, 4: 0 }; // of the round, by window; the habits before the round count from its start
const over = (text, i) => text[i % text.length];

/** The habits of a match with everything the page needs from them, and where the others stood in those rounds. */
function habits(m) {
  const id = String(m.them);
  const starts = {};
  const scenes = {};
  const list = [];
  const add = (map, i, special, plain) => {
    const h = { ...PLAIN, ...plain, ...special };
    const place = SPOTS[map][h.area];
    const [rate, players] = h.league;
    const seen = h.games.reduce((n, g) => n + g[0], 0);
    const of = h.games.reduce((n, g) => n + g[1], 0);
    const evidence = h.games.map(([yes, all], g) => {
      const last = h.games.length - 1 - g; // 0: the newest game
      const day = iso(Date.parse(`${m.day}T21:00:00Z`) - (9 + 8 * last) * DAY);
      const other = g < (h.other ?? 0);
      return { date: day, game_id: `${m.series}-${map}-${i}-${g}`, series_id: last < h.videos ? WITH_VIDEO[last] : `7${m.series.slice(-2)}${i}${g}`, opponent: RIVALS.filter((r) => r !== TEAMS[m.them].name)[g % 5], game_number: 1 + (g % 3), rounds: Array.from({ length: yes }, (_, k) => 1 + Math.floor((k * 23) / yes)), eligible_rounds: all, ...(other ? { team: { id: "900", name: TEAMS[900].name } } : {}) };
    });
    const c = { player: { id: `${id}${1 + i}`, name: TEAMS[m.them].now[i] }, agent: COMPS[map][i], map, side: h.side, ability: { key: h.ability[0], slot: "Q", name: h.ability[1] }, area: h.area, window: { index: h.window, label: "" }, rounds_seen: seen, eligible_rounds: of, rate: seen / of, games: h.games.length, first_seen: evidence[0].date, last_seen: evidence.at(-1).date, league: { rate, players }, others: players ? { games: players * 2, used: Math.round(players * 2 * (rate ?? 0)), share: rate, min_rounds: 8, used_from_share: 0.25 } : null, kind: h.kind, evidence, spot: habitSpot(map, h.area, seen, m.series === "900009") };
    const key = [c.player.id, map, c.side, c.ability.key, c.area, c.window.index].join("|");
    const rounds = evidence.flatMap((e) => e.rounds.map((round) => ({ series: e.series_id, game: e.game_number, round })));
    const home = SPOTS[map][c.side === "attack" ? "Attacker Spawn" : "Defender Spawn"];
    starts[key] = h.near === "" ? [] : rounds.map((r, k) => {
      const near = h.near === null ? null : Number(over(h.near, k));
      const mates = Array.from({ length: 4 }, (_, j) => {
        const [u, v] = j < (near ?? 0) ? place : home;
        const turn = j * 1.7 + (k % 3) * 0.2;
        return [u + Math.cos(turn) * (j < (near ?? 0) ? 0.06 : 0.03), v + Math.sin(turn) * (j < (near ?? 0) ? 0.05 : 0.02)].map((x) => Math.round(x * 1000) / 1000);
      });
      const goes = over(h.spike, k);
      return { ...r, near, ...(c.side === "attack" ? { spike: goes === "-" ? null : goes } : {}), mates };
    });
    scenes[key] = rounds.map((r) => ({ ...r, t: 110 * (r.round - 1) + SECOND[c.window.index] }));
    list.push(c);
  };
  for (const map of mapsOf(m)) {
    for (const i of m.five[map][3]) add(map, i, HABITS[`${m.series} ${map} ${i}`], { side: i % 2 ? "defense" : "attack", window: i % 2 ? 4 : 0, ability: ABILITY[COMPS[map][i]], area: AREAS[map][i] });
    for (const [i, side, window, key, name, area] of ALSO[`${m.series} ${map}`] ?? []) add(map, i, null, { side, window, ability: [key, name], area, kind: "common", league: [0.6, 20] });
  }
  return { list, starts, scenes };
}

/** What became of the match (match_outcome.json) and of the habits in it (reminder_outcome.json). */
function outcome(m, candidates, cutoff) {
  const { veto, maps, seen = {} } = AFTER[m.series];
  const id = { us: US.id, them: String(m.them) };
  const actions = veto.split(", ").filter(Boolean).map((step) => {
    const [who, ...did] = step.split(" ");
    return who === "last" ? { action: "decider", team_id: null, map: did[0] } : { action: did[0], team_id: id[who], map: did[1] };
  });
  const played = Object.entries(maps).map(([map, [us, them]], i) => {
    // Either team can be the first one in the data.
    const [a, b] = i % 2 ? [[id.them, them], [id.us, us]] : [[id.us, us], [id.them, them]];
    return { game_id: `${m.series}-${i + 1}`, game_number: i + 1, map, started_at: iso(cutoff + i * 4200000), team1_id: a[0], team1_score: a[1], team2_id: b[0], team2_score: b[1], winner_team_id: us > them ? id.us : id.them };
  });
  const wins = (team) => played.filter((g) => g.winner_team_id === team).length;
  // One row per player and side with all they did, as the pipeline counts it. What most others do too did not come back.
  const games = Object.keys(maps).map((map) => {
    const rows = new Map();
    for (const c of candidates.filter((x) => x.map === map)) {
      const is = seen[`${map} ${TEAMS[m.them].now.indexOf(c.player.name)}`] ?? [5, 11];
      const key = `${c.player.id} ${c.side}`;
      const row = rows.get(key) ?? { player_id: c.player.id, agent: is === "agent" ? "neon" : c.agent, side: c.side, elig: is === "agent" ? 11 : is[1], combos: {} };
      if (is !== "agent" && c.kind !== "common") row.combos[[c.ability.key, c.ability.slot, c.area, c.window.index].join("|")] = is[0];
      rows.set(key, row);
    }
    return { map, players: [...rows.values()] };
  });
  return {
    games,
    match: { schema: 1, target_series_id: m.series, event: `Test League - ${m.stage} 2031`, stage: m.stage, scheduled_start: iso(cutoff), series_score: { [id.us]: wins(id.us), [id.them]: wins(id.them) }, veto: { format: "best-of-3", has_explicit_veto: actions.length > 0, actions }, maps: played },
  };
}

const side = (rate, maps) => ({ maps, wins: Math.round(maps * rate), losses: maps - Math.round(maps * rate), rounds_won: Math.round(maps * 21 * rate), rounds_played: maps * 21, round_rate: maps ? Math.round(maps * 21 * rate) / (maps * 21) : null, last_played: null, core_roster_maps: maps });

export function madeUpMatch(m, mi) {
  const cutoff = Date.parse(`${m.day}T21:00:00Z`);
  const team = TEAMS[m.them];
  const as_of = { schema: 1, target_series_id: m.series, cutoff_utc: iso(cutoff), cutoff_source: "scheduled_start", scope: { leagues: ["Test League"], season: 2031 }, included_series: 10, included_games: 25, fingerprint: String(mi + 1).repeat(64).slice(0, 64) };
  const maps = mapsOf(m);
  const known = m.pool !== "unknown";
  const prep = {
    schema: 1,
    as_of,
    teams: { us: { team_id: US.id, name: US.name, total_maps_before_cutoff: 40 - mi }, them: { team_id: String(m.them), name: team.name, total_maps_before_cutoff: maps.reduce((n, x) => n + m.five[x][0], 0) } },
    config: { min_maps_for_class: 2 },
    pool: { status: known ? "known" : "unknown", stage: m.stage, maps: known ? [...maps].sort() : [] },
    maps: [...maps].sort().map((map) => {
      const g = GROUPS.find((x) => m[x].includes(map));
      const i = maps.indexOf(map);
      // Cloud9 ahead where the plan says pick, behind where it says ban, and few games where it cannot tell.
      const usGames = g === "hold" ? (i % 3 === 0 ? 0 : 1) : 3 + ((i * 5 + mi) % 9);
      const lead = { pick: 0.11, practice: 0.01, ban: -0.09, usual: -0.03, hold: 0 }[g];
      return { map, class: g === "usual" ? "practice" : g, tags: g === "usual" ? ["us_often_bans"] : [], fragile: false, gap: g === "hold" ? null : lead * 2, us: side(0.5 + lead, usGames), them: side(0.5 - lead, m.five[map][0]), veto_this_stage: { stage: m.stage, us: { vetoes_seen: 6, banned: g === "usual" ? 4 : 0, picked: 0, ban_habit: g === "usual" ? "often" : "rarely" }, them: { vetoes_seen: 6, banned: 0, picked: 0, ban_habit: "rarely" } }, reasons: [] };
    }),
    orders: { reason: null, pick_order: m.pick.map(item), pick_order_reason: null, fallback_pick: m.fallback ? item(m.fallback, 0) : null, fallback_pick_reason: null, ban_order: m.ban.map(item), practice_order: m.practice.map(item), likely_banned: [], our_usual_bans: m.usual.map(item) },
  };
  const { list, starts, scenes } = habits(m);
  const candidates = { schema_version: 2, kind: "reminder_candidates", team_id: String(m.them), as_of, filter: { minGames: 3, minRate: 0.4, minEligible: 8 }, context: { stage: m.stage, pool_maps: maps }, candidates: list, near_misses: [] };
  const { games: season, rosters } = tables(m, cutoff);
  const { path } = buildMatchPath({
    prep,
    candidates,
    starts: { kind: "match_starts", target_series_id: m.series, habits: starts },
    games: season,
    rosters,
  });
  const entry = { series: m.series, us: { ...US, maps: 40 - mi }, them: { id: String(m.them), name: team.name, maps: prep.teams.them.total_maps_before_cutoff, last: { series: "1", date: path.lineup.date, stage: m.last ?? m.stage } }, cutoff_utc: as_of.cutoff_utc, league: "Test League", season: 2031, stage: m.stage, maps: prep.maps.map((x) => x.map), habits: list.length };
  const files = { "match_prep.json": prep, "match_path.json": path, "reminder_candidates.json": candidates, "match_scenes.json": { schema_version: 1, kind: "match_scenes", target_series_id: m.series, series: {}, habits: scenes } };
  const own = (map, i) => path.maps[map].habits.find((id) => id.startsWith(`${m.them}${1 + i}|`));
  const lines = EXAMPLE[m.series]?.map(([map, i, player, text, drill = null]) => ({ habit: own(map, i), player, text, drill }));
  if (lines) files["example_lines.json"] = { schema_version: 1, kind: "example_lines", series: m.series, lines };
  if (AFTER[m.series]) {
    const { match, games } = outcome(m, list, cutoff);
    files["match_outcome.json"] = match;
    files["reminder_outcome.json"] = buildOutcome(candidates, games);
  }
  for (const f of m.without ?? []) delete files[f];
  return { entry, files };
}

export const madeUp = () => MATCHES.map(madeUpMatch);

/** The files of the teams in made-up-teams.mjs that have one, put together like pipeline/path/team_path.mjs does. */
export function madeUpTeams() {
  const { teams } = madeUpIndex([]);
  return SHOWN.filter((t) => t.five).map(({ id, to, maps: played, five }) => {
    const m = { series: id, them: id, day: to, pick: [], practice: [], ban: [], usual: [], hold: Object.keys(played), five: Object.fromEntries(Object.entries(played).map(([map, [games]]) => [map, [games, ...five[map]]])) };
    const { list, starts, scenes } = habits(m);
    const { games, rosters } = tables(m, Date.parse(`${to}T21:00:00Z`));
    const { games: own } = teamGames({ games, rosters, teamId: id, season: null });
    const lineup = latestLineup(own);
    const maps = {};
    const crowd = {};
    for (const map of teams.find((t) => t.team_id === id).current_maps) {
      const onMap = mapFive(own, map, lineup);
      const chosen = pathHabits(list, map, onMap.recent[0]?.five ?? []);
      maps[map] = { ...onMap, habits: chosen.map(habitKey) };
      for (const h of chosen) crowd[habitKey(h)] = crowdOf(h.side, starts[habitKey(h)]);
    }
    return { id, file: { schema_version: TEAM_PATH_SCHEMA_VERSION, kind: TEAM_PATH_KIND, team_id: id, from: own.at(-1).date, to: own[0].date, lineup, maps, crowd, habits: list, scenes: { series: {}, habits: scenes } } };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] && resolve(process.argv[2]);
  const repo = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
  const rel = out && relative(repo, out);
  if (!out || rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    console.error("Usage: node web/tests/browser/made-up.mjs <folder outside this repository>");
    process.exit(1);
  }
  const all = madeUp();
  for (const { entry, files } of all) {
    mkdirSync(join(out, entry.series), { recursive: true });
    for (const [name, body] of Object.entries(files)) writeFileSync(join(out, entry.series, name), JSON.stringify(body));
  }
  writeFileSync(join(out, "matches.json"), JSON.stringify(all.map((x) => x.entry)));
  const teams = madeUpTeams();
  mkdirSync(join(out, "paths"), { recursive: true });
  for (const { id, file } of teams) writeFileSync(join(out, "paths", `${id}.json`), JSON.stringify(file));
  console.log(`${all.length} made-up matches and ${teams.length} teams -> ${out}`);
}
