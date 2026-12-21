// Writes EXAMPLE snapshots to web/public/data/ so the app can be built before real ones exist.
//
// Every number here is simulated. Team and player names are invented. The only real input is
// static game metadata from valorant-api.com (map callouts and the minimap transform), used to
// put simulated cast locations on walkable parts of each map. This script never reads GRID data.
//
// Usage (from web/):  node scripts/make-example-data.mjs
// The format follows docs/data-contract.md.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data");
const GRID = 24; // heatmap cells per side, in minimap-ratio space [0, 1]
const BIN_S = 5; // timing histogram bin width in seconds
const N_BINS = 20; // 0-100 s of round time

// Deterministic RNG so the example files only change when this script changes.
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261221);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const gauss = () => {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const cap = (s) => s.replace(/(^|\/)\w/g, (c) => c.toUpperCase());
const shuffle = (xs) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// --- Static game metadata ------------------------------------------------------------------

async function loadMaps() {
  const res = await fetch("https://valorant-api.com/v1/maps");
  const { data } = await res.json();
  const maps = {};
  for (const m of data) {
    if (!m.callouts || !m.tacticalDescription) continue;
    const toRatio = (loc) => [
      loc.y * m.xMultiplier + m.xScalarToAdd,
      loc.x * m.yMultiplier + m.yScalarToAdd,
    ];
    maps[m.displayName.toLowerCase()] = {
      sites: m.tacticalDescription.includes("C") ? ["a", "b", "c"] : ["a", "b"],
      callouts: m.callouts.map((c) => ({
        name: `${c.superRegionName} ${c.regionName}`.replace("Attacker Side", "Attacker").replace("Defender Side", "Defender"),
        super: c.superRegionName,
        region: c.regionName,
        xy: toRatio(c.location),
      })),
    };
  }
  return maps;
}

// Agents by role, with the slots that coaches usually ask about.
const AGENTS = {
  controller: {
    omen: ["Dark Cover", "Paranoia", "Shrouded Step"],
    viper: ["Toxic Screen", "Poison Cloud", "Snake Bite"],
    astra: ["Nebula", "Gravity Well", "Nova Pulse"],
    clove: ["Ruse", "Meddle", "Pick-me-up"],
    harbor: ["High Tide", "Cove", "Storm Surge"],
  },
  initiator: {
    sova: ["Recon Bolt", "Owl Drone", "Shock Bolt"],
    fade: ["Haunt", "Prowler", "Seize"],
    breach: ["Flashpoint", "Fault Line", "Aftershock"],
    gekko: ["Dizzy", "Wingman", "Mosh Pit"],
    tejo: ["Stealth Drone", "Guided Salvo", "Special Delivery"],
    "kay/o": ["ZERO/point", "FLASH/drive", "FRAG/ment"],
  },
  duelist: {
    jett: ["Cloudburst", "Updraft", "Tailwind"],
    raze: ["Boom Bot", "Blast Pack", "Paint Shells"],
    neon: ["Relay Bolt", "Fast Lane", "High Gear"],
    yoru: ["FAKEOUT", "BLINDSIDE", "GATECRASH"],
    waylay: ["Saturate", "Lightspeed", "Refract"],
  },
  sentinel: {
    killjoy: ["Nanoswarm", "ALARMBOT", "TURRET"],
    cypher: ["Trapwire", "Cyber Cage", "Spycam"],
    vyse: ["Razorvine", "Shear", "Arc Rose"],
    sage: ["Barrier Orb", "Slow Orb", "Healing Orb"],
    deadlock: ["Barrier Mesh", "GravNet", "Sonic Sensor"],
  },
};
const ROLE_OF = Object.fromEntries(
  Object.entries(AGENTS).flatMap(([role, as]) => Object.keys(as).map((a) => [a, role])),
);

// --- Simulated teams -----------------------------------------------------------------------

const TEAMS = [
  { id: "example-1", name: "Example Team Alpha", players: ["Arrow", "Basalt", "Cinder", "Dune", "Ember"] },
  { id: "example-2", name: "Example Team Bravo", players: ["Fable", "Gale", "Harrow", "Iris", "Jolt"] },
  { id: "example-3", name: "Example Team Charlie", players: ["Kite", "Lumen", "Moss", "Nova", "Onyx"] },
];
const POOL = ["ascent", "bind", "haven", "lotus", "sunset", "corrode", "abyss", "pearl", "split"];
const ROLES = ["controller", "initiator", "duelist", "sentinel", "initiator"];

function makeComp(roles) {
  const used = new Set();
  return roles.map((role) => {
    const options = Object.keys(AGENTS[role]).filter((a) => !used.has(a));
    const a = pick(options);
    used.add(a);
    return a;
  });
}

function blobGrid(centers, n) {
  const counts = new Array(GRID * GRID).fill(0);
  for (let i = 0; i < n; i++) {
    const [cx, cy] = pick(centers);
    const x = cx + gauss() * 0.018;
    const y = cy + gauss() * 0.018;
    const gx = Math.floor(x * GRID);
    const gy = Math.floor(y * GRID);
    if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) continue;
    counts[gy * GRID + gx] += 1;
  }
  return counts;
}

