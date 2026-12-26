// Nine made-up matches for looking at the new page (path.html) and for its browser check: every kind of map plan, and
// line-ups that are stable, new, or partly gone. Teams, players, dates and results are invented and set in 2031; the
// team ids are real ones only so that the page finds the game's own team cards (900 has none on purpose).
//
//   node web/tests/browser/made-up.mjs <folder outside this repository>
//   PREP_DATA_DIR=<that folder> npm run dev        (in web/), then open /path.html
//
// Writes matches.json and, per match, match_prep.json, reminder_candidates.json, match_scenes.json and match_path.json
// (built by the pipeline's own code); the first match also has example_lines.json. Two matches have a file less on
// purpose. It never writes inside the repository: the data guard blocks these file names there, made up or not.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMatchPath } from "../../../pipeline/path/match_path.mjs";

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
  { series: "900007", them: 281, day: "2031-07-27", stage: "Stage 2", without: ["match_scenes.json"], pick: ["split"], practice: [], ban: ["sunset", "corrode"], usual: [], hold: ["pearl", "haven", "ascent", "lotus"], fallback: "haven",
    five: { split: [5, 3, 0, [0]], sunset: [4, 4, 0, []], corrode: [2, 1, 0, []], pearl: [2, 2, 0, []], haven: [1, 1, 0, []], ascent: [3, 1, 0, []], lotus: [1, 1, 0, []] } },
  { series: "900008", them: 99, day: "2031-07-18", stage: "Stage 2", without: ["reminder_candidates.json"], last: "Stage 1", pick: [], practice: [], ban: [], usual: [], hold: ["abyss", "ascent", "bind", "fracture", "haven", "lotus", "pearl", "sunset"], pool: "unknown", fallback: null,
    five: { abyss: [2, 1, 0, []], ascent: [6, 3, 0, [0]], bind: [4, 4, 0, []], fracture: [3, 2, 2, []], haven: [7, 2, 0, [0, 1]], lotus: [5, 1, 0, []], pearl: [3, 3, 0, []], sunset: [0, 0, 0, []] } },
  { series: "900009", them: 900, day: "2031-04-06", stage: "Stage 1", pick: ["haven"], practice: [], ban: ["fracture"], usual: [], hold: ["abyss", "bind", "corrode", "icebox", "sunset"], fallback: null,
    five: { haven: [3, 3, 0, [0]], fracture: [2, 2, 0, [0]], abyss: [1, 1, 0, []], bind: [2, 1, 0, []], corrode: [0, 0, 0, []], icebox: [1, 1, 0, []], sunset: [1, 1, 0, []] } },
];

