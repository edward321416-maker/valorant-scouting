// The table of all teams with made-up teams: data/index.json as pipeline/build_team_index.mjs writes it, with 160 teams in
// the eight leagues of the data, set in 2030 and 2031. Names and numbers are invented; only the ids and names of Cloud9 and
// Cloud9 GC and the names of the leagues are real. The numbers are thrown with fixed dice, so they are always the same.
//
// Nothing is imported here: the browser check loads this file in the page and answers data/index.json with it. The files
// behind some of these teams (paths/<team id>.json) come from made-up.mjs.

/** Numbers between `from` and `to`, the same ones every time. */
function dice(start) {
  let x = start;
  return (from, to) => {
    x = (x * 48271) % 2147483647;
    return from + ((x - 1) / 2147483646) * (to - from);
  };
}

const COLORS = ["Amber", "Copper", "Crimson", "Dusty", "Ivory", "Jade", "Marble", "Misty", "Olive", "Pale", "Rusty", "Silver", "Slate", "Sunny", "Velvet", "Winter"];
const ANIMALS = ["Badgers", "Lynxes", "Ravens", "Geckos", "Moles", "Hares", "Wasps", "Bison", "Newts", "Terns", "Voles", "Jackals"];
/** 192 different names. */
const nameOf = (i) => `${COLORS[i % 16]} ${ANIMALS[(i + Math.floor(i / 16)) % 12]}`;

// `teams`: how many, `few`: how many of them with fewer than ten games. In the league with `even` nobody is strong or weak.
const LEAGUES = [
  { category: "VCT Americas", event: "VCT Americas - Stage 2 2031", last: "2031-08-31", maps: "ascent bind corrode haven icebox lotus sunset", teams: 12, few: 0 },
  { category: "Masters Toronto", event: "VALORANT Masters - Masters Toronto", last: "2031-06-22", maps: "ascent haven icebox lotus pearl split sunset", teams: 9, few: 5 },
  { category: "Game Changers NA", event: "Game Changers NA - Split 2 2031", last: "2031-09-03", maps: "abyss ascent haven lotus pearl split summit sunset", teams: 42, few: 11 },
  { category: "Game Changers Brazil", event: "Game Changers BR - Split 2 2031", last: "2031-07-09", maps: "ascent breeze fracture haven lotus pearl split", teams: 30, few: 16 },
  { category: "Game Changers LATAM", event: "Game Changers LATAM - Split 2 2031", last: "2031-07-14", maps: "ascent bind breeze fracture haven lotus pearl split", teams: 22, few: 0, even: true },
  { category: "Game Changers EMEA", event: "Game Changers EMEA - Split 2 2031", last: "2031-05-24", maps: "ascent bind breeze fracture haven lotus pearl split", teams: 12, few: 2 },
  { category: "Game Changers Asia-Pacific", event: "Game Changers KR - Split 2 2031", last: "2031-07-20", maps: "ascent breeze haven lotus pearl split", teams: 32, few: 14 },
  { category: "Game Changers Championship", event: "Game Changers Championship - 2030", last: "2030-11-30", maps: "abyss bind corrode haven pearl split sunset", teams: 1, few: 1 },
].map((l) => ({ ...l, maps: l.maps.split(" ") }));

