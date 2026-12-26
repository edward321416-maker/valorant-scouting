// Nine made-up matches for looking at the new page (path.html) and for its browser check: every kind of map plan, and
// line-ups that are stable, new, or partly gone. Teams, players, dates and results are invented and set in 2031; the
// team ids are real ones only so that the page finds the game's own team cards (900 has none on purpose).
//
//   node web/tests/browser/made-up.mjs <folder outside this repository>
//   PREP_DATA_DIR=<that folder> npm run dev        (in web/), then open /path.html
//
// Writes matches.json and, per match, match_prep.json and match_path.json (built by the pipeline's own code). It never
// writes inside the repository: the data guard blocks these file names there, made up or not.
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
// `five`: [games on the map, how many of them in a row with the same five agents, players who are gone, habits].
const MATCHES = [
  { series: "900001", them: 97, day: "2031-08-29", stage: "Stage 2", pick: ["ascent"], practice: ["pearl", "split"], ban: ["lotus", "haven"], usual: ["icebox"], hold: ["bind"], fallback: "pearl",
    five: { ascent: [5, 5, 0, 1], pearl: [8, 3, 0, 3], split: [6, 3, 0, 2], lotus: [2, 1, 0, 1], haven: [4, 2, 1, 0], icebox: [2, 2, 0, 0], bind: [3, 1, 0, 1] } },
  { series: "900002", them: 337, day: "2031-08-24", stage: "Stage 2", pick: ["lotus", "corrode"], practice: ["sunset"], ban: ["bind"], usual: ["split"], hold: ["haven", "icebox"], fallback: null,
    five: { lotus: [7, 4, 0, 2], corrode: [4, 4, 0, 1], sunset: [5, 1, 0, 0], bind: [6, 2, 0, 1], split: [3, 3, 0, 0], haven: [1, 1, 0, 0], icebox: [0, 0, 0, 0] } },
  { series: "900003", them: 1079, day: "2031-08-22", stage: "Stage 2", pick: [], practice: ["split", "ascent"], ban: ["pearl", "bind"], usual: ["haven"], hold: ["icebox", "corrode"], fallback: "ascent",
    five: { split: [5, 2, 0, 0], ascent: [9, 6, 0, 1], pearl: [3, 3, 0, 0], bind: [4, 1, 0, 0], haven: [2, 2, 0, 0], icebox: [2, 1, 1, 0], corrode: [1, 1, 0, 0] } },
  { series: "900004", them: 1611, day: "2031-08-21", stage: "Stage 2", pick: ["icebox", "sunset"], practice: [], ban: ["haven"], usual: ["pearl", "lotus"], hold: ["ascent", "split"], fallback: null,
    five: { icebox: [6, 6, 0, 2], sunset: [4, 2, 0, 1], haven: [5, 3, 0, 1], pearl: [3, 1, 0, 0], lotus: [2, 2, 0, 0], ascent: [1, 1, 0, 0], split: [0, 0, 0, 0] } },
  { series: "900005", them: 96, day: "2031-08-17", stage: "Stage 2", pick: [], practice: ["bind", "sunset", "icebox"], ban: ["corrode", "pearl"], usual: [], hold: ["lotus", "ascent"], fallback: "bind",
    five: { bind: [11, 4, 0, 1], sunset: [6, 2, 0, 1], icebox: [2, 2, 3, 0], corrode: [3, 1, 2, 0], pearl: [5, 5, 0, 0], lotus: [1, 1, 1, 0], ascent: [4, 1, 0, 0] } },
  { series: "900006", them: 53367, day: "2031-08-08", stage: "Stage 2", pick: ["corrode", "haven"], practice: [], ban: [], usual: ["ascent", "bind"], hold: ["lotus", "pearl", "sunset"], fallback: null,
    five: { corrode: [4, 4, 0, 1], haven: [6, 2, 0, 1], ascent: [3, 2, 0, 1], bind: [2, 1, 0, 0], lotus: [2, 2, 0, 0], pearl: [1, 1, 0, 0], sunset: [1, 1, 0, 0] } },
  { series: "900007", them: 281, day: "2031-07-27", stage: "Stage 2", pick: ["split"], practice: [], ban: ["sunset", "corrode"], usual: [], hold: ["pearl", "haven", "ascent", "lotus"], fallback: "haven",
    five: { split: [5, 3, 0, 1], sunset: [4, 4, 0, 0], corrode: [2, 1, 0, 0], pearl: [2, 2, 0, 0], haven: [1, 1, 0, 0], ascent: [3, 1, 0, 0], lotus: [1, 1, 0, 0] } },
  { series: "900008", them: 99, day: "2031-07-18", stage: "Stage 2", last: "Stage 1", pick: [], practice: [], ban: [], usual: [], hold: ["abyss", "ascent", "bind", "fracture", "haven", "lotus", "pearl", "sunset"], pool: "unknown", fallback: null,
    five: { abyss: [2, 1, 0, 0], ascent: [6, 3, 0, 1], bind: [4, 4, 0, 0], fracture: [3, 2, 2, 0], haven: [7, 2, 0, 2], lotus: [5, 1, 0, 0], pearl: [3, 3, 0, 0], sunset: [0, 0, 0, 0] } },
  { series: "900009", them: 900, day: "2031-04-06", stage: "Stage 1", pick: ["haven"], practice: [], ban: ["fracture"], usual: [], hold: ["abyss", "bind", "corrode", "icebox", "sunset"], fallback: null,
    five: { haven: [3, 3, 0, 1], fracture: [2, 2, 0, 1], abyss: [1, 1, 0, 0], bind: [2, 1, 0, 0], corrode: [0, 0, 0, 0], icebox: [1, 1, 0, 0], sunset: [1, 1, 0, 0] } },
];