function timingHist(peak, spread, n) {
  const counts = new Array(N_BINS).fill(0);
  for (let i = 0; i < n; i++) {
    const t = peak + gauss() * spread;
    const b = Math.floor(t / BIN_S);
    if (b >= 0 && b < N_BINS) counts[b] += 1;
  }
  return counts;
}

function calloutsFor(map, side) {
  const cs = map.callouts;
  const attack = cs.filter((c) => c.super === "Attacker Side" || /Lobby|Main|Long|Garage|Courtyard|Doors|Bottom/.test(c.region));
  const defense = cs.filter((c) => ["A", "B", "C"].includes(c.super) && /Site|Heaven|Back|Hell|Link|Tower|Window|Rafters/.test(c.region));
  const list = side === "attack" ? attack : defense;
  return list.length ? list : cs;
}

function quantiles(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { p25: q(0.25), median: q(0.5), p75: q(0.75) };
}

function buildMap(team, mapName, meta, nGames) {
  const rosterComp = makeComp(ROLES);
  const altComp = [...rosterComp];
  altComp[pick([1, 4])] = pick(Object.keys(AGENTS.initiator).filter((a) => !rosterComp.includes(a)));
  const comps = [
    { agents: rosterComp, n_games: Math.max(1, Math.round(nGames * 0.65)) },
    { agents: altComp, n_games: 0 },
  ];
  comps[1].n_games = nGames - comps[0].n_games;
  if (nGames >= 5) {
    comps.push({ agents: makeComp(ROLES), n_games: 1 });
    comps[0].n_games -= 1;
  }
  const comps_out = comps
    .filter((c) => c.n_games > 0)
    .map((c) => ({ agents: c.agents, n_games: c.n_games, n_wins: int(0, c.n_games) }));
  const n_wins = comps_out.reduce((s, c) => s + c.n_wins, 0);

  const atkPlayed = nGames * int(10, 12);
  const defPlayed = nGames * int(10, 12);
  const rounds = {
    attack: { played: atkPlayed, won: Math.round(atkPlayed * (0.38 + rand() * 0.24)) },
    defense: { played: defPlayed, won: Math.round(defPlayed * (0.4 + rand() * 0.24)) },
  };
  const pistol = { played: nGames * 2, won: int(Math.floor(nGames * 0.6), Math.ceil(nGames * 1.4)) };

  // Attack plan: plant site split and plant time.
  const nPlants = Math.round(atkPlayed * (0.5 + rand() * 0.15));
  const weights = meta.sites.map(() => 0.3 + rand());
  const favoured = int(0, meta.sites.length - 1);
  weights[favoured] += 1.2;
  const wsum = weights.reduce((a, b) => a + b, 0);
  const sites = {};
  let left = nPlants;
  meta.sites.forEach((s, i) => {
    const n = i === meta.sites.length - 1 ? left : Math.floor((nPlants * weights[i]) / wsum);
    sites[s] = n;
    left -= n;
  });
  const plantTimes = Array.from({ length: nPlants }, () => Math.max(18, 52 + gauss() * 14));
  const pt = quantiles(plantTimes);
  const plants = {
    n_attack_rounds: atkPlayed,
    n_plants: nPlants,
    sites,
    plant_time_s: { p25: Math.round(pt.p25), median: Math.round(pt.median), p75: Math.round(pt.p75) },
  };

  // Players and the agents they played on this map.
  const players = team.players.map((p, i) => ({
    player_id: `${team.id}-p${i + 1}`,
    name: p,
    agents: comps_out
      .map((c) => ({ agent: c.agents[i], n_games: c.n_games }))
      .reduce((acc, x) => {
        const hit = acc.find((y) => y.agent === x.agent);
        if (hit) hit.n_games += x.n_games;
        else acc.push({ ...x });
        return acc;
      }, []),
  }));

  // Utility: per player, main agent, each tracked ability, each side.
  const utility = [];
  const tendencies = [];
  players.forEach((pl, i) => {
    const agent = rosterComp[i];
    const abilities = AGENTS[ROLE_OF[agent]][agent];
    for (const side of ["attack", "defense"]) {
      const roundsOnSide = (side === "attack" ? atkPlayed : defPlayed) * (comps_out[0].n_games / nGames);
      abilities.forEach((ability, k) => {
        const spots = shuffle(calloutsFor(meta, side)).slice(0, int(1, 3));
        const nCasts = Math.round(roundsOnSide * (0.5 + rand() * 0.9));
        const early = side === "defense" ? rand() < 0.6 : k === 0 ? rand() < 0.5 : rand() < 0.2;
        const peak = early ? 6 + rand() * 14 : 35 + rand() * 35;
        const timing = timingHist(peak, early ? 5 : 9, nCasts);
        const grid = blobGrid(spots.map((s) => s.xy), nCasts);
        const nRounds = Math.min(Math.round(roundsOnSide), Math.round(nCasts * 0.85));
        utility.push({
          player_id: pl.player_id,
          player_name: pl.name,
          agent,
          ability,
          side,
          n_casts: grid.reduce((a, b) => a + b, 0),
          n_rounds: nRounds,
          top_area: spots[0].name,
          grid: { size: GRID, counts: grid },
          timing: { bin_s: BIN_S, counts: timing },
        });
        // A repeated pattern: same ability, same area, same time window, most rounds.
        // Rounds with a cast from the top area in the first 20 s: casts are spread evenly over the spots.
        const first20 = timing.slice(0, 4).reduce((a, b) => a + b, 0);
        const of = Math.round(roundsOnSide);
        const n = Math.min(of, Math.round((nRounds * first20) / Math.max(1, nCasts) / spots.length));
        if (early && n / Math.max(1, of) > 0.35 && of >= 8) {
          tendencies.push({
            kind: "utility",
            side,
            player_name: pl.name,
            agent,
            text: `${pl.name} (${cap(agent)}) uses ${ability} from ${spots[0].name} in the first 20 s`,
            n,
            of,
          });
        }
      });
    }
  });
  const [topSite, topN] = Object.entries(sites).sort((a, b) => b[1] - a[1])[0];
  tendencies.push({
    kind: "site",
    side: "attack",
    text: `Plants ${topSite.toUpperCase()} site; median plant at ${plants.plant_time_s.median} s`,
    n: topN,
    of: nPlants,
  });
  const top = comps_out[0];
  tendencies.push({
    kind: "comp",
    side: "both",
    text: `Locks ${top.agents.map(cap).join(", ")}`,
    n: top.n_games,
    of: nGames,
  });
  tendencies.sort((a, b) => b.n / b.of - a.n / a.of);

  return {
    map: mapName,
    n_games: nGames,
    n_wins,
    rounds,
    pistol,
    comps: comps_out.sort((a, b) => b.n_games - a.n_games),
    plants,
    players,
    utility,
    tendencies: tendencies.slice(0, 8).map((t, i) => ({ id: `${mapName}-${i + 1}`, ...t })),
  };
}

