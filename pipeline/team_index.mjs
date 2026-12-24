// The team list of the app, web/public/data/index.json (schema 3). One definition for both scripts that write it:
// build_web_snapshots.mjs (with the team reports it has just made) and build_team_index.mjs (from the committed team
// files). Pure functions: no file access, so node --test can check them with made-up rows.

export const INDEX_SCHEMA = 3;

export const CATEGORY_ORDER = [
  "VCT Americas",
  "Masters Toronto",
  "Game Changers NA",
  "Game Changers Brazil",
  "Game Changers LATAM",
  "Game Changers EMEA",
  "Game Changers Asia-Pacific",
  "Game Changers Championship",
  "Other",
];

/** Valid VALORANT games only, as in build_web_snapshots.mjs. */
export const validGames = (games) => games.filter((g) => g.title === "val" && g.session_valid === "True");

/** Roster rows of valid games, without players marked "inactive" (they did not play the game). */
export function playedRows(rosters, gameById) {
  return rosters.filter((r) => r.title === "val" && gameById.has(r.game_id) && r.participation_status !== "inactive");
}

const later = (a, b) => (a.started_at === b.started_at ? Number(a.game_number) - Number(b.game_number) : a.started_at < b.started_at ? -1 : 1);

/**
 * The five who played the team's last valid map (latest `started_at`, then `game_number`), and on how many of the
 * team's maps exactly these players played together. `games`: valid games; `rows`: their roster rows that played.
 * Player ids in the order of the roster, and their names in that game (a player may have played under another name
 * before). Null when the team has no valid game with players.
 */
export function lastLineup(teamId, games, rows) {
  const byGame = new Map();
  const nameIn = new Map(); // game|player -> the name in that game's roster
  for (const r of rows) {
    if (r.team_id !== teamId) continue;
    if (!byGame.has(r.game_id)) byGame.set(r.game_id, []);
    byGame.get(r.game_id).push(r.player_id);
    nameIn.set(`${r.game_id}|${r.player_id}`, r.player_name);
  }
  const own = games.filter((g) => (g.team1_id === teamId || g.team2_id === teamId) && byGame.has(g.game_id));
  if (!own.length) return null;
  const last = own.reduce((a, b) => (later(a, b) >= 0 ? a : b));
  const player_ids = [...new Set(byGame.get(last.game_id))];
  const key = [...player_ids].sort().join("|");
  const n_games = own.filter((g) => [...new Set(byGame.get(g.game_id))].sort().join("|") === key).length;
  const names = player_ids.map((p) => nameIn.get(`${last.game_id}|${p}`) ?? p);
  return { date: last.started_at.slice(0, 10), player_ids, names, n_games };
}

const add = (a, b) => ({ played: a.played + b.played, won: a.won + b.won });
const zero = () => ({ played: 0, won: 0 });

/** What the index says about one team, from its team file (`report`) and its last lineup. */
export function indexEntry(report, lineup) {
  const attack = report.maps.reduce((s, m) => add(s, m.rounds.attack), zero());
  const defense = report.maps.reduce((s, m) => add(s, m.rounds.defense), zero());
  const pistol = report.maps.reduce((s, m) => add(s, m.pistol), zero());
  return {
    team_id: report.team_id,
    name: report.name,
    category: report.category,
    leagues: report.leagues,
    n_games: report.n_games,
    n_wins: report.maps.reduce((s, m) => s + m.n_wins, 0),
    top_maps: report.maps.slice(0, 3).map((m) => m.map),
    last_played: report.date_range.to,
    first_played: report.date_range.from,
    rounds: { attack, defense },
    pistol,
    maps: report.maps.map((m) => ({ map: m.map, n_games: m.n_games, n_wins: m.n_wins, rounds: add(m.rounds.attack, m.rounds.defense) })),
    lineup,
  };
}

/** The whole index.json object: teams by league, then most maps first. */
export function buildIndex(entries, generatedAt) {
  const order = (c) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  const teams = [...entries].sort((a, b) => order(a.category) - order(b.category) || b.n_games - a.n_games);
  return {
    schema_version: INDEX_SCHEMA,
    is_example: false,
    generated_at: generatedAt,
    categories: CATEGORY_ORDER.filter((c) => teams.some((t) => t.category === c)),
    teams,
  };
}

/** The file's text: the head as before, then one team per line, so a rebuild shows which teams changed. */
export function indexText(index) {
  const { teams, ...head } = index;
  const top = JSON.stringify(head, null, 1).replace(/\n}$/, "");
  return `${top},\n "teams": [\n${teams.map((t) => `  ${JSON.stringify(t)}`).join(",\n")}\n ]\n}\n`;
}