// Five agents per map; the sixth takes the place of the last one in games before the line-up was settled.
const COMPS = {
  abyss: ["jett", "sova", "omen", "cypher", "kay/o", "astra"], ascent: ["jett", "sova", "omen", "killjoy", "kay/o", "phoenix"], bind: ["raze", "brimstone", "viper", "skye", "cypher", "gekko"],
  corrode: ["waylay", "sova", "viper", "vyse", "omen", "breach"], fracture: ["neon", "breach", "brimstone", "chamber", "fade", "raze"], haven: ["neon", "sova", "omen", "killjoy", "breach", "iso"],
  icebox: ["jett", "sova", "viper", "killjoy", "harbor", "sage"], lotus: ["raze", "fade", "omen", "vyse", "viper", "clove"], pearl: ["yoru", "fade", "astra", "deadlock", "kay/o", "tejo"],
  split: ["raze", "skye", "clove", "cypher", "breach", "viper"], sunset: ["neon", "gekko", "omen", "cypher", "breach", "reyna"],
};
const AREAS = { abyss: ["A Main", "B Main"], ascent: ["B Main", "A Lobby", "A Main"], bind: ["A Lobby", "B Long", "A Short"], corrode: ["A Main", "B Lobby"], fracture: ["B Main", "A Main"], haven: ["C Lobby", "A Sewer", "C Long"], icebox: ["B Garage", "A Belt"], lotus: ["A Lobby", "C Lobby", "B Main"], pearl: ["B Ramp", "A Main", "B Main"], split: ["A Lobby", "B Lobby", "A Ramps"], sunset: ["A Lobby", "B Main"] };
const ABILITY = { jett: ["cloudburst", "Cloudburst"], sova: ["recon-bolt", "Recon Bolt"], omen: ["dark-cover", "Dark Cover"], killjoy: ["alarmbot", "Alarmbot"], "kay/o": ["zero-point", "ZERO/point"], raze: ["paint-shells", "Paint Shells"], brimstone: ["incendiary", "Incendiary"], viper: ["snake-bite", "Snake Bite"], skye: ["guiding-light", "Guiding Light"], cypher: ["trapwire", "Trapwire"], waylay: ["saturate", "Saturate"], vyse: ["arc-rose", "Arc Rose"], neon: ["relay-bolt", "Relay Bolt"], breach: ["flashpoint", "Flashpoint"], chamber: ["trademark", "Trademark"], fade: ["haunt", "Haunt"], harbor: ["cove", "Cove"], yoru: ["blindside", "Blindside"], astra: ["nebula", "Nebula"], deadlock: ["gravnet", "GravNet"], clove: ["ruse", "Ruse"], gekko: ["dizzy", "Dizzy"] };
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

/** One habit per player to watch, only with what the path needs from it. */
function habits(m) {
  const id = String(m.them);
  return mapsOf(m).flatMap((map) =>
    Array.from({ length: m.five[map][3] }, (_, i) => {
      const agent = COMPS[map][i];
      const [key, name] = ABILITY[agent];
      return { player: { id: `${id}${1 + i}`, name: TEAMS[m.them].now[i] }, agent, map, side: i % 2 ? "defense" : "attack", ability: { key, slot: "Q", name }, area: AREAS[map][i], window: { index: i % 2 ? 4 : 0, label: "" }, rounds_seen: 12 - i, eligible_rounds: 20, rate: (12 - i) / 20, games: 5, league: { rate: 0.1, players: 12 }, kind: "own", evidence: [] };
    }),
  );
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
  const list = habits(m);
  const { games, rosters } = tables(m, cutoff);
  const { path } = buildMatchPath({
    prep,
    candidates: { kind: "reminder_candidates", team_id: String(m.them), as_of, candidates: list },
    starts: { kind: "match_starts", target_series_id: m.series, habits: Object.fromEntries(list.map((h) => [[h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|"), []])) },
    games,
    rosters,
  });
  const entry = { series: m.series, us: { ...US, maps: 40 - mi }, them: { id: String(m.them), name: team.name, maps: prep.teams.them.total_maps_before_cutoff, last: { series: "1", date: path.lineup.date, stage: m.last ?? m.stage } }, cutoff_utc: as_of.cutoff_utc, league: "Test League", season: 2031, stage: m.stage, maps: prep.maps.map((x) => x.map), habits: list.length };
  return { entry, files: { "match_prep.json": prep, "match_path.json": path } };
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