// Teams that show something of their own. `maps`: games and share of the rounds won; `now`: maps in play, when they are not
// those of the league. `five`: the team has a file; per map how many of the games in a row had the same five agents, the
// players who are gone, and who has a habit (see made-up.mjs).
export const SHOWN = [
  // Strong on every map: one group in two rows. Habits with and without video.
  { id: "6101", name: "Copper Jays", league: "Game Changers Brazil", from: "2030-02-14", to: "2031-07-09", maps: { ascent: [9, 0.6], breeze: [4, 0.58], fracture: [6, 0.55], haven: [11, 0.64], lotus: [12, 0.71], pearl: [5, 0.57], split: [7, 0.62] },
    five: { ascent: [4, 0, [0, 1]], breeze: [4, 0, []], fracture: [2, 0, [0]], haven: [6, 0, [0, 1, 2]], lotus: [3, 0, [0]], pearl: [1, 0, []], split: [5, 0, [0]] } },
  // Ten maps in play, every kind of group, a long name, and players who are gone.
  { id: "6102", name: "Thunder Valley Salamanders", league: "Game Changers NA", from: "2030-03-02", to: "2031-09-03", maps: { abyss: [5, 0.61], ascent: [8, 0.56], bind: [3, 0.45], breeze: [1, 0.71], corrode: [4, 0.52], haven: [7, 0.55], lotus: [6, 0.39], pearl: [10, 0.5], split: [2, 0.62], sunset: [9, 0.54] },
    five: { abyss: [3, 0, [0]], ascent: [2, 1, [1, 2]], bind: [1, 3, []], breeze: [1, 0, []], corrode: [4, 5, []], haven: [7, 0, []], lotus: [2, 0, [0, 1]], pearl: [5, 0, [0, 1, 2]], split: [2, 0, []], sunset: [1, 0, []] } },
  // Nobody has a habit.
  { id: "6103", name: "Ivory Magpies", league: "Game Changers EMEA", from: "2031-01-20", to: "2031-05-24", maps: { ascent: [5, 0.59], bind: [4, 0.48], breeze: [3, 0.51], haven: [6, 0.41], pearl: [3, 0.44], split: [2, 0.5] },
    five: { ascent: [5, 0, []], bind: [2, 0, []], breeze: [1, 0, []], haven: [4, 0, []], pearl: [3, 0, []], split: [1, 0, []] } },
  // Few games in all, one map that can be judged, and a habit all the same.
  { id: "6104", name: "Pale Kestrels", league: "Masters Toronto", from: "2031-06-07", to: "2031-06-15", maps: { haven: [3, 0.53], lotus: [2, 0.33], split: [1, 0.62] },
    five: { haven: [3, 0, [0]], lotus: [2, 0, []], split: [1, 0, []] } },
  // Four maps in one row; the only habit has no video.
  { id: "6105", name: "Winter Sparrows", league: "Game Changers LATAM", from: "2031-02-03", to: "2031-07-14", maps: { ascent: [6, 0.54], haven: [4, 0.46], lotus: [7, 0.52], pearl: [3, 0.49] }, now: "ascent bind haven lotus pearl split",
    five: { ascent: [2, 0, []], haven: [4, 0, [0]], lotus: [3, 0, []], pearl: [1, 0, []] } },
  // One map, one game.
  { id: "6106", name: "Dusty Swifts", league: "Game Changers Brazil", from: "2030-05-11", to: "2030-05-11", maps: { split: [1, 0.35] }, now: "ascent split",
    five: { split: [1, 0, []] } },
  // Names: the same one in two years, a trailing "esports", accents, no letters at all, and a very long one.
  { id: "6111", name: "Rusty Larks", league: "Game Changers NA", from: "2030-02-01", to: "2030-10-12", maps: { ascent: [6, 0.47], haven: [5, 0.6], lotus: [4, 0.52], pearl: [3, 0.36], split: [2, 0.5] } },
  { id: "6112", name: "Rusty Larks", league: "Game Changers NA", from: "2031-02-01", to: "2031-08-20", maps: { abyss: [4, 0.57], ascent: [3, 0.44], lotus: [5, 0.63], split: [6, 0.41], summit: [3, 0.49] } },
  { id: "6113", name: "ÉTOILE Esports", league: "Game Changers EMEA", from: "2031-01-20", to: "2031-05-10", maps: { ascent: [3, 0.62], bind: [5, 0.44], fracture: [4, 0.49], lotus: [6, 0.55] } },
  { id: "6114", name: ":D", league: "Game Changers Asia-Pacific", from: "2031-03-02", to: "2031-07-02", maps: { ascent: [4, 0.52], breeze: [3, 0.38], lotus: [5, 0.56] } },
  { id: "6115", name: "Winterbottom Wolverines GC", league: "Game Changers Asia-Pacific", from: "2030-03-02", to: "2031-07-20", maps: { ascent: [8, 0.57], breeze: [6, 0.45], haven: [7, 0.5], lotus: [9, 0.61], pearl: [4, 0.43], split: [5, 0.54] } },
];