// Five agents per map; the sixth takes the place of the last one in games before the line-up was settled.
const COMPS = {
  abyss: ["jett", "sova", "omen", "cypher", "kay/o", "astra"], ascent: ["jett", "sova", "omen", "killjoy", "kay/o", "phoenix"], bind: ["raze", "brimstone", "viper", "skye", "cypher", "gekko"],
  corrode: ["waylay", "sova", "viper", "vyse", "omen", "breach"], fracture: ["neon", "breach", "brimstone", "chamber", "fade", "raze"], haven: ["neon", "sova", "omen", "killjoy", "breach", "iso"],
  icebox: ["jett", "sova", "viper", "killjoy", "harbor", "sage"], lotus: ["raze", "fade", "omen", "vyse", "viper", "clove"], pearl: ["yoru", "fade", "astra", "deadlock", "kay/o", "tejo"],
  split: ["raze", "skye", "clove", "cypher", "breach", "viper"], sunset: ["neon", "gekko", "omen", "cypher", "breach", "reyna"],
};
// Where the habits happen (by player) and where the others can be: public map callouts of valorant-api.com, as shares of
// the minimap's width and height.
const AREAS = { abyss: ["A Main", "B Main"], ascent: ["B Main", "A Lobby", "A Main"], bind: ["A Lobby", "B Long", "A Short"], corrode: ["A Main", "B Lobby"], fracture: ["B Main", "A Main"], haven: ["C Lobby", "A Sewer", "C Long", "B Back", "A Lobby"], icebox: ["B Garage", "A Belt"], lotus: ["A Lobby", "C Lobby", "B Main"], pearl: ["B Ramp", "A Main", "B Main"], split: ["A Lobby", "B Lobby", "A Ramps", "B Tower", "Defender Spawn"], sunset: ["A Lobby", "B Main"] };
const SPOTS = {
  abyss: { "A Main": [0.63, 0.19], "B Main": [0.62, 0.86], "Attacker Spawn": [0.9, 0.42], "Defender Spawn": [0.07, 0.42] },
  ascent: { "B Main": [0.41, 0.71], "A Lobby": [0.6, 0.26], "A Main": [0.48, 0.2], "A Garden": [0.29, 0.31], "B Boat House": [0.27, 0.89], "Attacker Spawn": [0.82, 0.57], "Defender Spawn": [0.13, 0.43] },
  bind: { "A Lobby": [0.76, 0.61], "B Long": [0.19, 0.52], "A Short": [0.62, 0.5], "B Window": [0.32, 0.45], "Attacker Spawn": [0.58, 0.94], "Defender Spawn": [0.52, 0.1] },
  corrode: { "A Main": [0.61, 0.09], "B Lobby": [0.72, 0.62], "Attacker Spawn": [0.92, 0.5], "Defender Spawn": [0.12, 0.5] },
  fracture: { "B Main": [0.14, 0.69], "A Main": [0.83, 0.7], "Attacker Spawn": [0.48, 0.82], "Defender Spawn": [0.5, 0.44] },
  haven: { "C Lobby": [0.66, 0.77], "A Sewer": [0.5, 0.38], "C Long": [0.64, 0.89], "B Back": [0.29, 0.5], "A Lobby": [0.62, 0.38], "Attacker Spawn": [0.9, 0.51], "Defender Spawn": [0.14, 0.42] },
  icebox: { "B Garage": [0.36, 0.39], "A Belt": [0.4, 0.82], "Attacker Spawn": [0.14, 0.59], "Defender Spawn": [0.95, 0.57] },
  lotus: { "A Lobby": [0.67, 0.72], "C Lobby": [0.34, 0.82], "B Main": [0.45, 0.57], "A Tree": [0.85, 0.47], "Attacker Spawn": [0.51, 0.82], "Defender Spawn": [0.58, 0.22] },
  pearl: { "B Ramp": [0.18, 0.78], "A Main": [0.78, 0.42], "B Main": [0.14, 0.6], "A Restaurant": [0.7, 0.57], "B Tower": [0.26, 0.25], "A Secret": [0.78, 0.1], "Attacker Spawn": [0.43, 0.94], "Defender Spawn": [0.51, 0.06] },
  split: { "A Lobby": [0.65, 0.17], "B Lobby": [0.69, 0.8], "A Ramps": [0.47, 0.36], "B Tower": [0.43, 0.68], "A Rafters": [0.35, 0.27], "Attacker Spawn": [0.85, 0.55], "Defender Spawn": [0.14, 0.53] },
  sunset: { "A Lobby": [0.66, 0.66], "B Main": [0.06, 0.67], "Mid Top": [0.34, 0.36], "Attacker Spawn": [0.47, 0.97], "Defender Spawn": [0.34, 0.22] },
};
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
    const c = { player: { id: `${id}${1 + i}`, name: TEAMS[m.them].now[i] }, agent: COMPS[map][i], map, side: h.side, ability: { key: h.ability[0], slot: "Q", name: h.ability[1] }, area: h.area, window: { index: h.window, label: "" }, rounds_seen: seen, eligible_rounds: of, rate: seen / of, games: h.games.length, first_seen: evidence[0].date, last_seen: evidence.at(-1).date, league: { rate, players }, others: players ? { games: players * 2, used: Math.round(players * 2 * (rate ?? 0)), share: rate, min_rounds: 8, used_from_share: 0.25 } : null, kind: h.kind, evidence, spot: { u: place[0], v: place[1], spread: 0.02, casts: seen } };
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
  const { games, rosters } = tables(m, cutoff);
  const { path } = buildMatchPath({
    prep,
    candidates,
    starts: { kind: "match_starts", target_series_id: m.series, habits: starts },
    games,
    rosters,
  });
  const entry = { series: m.series, us: { ...US, maps: 40 - mi }, them: { id: String(m.them), name: team.name, maps: prep.teams.them.total_maps_before_cutoff, last: { series: "1", date: path.lineup.date, stage: m.last ?? m.stage } }, cutoff_utc: as_of.cutoff_utc, league: "Test League", season: 2031, stage: m.stage, maps: prep.maps.map((x) => x.map), habits: list.length };
  const files = { "match_prep.json": prep, "match_path.json": path, "reminder_candidates.json": candidates, "match_scenes.json": { schema_version: 1, kind: "match_scenes", target_series_id: m.series, series: {}, habits: scenes } };
  const own = (map, i) => path.maps[map].habits.find((id) => id.startsWith(`${m.them}${1 + i}|`));
  const lines = EXAMPLE[m.series]?.map(([map, i, player, text, drill = null]) => ({ habit: own(map, i), player, text, drill }));
  if (lines) files["example_lines.json"] = { schema_version: 1, kind: "example_lines", series: m.series, lines };
  for (const f of m.without ?? []) delete files[f];
  return { entry, files };
}

export const madeUp = () => MATCHES.map(madeUpMatch);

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
  console.log(`${all.length} made-up matches -> ${out}`);
}
