// Entirely fictional. The match shell comes from the same generator as the other browser checks.
import { madeUp } from "./made-up.mjs";

export const calls = {
  "Bind": {
    "attack": "Take hookah first, then split B",
    "defense": "Two at short, Cypher holds U-Hall"
  },
  "Lotus": {
    "attack": "Break the A door, keep C smoked",
    "defense": "Play retake on C, hold A main"
  },
  "Haven": {
    "attack": "Default, then late C split",
    "defense": "Stack garage after a lost pistol"
  },
  "Ascent": {
    "attack": "Mid control before any site call",
    "defense": "Hold mid with two, no early peeks"
  },
  "Corrode": {
    "attack": "Slow start, punish the rotate",
    "defense": ""
  }
};

// Each side has games, wins, bans, picks, attack won/played, defense won/played.
const maps = {
  ascent: [[4, 3, 1, 2, 21, 43, 26, 44], [3, 1, 3, 0, 14, 34, 17, 34], ["jett", "sova", "kay/o", "omen", "killjoy"], { jett: [4, 3], sova: [4, 3], "kay/o": [3, 2], omen: [4, 3], killjoy: [2, 2], raze: [1, 1], fade: [1, 1], sage: [1, 0] }],
  bind: [[3, 1, 4, 0, 12, 32, 16, 32], [4, 3, 0, 3, 27, 45, 23, 44], ["raze", "skye", "brimstone", "viper", "cypher"], { brimstone: [3, 1], cypher: [3, 1], raze: [3, 1], skye: [3, 1], viper: [3, 1] }],
  corrode: [[2, 1, 3, 0, 11, 24, 12, 23], [2, 1, 3, 0, 8, 20, 11, 21], ["neon", "sova", "omen", "viper", "vyse"], { neon: [2, 1], omen: [2, 1], sova: [2, 1], viper: [2, 1], vyse: [2, 1] }],
  haven: [[5, 3, 0, 2, 31, 56, 26, 56], [7, 4, 0, 4, 37, 78, 42, 78], ["jett", "breach", "sova", "omen", "killjoy"], { breach: [5, 3], jett: [5, 3], killjoy: [5, 3], omen: [5, 3], sova: [5, 3] }],
  icebox: [[0, 0, 5, 0], [4, 2, 1, 1, 20, 45, 24, 45], null],
  lotus: [[6, 4, 0, 4, 35, 64, 32, 63], [5, 2, 3, 0, 22, 55, 27, 54], ["raze", "fade", "omen", "viper", "killjoy"], { fade: [5, 3], jett: [2, 1], killjoy: [3, 2], neon: [1, 0], omen: [6, 4], raze: [6, 4], sage: [1, 1], sova: [1, 1], viper: [4, 3], yoru: [1, 1] }],
  sunset: [[1, 0, 3, 0, 4, 12, 3, 8], [0, 0, 6, 0], ["raze", "breach", "gekko", "omen", "cypher"], { breach: [1, 0], cypher: [1, 0], gekko: [1, 0], omen: [1, 0], raze: [1, 0] }],
};

export function coachScene() {
  const { entry, files } = madeUp()[0];
  const prep = files["match_prep.json"];
  entry.them.name = prep.teams.them.name = "Emberline";
  entry.habits = 0;
  entry.maps = prep.pool.maps = Object.keys(maps);
  const summary = { schema_version: 1, kind: "match_record_summary", us: { maps: {} }, them: { maps: {} } };
  prep.maps = entry.maps.map((map, i) => {
    const row = { ...prep.maps[i], map };
    const [them, us, composition, agents] = maps[map];
    for (const [team, stats] of Object.entries({ them, us })) {
      const [games, wins, banned, picked, aw, ap, dw, dp] = stats;
      Object.assign(row.veto_this_stage[team], { banned, picked, vetoes_seen: 8 });
      const cell = { games, rate: games ? Math.round(wins * 100 / games) : null };
      if (games) cell.rounds = { attack: { won: aw, played: ap }, defense: { won: dw, played: dp } };
      if (team === "them" && composition) cell.composition = composition;
      if (team === "them" && games && agents) cell.agents = Object.fromEntries(Object.entries(agents).map(([a, [played, won]]) => [a, { played, won }]));
      summary[team].maps[map] = cell;
    }
    return row;
  });
  return { entry, prep, summary };
}
