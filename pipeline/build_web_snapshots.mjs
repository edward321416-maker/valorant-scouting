// Builds the scouting app's snapshots (web/public/data/) from the GRID hackathon data.
//
//   node pipeline/build_web_snapshots.mjs            # uses STL_DATA_DIR or ../stl-hackathon-2026-grid-starter
//   node pipeline/build_web_snapshots.mjs --fresh    # ignore pipeline/cache/ and re-read every feed
//   node pipeline/build_web_snapshots.mjs --meta-dir <folder with maps.json, agents.json>   # no network (or VALORANT_API_DIR)
//
// Needs Node 24+ (zlib zstd). Feeds and supplements are streamed line by line, never written out
// decompressed. Per-series intermediate results (round list and ability casts) are cached in
// pipeline/cache/series/, which git ignores; only small aggregates are written to web/public/data/.
// The output format is described in docs/data-contract.md.

import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createZstdDecompress } from "node:zlib";
import { locateCast, roundStart } from "./reminders/io.mjs";
import { setupShareProblems, setupTableProblems } from "./reminders/setup_rules.mjs";
import { capTendencies, compGames, eligibleRounds, plantGames, setupUtilityRows, utilityGames } from "./snapshot_patterns.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "series");
const OUT = join(REPO_ROOT, "web", "public", "data");
const CACHE_VERSION = 4; // 3: adds each round's start event (`fs`) and the setup casts before the barrier drop. 4: locateCast() gives casts after the next round's start to that round; a start after the barrier drop is missing

const GRID = 24; // heatmap cells per side in minimap-ratio space
const BIN_S = 5; // timing histogram bin width (s)
const N_BINS = 20; // 0-100 s
const MAX_ROUND_S = 150; // casts later than this after barriers drop are ignored (round 100 s + spike 45 s)

// Same resolution order as pipeline/config.py.
function dataDir() {
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) {
    throw new Error(`GRID data folder not found: ${p}\nSet STL_DATA_DIR or clone the data repo next to this one.`);
  }
  return p;
}

async function* lines(path) {
  const rl = createInterface({ input: createReadStream(path).pipe(createZstdDecompress()), crlfDelay: Infinity });
  for await (const line of rl) if (line) yield line;
}

// ------------------------------------------------------------------------------------------
// Worker: one series -> its rounds and its ability casts.
// ------------------------------------------------------------------------------------------

const WANTED = [
  "game-started-round",
  "round-started-freezetime",
  "round-ended-freezetime",
  "team-won-round",
  "player-completed-plantBomb",
].map((t) => [t, `"type":"${t}"`]);

async function readSeries({ dir, seriesId, feed, supplement }) {
  const rounds = new Map(); // "<game>:<n>" -> round
  const starts = new Map(); // "<game>:<n>" -> time the round started (buy phase begins), as in reminders/io.mjs
  let currentGame = null;
  let lastKey = null;

  for await (const line of lines(join(dir, feed))) {
    if (!WANTED.some(([, needle]) => line.includes(needle))) continue;
    const env = JSON.parse(line);
    const t = Date.parse(env.occurredAt);
    for (const e of env.events) {
      if (e.type === "game-started-round") {
        currentGame = e.actor.id;
      } else if (e.type === "round-started-freezetime" && currentGame) {
        const st = e.actor?.state ?? e.target?.state;
        if (st?.sequenceNumber != null) starts.set(`${currentGame}:${st.sequenceNumber}`, t);
      } else if (e.type === "round-ended-freezetime" && currentGame) {
        const st = e.actor.state;
        const sides = {};
        for (const team of st.teams ?? []) sides[team.id] = team.side;
        lastKey = `${currentGame}:${st.sequenceNumber}`;
        // A restarted round overwrites the earlier attempt.
        rounds.set(lastKey, { g: currentGame, n: st.sequenceNumber, fe: t, we: null, sides, w: null, wt: null, p: null });
      } else if (e.type === "team-won-round") {
        const g = e.seriesStateDelta?.games?.[0]?.id ?? currentGame;
        const r = rounds.get(`${g}:${e.target?.state?.sequenceNumber}`);
        if (r) {
          r.w = e.actor.id;
          r.we = t;
          r.wt = e.actor.state?.round?.winType ?? null;
        }
      } else if (e.type === "player-completed-plantBomb" && lastKey) {
        const r = rounds.get(lastKey);
        const pos = e.actor.state?.game?.position;
        if (r && pos) r.p = { team: e.actor.state.teamId, x: Math.round(pos.x), y: Math.round(pos.y), t: (t - r.fe) / 1000 };
      }
    }
  }

  for (const [k, r] of rounds) r.fs = roundStart(starts.get(k) ?? null, r.fe);
  const byGame = new Map();
  for (const r of rounds.values()) {
    if (!byGame.has(r.g)) byGame.set(r.g, []);
    byGame.get(r.g).push(r);
  }
  for (const list of byGame.values()) list.sort((a, b) => a.fe - b.fe);

  // casts: [game, round, player, ability, slot, x, y, seconds after barriers drop]
  // setup: same tuple, from the round's own start event to its barrier drop (seconds negative); locateCast() in
  // reminders/io.mjs decides which. `casts` are the same as before setup casts were kept.
  const casts = [];
  const setup = [];
  if (supplement && existsSync(join(dir, supplement))) {
    for await (const line of lines(join(dir, supplement))) {
      const c = JSON.parse(line);
      if (!c.in_grid || !c.ability || c.quality === "gap_exceeded" || !c.interpolated?.position) continue;
      const list = byGame.get(c.game_id);
      if (!list) continue;
      const hit = locateCast(list, Date.parse(c.occurred_at));
      if (!hit || hit.between) continue;
      const pos = c.interpolated.position;
      (hit.setup ? setup : casts).push([c.game_id, hit.n, c.player_id, c.ability, c.slot, Math.round(pos.x), Math.round(pos.y), hit.rel]);
    }
  }
  return { v: CACHE_VERSION, seriesId, rounds: [...rounds.values()], casts, setup };
}