async function main() {
  const meta = await loadMaps();
  await mkdir(join(OUT, "teams"), { recursive: true });
  const index = {
    schema_version: 1,
    is_example: true,
    generated_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    note: "Simulated example data. Teams, players and numbers are invented; not GRID data.",
    teams: [],
  };
  for (const team of TEAMS) {
    const maps = shuffle(POOL)
      .slice(0, int(5, 6))
      .map((m) => buildMap(team, m, meta[m], int(2, 9)))
      .sort((a, b) => b.n_games - a.n_games);
    const n_games = maps.reduce((s, m) => s + m.n_games, 0);
    const report = {
      schema_version: 1,
      is_example: true,
      team_id: team.id,
      name: team.name,
      n_games,
      n_series: Math.ceil(n_games / 2.3),
      date_range: { from: "2026-03-14", to: "2026-09-20" },
      patches: ["12.11", "13.01", "13.05"],
      maps,
    };
    await writeFile(join(OUT, "teams", `${team.id}.json`), JSON.stringify(report));
    index.teams.push({ team_id: team.id, name: team.name, n_games, last_played: "2026-09-20" });
    console.log(`${team.id}: ${maps.length} maps, ${n_games} games`);
  }
  await writeFile(join(OUT, "index.json"), JSON.stringify(index, null, 2) + "\n");
}

main();