/** One team as data/index.json has it. */
function row({ id, name, from, to, maps, now }, league) {
  const rows = Object.entries(maps).map(([map, [games, rate]]) => {
    const played = games * 20 + (games % 3);
    return { map, n_games: games, n_wins: Math.round(games * Math.min(1, Math.max(0, 0.5 + (rate - 0.5) * 4))), rounds: { played, won: Math.round(played * rate) } };
  });
  rows.sort((a, b) => b.n_games - a.n_games || (a.map < b.map ? -1 : 1));
  const sum = (of) => rows.reduce((n, r) => n + of(r), 0);
  const [games, played, won] = [sum((r) => r.n_games), sum((r) => r.rounds.played), sum((r) => r.rounds.won)];
  // Everybody is a little better on defense.
  const attack = { played: Math.floor(played / 2), won: Math.round(won * 0.48) };
  const inPlay = now ? now.split(" ") : league.maps;
  return {
    team_id: id,
    name,
    category: league.category,
    leagues: [league.category],
    n_games: games,
    n_wins: sum((r) => r.n_wins),
    top_maps: rows.slice(0, 3).map((r) => r.map),
    last_played: to,
    first_played: from,
    rounds: { attack, defense: { played: played - attack.played, won: won - attack.won } },
    pistol: { played: games * 2, won: Math.round((games * 2 * won) / played) },
    maps: rows,
    lineup: null,
    // The maps of its last event, and those of the league's last event that it has played.
    current_maps: [...new Set([...inPlay, ...rows.map((r) => r.map).filter((m) => league.maps.includes(m) || SHOWN.some((s) => s.id === id && s.five?.[m]))])].sort(),
  };
}

/** data/index.json. `opponents`: id and name of the teams Cloud9 has a match against, as matches.json has them. */
export function madeUpIndex(opponents) {
  const roll = dice(2031);
  const whole = (from, to) => Math.floor(roll(from, to + 1));
  let id = 6200;
  let names = 0;
  const teams = LEAGUES.flatMap((league) => {
    const known = [
      ...(league.category === "VCT Americas" ? [{ id: "79", name: "Cloud9" }, ...opponents.map(({ id, name }) => ({ id, name }))] : []),
      ...(league.category === "Game Changers NA" ? [{ id: "3429", name: "Cloud9 GC" }] : []),
      ...SHOWN.filter((t) => t.league === league.category),
    ];
    const fewKnown = known.filter((t) => t.maps && Object.values(t.maps).reduce((n, m) => n + m[0], 0) < 10).length;
    return Array.from({ length: league.teams }, (_, i) => {
      const team = known[i] ?? { id: String(id++), name: nameOf(names++) };
      if (team.maps) return row(team, league);
      const few = i >= league.teams - (league.few - fewKnown);
      const strength = roll(0.41, 0.59);
      const rate = () => (league.even ? roll(0.46, 0.54) : Math.min(0.8, Math.max(0.2, strength + roll(-0.1, 0.1))));
      const other = ["bind", "corrode", "icebox", "sunset", "abyss"].filter((m) => !league.maps.includes(m));
      // Every fifth team comes from an event with a map of its own; the same teams have never played two maps of the league.
      const own = !few && i % 5 === 3 ? [other[i % other.length]] : [];
      const played = few ? league.maps.filter((_, k) => (k + i) % 3 === 0) : [...league.maps.filter((_, k) => !own.length || (k + i) % 4), ...own];
      const year = i % 4 === 1 ? 2030 : 2031;
      const maps = Object.fromEntries(played.map((m) => [m, [few ? whole(1, 3) : whole(2, 11), Math.round(rate() * 1000) / 1000]]));
      const to = league.last.startsWith("2031") ? `2031-0${3 + (i % 3)}-1${i % 10}` : league.last;
      return row({ ...team, from: `${Math.min(year, Number(to.slice(0, 4)))}-01-2${i % 9}`, to, maps, now: [...league.maps.filter((_, k) => !own.length || (k + i) % 7), ...own].join(" ") }, league);
    }).sort((a, b) => b.n_games - a.n_games);
  });
  return {
    schema_version: 4,
    is_example: true,
    generated_at: "2031-09-04T00:00:00Z",
    categories: LEAGUES.map((l) => l.category),
    leagues: LEAGUES.map(({ category, event, last, maps }) => ({ category, event, last_played: last, maps })),
    teams,
  };
}