if (!isMainThread) {
  parentPort.on("message", async (job) => {
    try {
      const out = await readSeries(job);
      await writeFile(join(CACHE, `${job.seriesId}.json`), JSON.stringify(out));
      parentPort.postMessage({ ok: true, seriesId: job.seriesId });
    } catch (err) {
      parentPort.postMessage({ ok: false, seriesId: job.seriesId, error: String(err?.stack ?? err) });
    }
  });
}

// ------------------------------------------------------------------------------------------
// Main: read the index tables, run the workers, aggregate per team.
// ------------------------------------------------------------------------------------------

function readCsv(path) {
  const text = readFileSync(path, "utf8").replace(/\r/g, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

async function runWorkers(jobs) {
  const size = Math.max(1, Math.min(jobs.length, availableParallelism() - 2));
  let next = 0;
  let done = 0;
  const failures = [];
  const started = Date.now();
  await Promise.all(
    Array.from({ length: size }, () => {
      const worker = new Worker(fileURLToPath(import.meta.url));
      return new Promise((resolveAll) => {
        const feed = () => {
          if (next >= jobs.length) {
            worker.terminate();
            resolveAll();
            return;
          }
          worker.postMessage(jobs[next++]);
        };
        worker.on("message", (msg) => {
          done++;
          if (!msg.ok) failures.push(msg);
          if (done % 25 === 0 || done === jobs.length) {
            const s = Math.round((Date.now() - started) / 1000);
            console.log(`  ${done}/${jobs.length} series read (${s} s)`);
          }
          feed();
        });
        feed();
      });
    }),
  );
  return failures;
}

// Static game metadata (callouts, minimap transform, ability names) from valorant-api.com: read from a saved copy
// (a folder with maps.json and agents.json, as returned by /v1/maps and /v1/agents?isPlayableCharacter=true) when
// --meta-dir or VALORANT_API_DIR is set, fetched only when neither is.
async function loadGameMeta(metaDir) {
  const [maps, agents] = metaDir
    ? [JSON.parse(readFileSync(join(metaDir, "maps.json"), "utf8")), JSON.parse(readFileSync(join(metaDir, "agents.json"), "utf8"))]
    : await Promise.all([
        fetch("https://valorant-api.com/v1/maps").then((r) => r.json()),
        fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then((r) => r.json()),
      ]);
  const mapMeta = {};
  for (const m of maps.data) {
    if (!m.callouts || m.xMultiplier == null) continue;
    mapMeta[m.displayName.toLowerCase()] = {
      toRatio: (x, y) => [y * m.xMultiplier + m.xScalarToAdd, x * m.yMultiplier + m.yScalarToAdd],
      callouts: m.callouts.map((c) => ({
        name: `${c.superRegionName} ${c.regionName}`.replace("Attacker Side", "Attacker").replace("Defender Side", "Defender"),
        super: c.superRegionName,
        x: c.location.x,
        y: c.location.y,
      })),
    };
  }
  const SLOT = { Ability1: "ABILITY_1", Ability2: "ABILITY_2", Grenade: "GRENADE", Ultimate: "ULTIMATE" };
  const abilityName = {};
  const role = {};
  for (const a of agents.data) {
    if (a.isPlayableCharacter === false) continue;
    const key = a.displayName.toLowerCase();
    role[key] = a.role?.displayName ?? "";
    for (const ab of a.abilities) if (SLOT[ab.slot]) abilityName[`${key}|${SLOT[ab.slot]}`] = ab.displayName;
  }
  return { mapMeta, abilityName, role };
}

const ROLE_ORDER = { Controller: 0, Initiator: 1, Duelist: 2, Sentinel: 3 };
const titleCase = (s) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());
const cap = (s) => s.replace(/(^|\/)\w/g, (c) => c.toUpperCase());

function nearest(callouts, x, y, filter) {
  let best = null;
  let bestD = Infinity;
  for (const c of callouts) {
    if (filter && !filter(c)) continue;
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function quantiles(xs) {
  if (xs.length === 0) return { p25: 0, median: 0, p75: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]);
  return { p25: q(0.25), median: q(0.5), p75: q(0.75) };
}

// League a series belongs to, from its event name.
function leagueOf(event) {
  if (/^VCT Americas/.test(event)) return "VCT Americas";
  if (/Masters/.test(event)) return "Masters Toronto";
  const m = event.match(/^Game Changers (\w+)/);
  if (!m) return "Other";
  const region = { NA: "NA", BR: "Brazil", LATAM: "LATAM", EMEA: "EMEA", Championship: "Championship" }[m[1]];
  return `Game Changers ${region ?? "Asia-Pacific"}`;
}
const INTERNATIONAL = new Set(["Masters Toronto", "Game Changers Championship"]);
const CATEGORY_ORDER = [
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

const WINDOWS = [
  [0, 20, "in the first 20 s"],
  [20, 40, "at 20–40 s"],
  [40, 60, "at 40–60 s"],
  [60, 100, "after 60 s"],
];

async function main() {
  const dir = dataDir();
  const fresh = process.argv.includes("--fresh");
  const metaArg = process.argv.indexOf("--meta-dir");
  const metaDir = (metaArg >= 0 ? process.argv[metaArg + 1] : null) || process.env.VALORANT_API_DIR || null;
  console.log(`GRID data: ${dir}`);

  const series = readCsv(join(dir, "val", "series.csv"));
  const seriesById = new Map(series.map((s) => [s.series_id, s]));
  const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True");
  const gameById = new Map(games.map((g) => [g.game_id, g]));
  // Players marked "inactive" did not play the game (no agent): left out, so a lineup has its five players.
  const rosters = readCsv(join(dir, "meta", "rosters.csv")).filter(
    (r) => r.title === "val" && gameById.has(r.game_id) && r.participation_status !== "inactive",
  );
  const teamRows = readCsv(join(dir, "meta", "teams.csv")).filter((t) => t.title === "val");
  console.log(`${games.length} valid games, ${rosters.length} roster rows, ${teamRows.length} teams`);

  // 1. Read every series that has a valid game (cached).
  if (fresh) await rm(CACHE, { recursive: true, force: true });
  await mkdir(CACHE, { recursive: true });
  const seriesIds = [...new Set(games.map((g) => g.series_id))];
  const isCached = (id) => {
    const p = join(CACHE, `${id}.json`);
    if (!existsSync(p)) return false;
    try {
      return JSON.parse(readFileSync(p, "utf8")).v === CACHE_VERSION;
    } catch {
      return false;
    }
  };
  const jobs = seriesIds
    .filter((id) => !isCached(id))
    .map((id) => {
      const s = seriesById.get(id);
      return { dir, seriesId: id, feed: s.file, supplement: s.ability_supplement || null };
    });
  console.log(`${seriesIds.length} series, ${jobs.length} to read`);
  if (jobs.length) {
    const failures = await runWorkers(jobs);
    for (const f of failures) console.error(`  failed ${f.seriesId}: ${f.error.split("\n")[0]}`);
  }

  const rounds = new Map(); // game -> rounds[]
  const castsByGame = new Map(); // game -> casts[]
  const setupByGame = new Map(); // game -> setup casts[]
  const allCasts = []; // every cast after the barrier drop, all series: checks the set-up table
  const allSetup = []; // every cast before the barrier drop, all series, before any rule
  for (const id of seriesIds) {
    const p = join(CACHE, `${id}.json`);
    if (!existsSync(p)) continue;
    const s = JSON.parse(await readFile(p, "utf8"));
    for (const r of s.rounds) {
      if (!gameById.has(r.g)) continue;
      if (!rounds.has(r.g)) rounds.set(r.g, []);
      rounds.get(r.g).push(r);
    }
    for (const c of s.casts) allCasts.push(c);
    for (const c of s.setup) allSetup.push(c);
    for (const c of s.casts) {
      if (!gameById.has(c[0])) continue;
      if (!castsByGame.has(c[0])) castsByGame.set(c[0], []);
      castsByGame.get(c[0]).push(c);
    }
    for (const c of s.setup) {
      if (!gameById.has(c[0])) continue;
      if (!setupByGame.has(c[0])) setupByGame.set(c[0], []);
      setupByGame.get(c[0]).push(c);
    }
  }

  // The set-up table (reminders/setup_rules.mjs) must agree with how the abilities are used after the barrier drop.
  const check = setupTableProblems(allCasts);
  console.log(`Set-up table check (${allCasts.length} casts): ${Object.entries(check.stats).map(([k, v]) => `${k} ${v.max}: ${v.pairs}/${v.rounds}`).join(", ")}`);
  if (check.problems.length) throw new Error(`The data contradicts the set-up table for: ${check.problems.join(", ")} (see setup_rules.mjs)`);
  const share = setupShareProblems(allSetup, allCasts);
  const pctOf = (v) => `${Math.round(v.share * 1000) / 10}% of ${v.rounds}`;
  const shares = Object.entries(share.stats).sort((a, b) => b[1].share - a[1].share);
  console.log(`Before the barrier drop, table: ${shares.filter(([, v]) => v.inTable).map(([k, v]) => `${k} ${pctOf(v)}`).join(", ")}`);
  console.log(`Before the barrier drop, highest outside the table: ${shares.filter(([, v]) => !v.inTable).slice(0, 6).map(([k, v]) => `${k} ${pctOf(v)}`).join(", ")}`);
  if (share.problems.length) throw new Error(`The share of rounds cast before the barrier drop contradicts the set-up table for: ${share.problems.join(", ")} (see setup_rules.mjs)`);

  // 2. Static metadata.
  const { mapMeta, abilityName, role } = await loadGameMeta(metaDir);
  const sortComp = (agents) =>
    [...agents].sort((a, b) => (ROLE_ORDER[role[a]] ?? 9) - (ROLE_ORDER[role[b]] ?? 9) || a.localeCompare(b));

  // Roster lookup: game -> team -> players; game -> player -> {agent, team}.
  const teamPlayers = new Map();
  const playerInGame = new Map();
  for (const r of rosters) {
    const k = `${r.game_id}|${r.team_id}`;
    if (!teamPlayers.has(k)) teamPlayers.set(k, []);
    teamPlayers.get(k).push(r);
    playerInGame.set(`${r.game_id}|${r.player_id}`, { agent: r.character_name.toLowerCase(), team: r.team_id, name: r.player_name });
  }

  // 3. Per team.
  const teamGames = new Map();
  for (const g of games) {
    for (const t of [g.team1_id, g.team2_id]) {
      if (!teamGames.has(t)) teamGames.set(t, []);
      teamGames.get(t).push(g);
    }
  }

  await rm(join(OUT, "teams"), { recursive: true, force: true });
  await mkdir(join(OUT, "teams"), { recursive: true });
  const index = [];
  let totalBytes = 0;
  let missingStart = 0; // team rounds (with a side) whose start event is missing: left out of setup_utility of_rounds

  for (const team of teamRows) {
    const tg = teamGames.get(team.team_id);
    if (!tg?.length) continue;

    const leagueCount = {};
    const seriesSet = new Set(tg.map((g) => g.series_id));
    for (const sid of seriesSet) {
      const l = leagueOf(seriesById.get(sid)?.event ?? "");
      leagueCount[l] = (leagueCount[l] ?? 0) + 1;
    }
    const leagues = Object.keys(leagueCount).sort((a, b) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b));
    const domestic = Object.entries(leagueCount).filter(([l]) => !INTERNATIONAL.has(l));
    const category = (domestic.length ? domestic : Object.entries(leagueCount)).sort((a, b) => b[1] - a[1])[0][0];

    const byMap = new Map();
    for (const g of tg) {
      if (!byMap.has(g.map)) byMap.set(g.map, []);
      byMap.get(g.map).push(g);
    }

    const maps = [];
    for (const [mapName, mg] of byMap) {
      const meta = mapMeta[mapName];
      const n_wins = mg.filter((g) => g.winner_team_id === team.team_id).length;

      // Compositions.
      const compCount = new Map();
      const lineups = []; // {game, key}: games with five players
      for (const g of mg) {
        const players = teamPlayers.get(`${g.game_id}|${team.team_id}`) ?? [];
        if (players.length !== 5) continue;
        const agents = sortComp(players.map((p) => p.character_name.toLowerCase()));
        const k = agents.join(",");
        lineups.push({ game: g.game_id, key: k });
        const c = compCount.get(k) ?? { agents, n_games: 0, n_wins: 0, last: "" };
        c.n_games++;
        if (g.winner_team_id === team.team_id) c.n_wins++;
        if (g.started_at > c.last) c.last = g.started_at;
        compCount.set(k, c);
      }
      const comps = [...compCount.values()]
        .sort((a, b) => b.n_games - a.n_games || b.last.localeCompare(a.last))
        .slice(0, 6)
        .map(({ agents, n_games, n_wins }) => ({ agents, n_games, n_wins }));

      // Rounds, pistols, plants.
      const sideRounds = { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } };
      const pistol = { played: 0, won: 0 };
      const sites = {};
      const plantTimes = [];
      const pistolSites = {};
      const plantList = []; // {game, site}
      const pistolPlantList = [];
      let nAttack = 0;
      let nPlants = 0;
      const roundSide = new Map(); // "<game>:<n>" -> side of this team
      for (const g of mg) {
        for (const r of rounds.get(g.game_id) ?? []) {
          const raw = r.sides[team.team_id];
          if (!raw || !r.w) continue;
          const side = raw === "attacker" ? "attack" : "defense";
          roundSide.set(`${g.game_id}:${r.n}`, side);
          const won = r.w === team.team_id;
          sideRounds[side].played++;
          if (won) sideRounds[side].won++;
          if (r.n === 1 || r.n === 13) {
            pistol.played++;
            if (won) pistol.won++;
          }
          if (side === "attack") {
            nAttack++;
            if (r.p && r.p.team === team.team_id && meta) {
              const site = nearest(meta.callouts, r.p.x, r.p.y, (c) => ["A", "B", "C"].includes(c.super));
              if (site) {
                const s = site.super.toLowerCase();
                sites[s] = (sites[s] ?? 0) + 1;
                nPlants++;
                plantTimes.push(r.p.t);
                plantList.push({ game: g.game_id, site: s });
                if (r.n === 1 || r.n === 13) {
                  pistolSites[s] = (pistolSites[s] ?? 0) + 1;
                  pistolPlantList.push({ game: g.game_id, site: s });
                }
              }
            }
          }
        }
      }

      // Players on this map.
      const playerAgents = new Map();
      for (const g of mg) {
        for (const p of teamPlayers.get(`${g.game_id}|${team.team_id}`) ?? []) {
          if (!playerAgents.has(p.player_id)) playerAgents.set(p.player_id, { player_id: p.player_id, name: p.player_name, agents: {} });
          const pa = playerAgents.get(p.player_id);
          const a = p.character_name.toLowerCase();
          pa.agents[a] = (pa.agents[a] ?? 0) + 1;
        }
      }
      const players = [...playerAgents.values()]
        .map((p) => ({
          player_id: p.player_id,
          name: p.name,
          agents: Object.entries(p.agents)
            .map(([agent, n_games]) => ({ agent, n_games }))
            .sort((a, b) => b.n_games - a.n_games),
        }))
        .sort((a, b) => b.agents.reduce((s, x) => s + x.n_games, 0) - a.agents.reduce((s, x) => s + x.n_games, 0));

      // Rounds each player played on each agent and side (denominator for utility habits), and in which games;
      // `ofRounds` leaves out rounds without a start event (denominator for setup_utility).
      const elig = eligibleRounds(
        mg,
        (gid) => rounds.get(gid) ?? [],
        (gid) => teamPlayers.get(`${gid}|${team.team_id}`) ?? [],
        roundSide,
      );
      const eligible = elig.rounds;
      missingStart += elig.missingStart;

      // Utility.
      const util = new Map();
      if (meta) {
        for (const g of mg) {
          for (const c of castsByGame.get(g.game_id) ?? []) {
            const [gid, n, pid, ability, slot, x, y, rel] = c;
            const pl = playerInGame.get(`${gid}|${pid}`);
            if (!pl || pl.team !== team.team_id) continue;
            const side = roundSide.get(`${gid}:${n}`);
            if (!side) continue;
            const k = `${pid}|${pl.agent}|${ability}|${side}`;
            if (!util.has(k)) {
              util.set(k, {
                player_id: pid,
                player_name: pl.name,
                agent: pl.agent,
                ability: abilityName[`${pl.agent}|${slot}`] ?? titleCase(ability.replace(/-/g, " ")),
                slot,
                side,
                casts: [],
              });
            }
            util.get(k).casts.push({ round: `${gid}:${n}`, x, y, rel });
          }
        }
      }
      const utility = [];
      const tendencies = [];
      for (const u of util.values()) {
        if (u.casts.length < 5) continue;
        const cells = new Map();
        const timing = new Array(N_BINS).fill(0);
        const areaCount = {};
        const combos = new Map(); // "<area>|<window>" -> Set(rounds)
        for (const c of u.casts) {
          const [rx, ry] = meta.toRatio(c.x, c.y);
          const gx = Math.floor(rx * GRID);
          const gy = Math.floor(ry * GRID);
          if (gx >= 0 && gy >= 0 && gx < GRID && gy < GRID) {
            const i = gy * GRID + gx;
            cells.set(i, (cells.get(i) ?? 0) + 1);
          }
          const b = Math.floor(c.rel / BIN_S);
          if (b >= 0 && b < N_BINS) timing[b]++;
          const area = nearest(meta.callouts, c.x, c.y)?.name ?? "?";
          areaCount[area] = (areaCount[area] ?? 0) + 1;
          const w = WINDOWS.findIndex(([lo, hi]) => c.rel >= lo && c.rel < hi);
          if (w >= 0) {
            const ck = `${area}|${w}`;
            if (!combos.has(ck)) combos.set(ck, new Set());
            combos.get(ck).add(c.round);
          }
        }
        const top_area = Object.entries(areaCount).sort((a, b) => b[1] - a[1])[0][0];
        utility.push({
          player_id: u.player_id,
          player_name: u.player_name,
          agent: u.agent,
          ability: u.ability,
          slot: u.slot,
          side: u.side,
          n_casts: u.casts.length,
          n_rounds: new Set(u.casts.map((c) => c.round)).size,
          top_area,
          grid: { size: GRID, cells: [...cells.entries()].sort((a, b) => a[0] - b[0]) },
          timing: { bin_s: BIN_S, counts: timing },
        });

        // Habit: the same area and time window in many of the rounds this player played on this agent and side.
        const of = eligible.get(`${u.player_id}|${u.agent}|${u.side}`) ?? 0;
        const [bestKey, bestRounds] = [...combos.entries()].sort((a, b) => b[1].size - a[1].size)[0] ?? [];
        if (bestKey && of >= 8 && bestRounds.size >= 4 && bestRounds.size / of >= 0.4) {
          const [area, w] = bestKey.split("|");
          tendencies.push({
            kind: "utility",
            side: u.side,
            player_name: u.player_name,
            agent: u.agent,
            text: `${u.player_name} (${cap(u.agent)}) uses ${u.ability} from ${area} ${WINDOWS[w][2]}`,
            n: bestRounds.size,
            of,
            ...utilityGames(bestRounds, elig.games.get(`${u.player_id}|${u.agent}|${u.side}`)),
          });
        }
      }
      utility.sort((a, b) => b.n_casts - a.n_casts);

      // Utility set up before the round: casts from the round's start event to the barrier drop.
      const setup_utility = meta
        ? setupUtilityRows({
            casts: mg.flatMap((g) => setupByGame.get(g.game_id) ?? []),
            team: team.team_id,
            who: playerInGame,
            sideOf: roundSide,
            ofRounds: elig.ofRounds,
            place: (x, y) => nearest(meta.callouts, x, y)?.name ?? "?",
            cell: (x, y) => {
              const [rx, ry] = meta.toRatio(x, y);
              const gx = Math.floor(rx * GRID);
              const gy = Math.floor(ry * GRID);
              return gx >= 0 && gy >= 0 && gx < GRID && gy < GRID ? gy * GRID + gx : -1;
            },
            abilityName: (agent, slot, ability) => abilityName[`${agent}|${slot}`] ?? titleCase(ability.replace(/-/g, " ")),
            gridSize: GRID,
          })
        : [];

      const siteEntries = Object.entries(sites).sort((a, b) => b[1] - a[1]);
      if (siteEntries.length && nPlants >= 8) {
        tendencies.push({
          kind: "site",
          side: "attack",
          text: `Plants ${siteEntries[0][0].toUpperCase()} site`,
          n: siteEntries[0][1],
          of: nPlants,
          ...plantGames(plantList, siteEntries[0][0]),
        });
      }
      const pistolEntries = Object.entries(pistolSites).sort((a, b) => b[1] - a[1]);
      const nPistolPlants = pistolEntries.reduce((s, [, n]) => s + n, 0);
      if (pistolEntries.length && nPistolPlants >= 3) {
        tendencies.push({
          kind: "pistol",
          side: "attack",
          text: `Attack pistol: plants ${pistolEntries[0][0].toUpperCase()} site`,
          n: pistolEntries[0][1],
          of: nPistolPlants,
          ...plantGames(pistolPlantList, pistolEntries[0][0]),
        });
      }
      if (comps.length && mg.length >= 3) {
        tendencies.push({
          kind: "comp",
          side: "both",
          text: `Locks ${comps[0].agents.map(cap).join(", ")}`,
          n: comps[0].n_games,
          of: mg.length,
          ...compGames(lineups, comps[0].agents.join(","), mg.length),
        });
      }
      tendencies.sort((a, b) => b.n / b.of - a.n / a.of || b.of - a.of);

      const siteList = meta?.callouts.some((c) => c.super === "C") ? ["a", "b", "c"] : ["a", "b"];
      maps.push({
        map: mapName,
        n_games: mg.length,
        n_wins,
        rounds: sideRounds,
        pistol,
        comps,
        plants: {
          n_attack_rounds: nAttack,
          n_plants: nPlants,
          sites: Object.fromEntries(siteList.map((s) => [s, sites[s] ?? 0])),
          plant_time_s: quantiles(plantTimes),
        },
        players,
        utility,
        setup_utility,
        tendencies: capTendencies(tendencies, mapName),
      });
    }
    maps.sort((a, b) => b.n_games - a.n_games);

    const dates = tg.map((g) => g.started_at).sort();
    const patches = [...new Set(tg.map((g) => g.patch))].sort((a, b) => parseFloat(a) - parseFloat(b));
    const report = {
      schema_version: 3,
      is_example: false,
      team_id: team.team_id,
      name: team.name,
      other_names: team.other_names ? team.other_names.split("; ") : [],
      category,
      leagues,
      n_games: tg.length,
      n_series: seriesSet.size,
      date_range: { from: dates[0].slice(0, 10), to: dates.at(-1).slice(0, 10) },
      patches,
      maps,
    };
    const json = JSON.stringify(report);
    totalBytes += json.length;
    if (json.length > 900_000) console.warn(`  ${team.name}: ${Math.round(json.length / 1024)} KB, close to the 1 MB limit`);
    await writeFile(join(OUT, "teams", `${team.team_id}.json`), json);
    index.push({
      team_id: team.team_id,
      name: team.name,
      category,
      leagues,
      n_games: tg.length,
      n_wins: tg.filter((g) => g.winner_team_id === team.team_id).length,
      top_maps: maps.slice(0, 3).map((m) => m.map),
      last_played: dates.at(-1).slice(0, 10),
    });
  }

  index.sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || b.n_games - a.n_games,
  );
  await writeFile(
    join(OUT, "index.json"),
    JSON.stringify(
      {
        schema_version: 2,
        is_example: false,
        generated_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
        categories: CATEGORY_ORDER.filter((c) => index.some((t) => t.category === c)),
        teams: index,
      },
      null,
      1,
    ) + "\n",
  );
  console.log(`${missingStart} team rounds have no start event: left out of setup_utility of_rounds`);
  console.log(`Wrote ${index.length} team reports, ${Math.round(totalBytes / 1024)} KB in total, to ${OUT}`);
}

if (isMainThread) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
