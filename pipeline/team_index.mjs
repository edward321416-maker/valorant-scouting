// The team list of the app, web/public/data/index.json (schema 4). One definition for both scripts that write it:
// build_web_snapshots.mjs (with the team reports it has just made) and build_team_index.mjs (from the committed team
// files). Pure functions: no file access, so node --test can check them with made-up rows.
import { leagueOf } from "./c9_vct_matchup_summary.mjs";

export const INDEX_SCHEMA = 4;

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

/**
 * Per event: its league, its latest valid game timestamp, and every map played there (lower case, sorted).
 * `games`: valid games; `eventOf(series_id)` -> event name or undefined (such a game is skipped).
 */
export function eventsOf(games, eventOf) {
  const byEvent = new Map();
  for (const g of games) {
    const ev = eventOf(g.series_id);
    if (!ev) continue;
    let cur = byEvent.get(ev);
    if (!cur) {
      cur = { league: leagueOf(ev), last: g.started_at, mapSet: new Set() };
      byEvent.set(ev, cur);
    } else if (g.started_at > cur.last) {
      cur.last = g.started_at;
    }
    if (g.map) cur.mapSet.add(String(g.map).toLowerCase());
  }
  const out = new Map();
  for (const [ev, cur] of byEvent) {
    out.set(ev, { league: cur.league, last: cur.last, maps: [...cur.mapSet].sort() });
  }
  return out;
}

/**
 * Per league: the event with the latest `last` timestamp (`event`, `last_played: YYYY-MM-DD`, `maps`).
 * On the same timestamp, the event name that sorts first wins.
 */
export function lastEvents(events) {
  const best = new Map();
  for (const [event, info] of events) {
    const cur = best.get(info.league);
    if (!cur || info.last > cur.last || (info.last === cur.last && event < cur.event)) {
      best.set(info.league, { event, last: info.last, maps: info.maps });
    }
  }
  const out = new Map();
  for (const [league, cur] of best) {
    out.set(league, { event: cur.event, last_played: cur.last.slice(0, 10), maps: cur.maps });
  }
  return out;
}

/**
 * Maps in play for one team: the maps of the event of its latest valid game (latest `started_at`, then numeric
 * `game_number`), plus those maps of `last.get(category)` that the team has played in any valid game. Sorted.
 */
export function currentMaps(teamId, category, games, eventOf, events, last) {
  const own = games.filter((g) => g.team1_id === teamId || g.team2_id === teamId);
  if (!own.length) return [];
  const latest = own.reduce((a, b) => (later(a, b) >= 0 ? a : b));
  const ev = eventOf(latest.series_id);
  const out = new Set(ev ? (events.get(ev)?.maps ?? []) : []);
  const played = new Set(own.map((g) => String(g.map ?? "").toLowerCase()).filter(Boolean));
  for (const m of last.get(category)?.maps ?? []) {
    if (played.has(m)) out.add(m);
  }
  return [...out].sort();
}

const add = (a, b) => ({ played: a.played + b.played, won: a.won + b.won });
const zero = () => ({ played: 0, won: 0 });

/** What the index says about one team, from its team file (`report`), its last lineup and its maps in play. */
export function indexEntry(report, lineup, current_maps = []) {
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
    current_maps,
  };
}

/** The whole index.json object: teams by league, then most maps first. */
export function buildIndex(entries, generatedAt, last = new Map()) {
  const order = (c) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  const teams = [...entries].sort((a, b) => order(a.category) - order(b.category) || b.n_games - a.n_games);
  const categories = CATEGORY_ORDER.filter((c) => teams.some((t) => t.category === c));
  const leagues = categories.filter((c) => last.has(c)).map((category) => ({ category, ...last.get(category) }));
  return {
    schema_version: INDEX_SCHEMA,
    is_example: false,
    generated_at: generatedAt,
    categories,
    leagues,
    teams,
  };
}

/** The file's text: the head as before, then one team per line, so a rebuild shows which teams changed. */
export function indexText(index) {
  const { teams, ...head } = index;
  const top = JSON.stringify(head, null, 1).replace(/\n}$/, "");
  return `${top},\n "teams": [\n${teams.map((t) => `  ${JSON.stringify(t)}`).join(",\n")}\n ]\n}\n`;
}
