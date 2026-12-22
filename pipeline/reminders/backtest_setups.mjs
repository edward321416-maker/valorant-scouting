// Backtest: what makes a repeated setup worth telling a player? ANALYSIS ONLY, no threshold is chosen here.
//
// For every VCT Americas series (the target) and each team in it, the candidates are built ONLY from matches that ended
// before the target started: players of the team's last lineup, on maps of the current pool, with the same agent, map
// and side. Each candidate is then checked against what really happened in the target match.
//
//   node pipeline/reminders/backtest_setups.mjs --data <full data folder> --out D:/Temp/c9-asof-run/backtest \
//        --cache D:/Temp/c9-asof-run/backtest-cache --target 2843069 --team 97
//
// Outputs (counts and aggregated rates only, never raw rows) go to --out. The outcome of the chosen target match is
// written to its own file and never into reminder files or the filtered data folder. Reads at most 6 feeds at a time.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { WINDOWS, nearestCallout, normalizeKey } from "./aggregate.mjs";
import { readCsv, readSeries } from "./io.mjs";
import { OTHERS, kindOf } from "./candidate_config.mjs";
import { MOVEMENT_KEYS, NO_PLACE_KEYS, SETUP_WINDOW, SINGLE_DEVICE_KEYS } from "./setup_rules.mjs";

const CACHE_VERSION = 4; // bump when aggregateGame changes (2: setup window, 3: cast counts, 4: no Astra stars)
const SIDE = { attacker: "attack", defender: "defense" };
export const END_BUFFER_MS = 75 * 60 * 1000; // a series is "over" this long after its last game started
export const LOOSEST = { rate: 0.3, games: 2, elig: 8 }; // loosest candidate; every grid cell is a subset
export const GRID = { rate: [0.3, 0.4, 0.5], games: [2, 3, 4], elig: [8, 12] };
export const MIN_CHANCE_ELIG = 8; // eligible rounds in the NEW match for a candidate to be a "chance"
export const MIN_LEAGUE_ELIG = 8; // eligible rounds for another player to count in the league rate

// ------------------------------------------------------------------------------------------------------------
// Per game: setups counted once. Pure.

/**
 * @param {{game_id:string}} game
 * @param {{g:string, n:number, sides:Record<string,string>, w:string|null}[]} rounds
 * @param {[string, number, string, string, string, number, number, number][]} casts [game, round, player, ability, slot, x, y, rel s]
 * @param {{team_id:string, player_id:string, character_name:string}[]} roster both teams
 * @param {{name:string,x:number,y:number}[]} callouts for this map
 * @returns {{player_id:string, team_id:string, agent:string, side:string, elig:number, combos:Record<string, number>}[]}
 */
export function aggregateGame(game, rounds, casts, roster, callouts, { detail: withDetail = false, setupCasts = [] } = {}) {
  const who = new Map(roster.map((r) => [r.player_id, { team: r.team_id, agent: r.character_name.toLowerCase() }]));
  const sideOf = new Map(); // "team|round" -> side (verified: a known side value and a winner)
  for (const r of rounds) {
    if (r.g !== game.game_id || !r.w) continue;
    for (const [team, raw] of Object.entries(r.sides ?? {})) {
      if (Object.hasOwn(SIDE, raw)) sideOf.set(`${team}|${r.n}`, SIDE[raw]);
    }
  }
  const out = new Map(); // "player|side" -> record
  const rec = (pid, side) => {
    const k = `${pid}|${side}`;
    if (!out.has(k)) out.set(k, { player_id: pid, team_id: who.get(pid).team, agent: who.get(pid).agent, side, rounds: new Set(), combos: new Map() });
    return out.get(k);
  };
  for (const r of rounds) {
    if (r.g !== game.game_id) continue;
    for (const r2 of roster) {
      const side = sideOf.get(`${r2.team_id}|${r.n}`);
      if (side) rec(r2.player_id, side).rounds.add(r.n);
    }
  }
  for (const c of casts) {
    const [gid, n, pid, ability, slot, x, y, rel] = c;
    if (gid !== game.game_id || !who.has(pid) || NO_PLACE_KEYS.has(normalizeKey(ability))) continue;
    const side = sideOf.get(`${who.get(pid).team}|${n}`);
    if (!side) continue;
    const w =WINDOWS.findIndex(([lo, hi]) => rel >= lo && rel < hi);
    const area = nearestCallout(callouts, x, y)?.name ?? null;
    if (w < 0 || area === null) continue;
    const r = rec(pid, side);
    const k = `${normalizeKey(ability)}|${slot}|${area}|${w}`;
    if (!r.combos.has(k)) r.combos.set(k, new Set());
    r.combos.get(k).add(n);
    if (withDetail) {
      if (!r.pos) r.pos = new Map();
      if (!r.pos.has(k)) r.pos.set(k, []);
      r.pos.get(k).push([x, y]); // caster position in game units, one entry per cast of this setup
    }
  }
  // Setup window: casts before the barrier dropped. No movement; a single device only where it stood last; several charges: once per area and round.
  const lastDevice = new Map(); // "player|round|key" -> the cast that stood last
  const setupUsable = [];
  for (const c of setupCasts) {
    const [gid, n, pid, ability, , , , rel] = c;
    const key = normalizeKey(ability);
    if (gid !== game.game_id || !who.has(pid) || MOVEMENT_KEYS.has(key) || NO_PLACE_KEYS.has(key)) continue;
    if (SINGLE_DEVICE_KEYS.has(key)) {
      const k = `${pid}|${n}|${key}`;
      if (!lastDevice.has(k) || c[7] > lastDevice.get(k)[7]) lastDevice.set(k, c);
    } else setupUsable.push(c);
  }
  setupUsable.push(...lastDevice.values());
  for (const c of setupUsable) {
    const [, n, pid, ability, slot, x, y] = c;
    const side = sideOf.get(`${who.get(pid).team}|${n}`);
    if (!side) continue;
    const area = nearestCallout(callouts, x, y)?.name ?? null;
    if (area === null) continue;
    const r = rec(pid, side);
    const k = `${normalizeKey(ability)}|${slot}|${area}|${SETUP_WINDOW}`;
    if (!r.combos.has(k)) r.combos.set(k, new Set());
    r.combos.get(k).add(n);
    if (withDetail) {
      if (!r.pos) r.pos = new Map();
      if (!r.pos.has(k)) r.pos.set(k, []);
      r.pos.get(k).push([x, y]);
    }
  }
  return [...out.values()].map((r) => ({
    player_id: r.player_id,
    team_id: r.team_id,
    agent: r.agent,
    side: r.side,
    elig: r.rounds.size,
    combos: Object.fromEntries([...r.combos].map(([k, v]) => [k, v.size])),
    ...(withDetail
      ? { detail: Object.fromEntries([...r.combos].map(([k, v]) => [k, { rounds: [...v].sort((a, b) => a - b), casts: r.pos?.get(k) ?? [] }])) }
      : {}),
  }));
}

// ------------------------------------------------------------------------------------------------------------
// History: only what was known before a cutoff.

export class History {
  constructor() {
    this.series = []; // added series
    this.player = new Map(); // "player|agent|map|side" -> {elig, combos: Map key -> {n, games:Set, last}}
    this.byPlayer = new Map(); // player -> Set of the keys above
    this.leagueElig = new Map(); // "agent|map|side" -> Map "player|team" -> elig
    this.leagueN = new Map(); // "agent|map|side|combo" -> Map "player|team" -> n
    this.playerGames = new Map(); // "agent|map|side" -> one entry per player and game: {pid, tid, elig, combos}
  }
  add(s) {
    this.series.push(s);
    for (const g of s.games) {
      for (const p of g.players) {
        const ams = `${p.agent}|${g.map}|${p.side}`;
        const pk = `${p.player_id}|${ams}`;
        if (!this.player.has(pk)) this.player.set(pk, { elig: 0, combos: new Map() });
        if (!this.byPlayer.has(p.player_id)) this.byPlayer.set(p.player_id, new Set());
        this.byPlayer.get(p.player_id).add(pk);
        const h = this.player.get(pk);
        h.elig += p.elig;
        if (!this.playerGames.has(ams)) this.playerGames.set(ams, []);
        this.playerGames.get(ams).push({ pid: p.player_id, tid: p.team_id, elig: p.elig, combos: p.combos });
        const lk = `${p.player_id}|${p.team_id}`;
        if (!this.leagueElig.has(ams)) this.leagueElig.set(ams, new Map());
        this.leagueElig.get(ams).set(lk, (this.leagueElig.get(ams).get(lk) ?? 0) + p.elig);
        for (const [ck, n] of Object.entries(p.combos)) {
          const c = h.combos.get(ck) ?? { n: 0, games: new Set(), last: "" };
          c.n += n;
          c.games.add(g.game_id);
          if (g.started_at > c.last) c.last = g.started_at;
          h.combos.set(ck, c);
          const lnk = `${ams}|${ck}`;
          if (!this.leagueN.has(lnk)) this.leagueN.set(lnk, new Map());
          this.leagueN.get(lnk).set(lk, (this.leagueN.get(lnk).get(lk) ?? 0) + n);
        }
      }
    }
  }
  /**
   * How common a setup is among players of OTHER teams on the same agent, map and side: their games with enough
   * eligible rounds, and in how many the setup showed in at least `usedShare` of the rounds. Known history only.
   */
  others(team, player, ams, combo, cfg) {
    let games = 0;
    let used = 0;
    for (const e of this.playerGames.get(ams) ?? []) {
      if (e.tid === team || e.pid === player || e.elig < cfg.minElig) continue;
      games++;
      if ((e.combos[combo] ?? 0) / e.elig >= cfg.usedShare) used++;
    }
    return { games, used };
  }

  /** League rate for a combo: players of OTHER teams (not the player's own team, not the player) with enough rounds. */
  league(team, player, ams, combo) {
    const elig = this.leagueElig.get(ams);
    if (!elig) return null;
    const n = this.leagueN.get(`${ams}|${combo}`);
    let players = 0;
    let sumElig = 0;
    let sumN = 0;
    for (const [lk, e] of elig) {
      const [pid, tid] = lk.split("|");
      if (tid === team || pid === player || e < MIN_LEAGUE_ELIG) continue;
      players++;
      sumElig += e;
      sumN += n?.get(lk) ?? 0;
    }
    return players < 2 ? null : { rate: sumN / sumElig, players };
  }
}

/** The team's last lineup and the current pool, from history only. */
export function lastLineupAndPool(history, teamId, event) {
  const mine = history.series.filter((s) => s.games.some((g) => g.players.some((p) => p.team_id === teamId)));
  if (!mine.length) return null;
  const last = mine.reduce((a, s) => (s.endMs > a.endMs ? s : a));
  const lineup = new Set(last.games.flatMap((g) => g.players.filter((p) => p.team_id === teamId).map((p) => p.player_id)));
  const pool = new Set();
  for (const s of history.series) {
    if (s.event !== event) continue;
    for (const g of s.games) pool.add(g.map);
    for (const m of s.vetoes ?? []) pool.add(m);
  }
  return { lastSeriesId: last.id, lineup, pool };
}

// ------------------------------------------------------------------------------------------------------------
// The backtest.

/**
 * @param {{id:string, event:string, startMs:number, endMs:number, vetoes?:string[], games:{game_id:string, map:string, started_at:string, players:object[]}[]}[]} allSeries
 * @returns {{pairs: object[], cands: object[]}}
 */
export function backtest(allSeries) {
  const byStart = [...allSeries].sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : 1));
  const byEnd = [...allSeries].sort((a, b) => a.endMs - b.endMs);
  const history = new History();
  let next = 0;
  const pairs = [];
  const cands = [];
  for (const target of byStart) {
    // Only series that ended before the target started. A future or concurrent match never enters.
    while (next < byEnd.length && byEnd[next].endMs < target.startMs) history.add(byEnd[next++]);
    const teams = new Set(target.games.flatMap((g) => g.players.map((p) => p.team_id)));
    // New-match stats by player|team|agent|map|side.
    const fresh = new Map();
    for (const g of target.games) for (const p of g.players) fresh.set(`${p.player_id}|${p.team_id}|${p.agent}|${g.map}|${p.side}`, p);
    for (const team of teams) {
      const ctx = lastLineupAndPool(history, team, target.event);
      if (!ctx) continue;
      const pair = { series: target.id, team, candidates: 0 };
      pairs.push(pair);
      for (const player of ctx.lineup) {
        for (const pk of history.byPlayer.get(player) ?? []) {
          const [, agent, map, side] = pk.split("|");
          if (!ctx.pool.has(map)) continue;
          const h = history.player.get(pk);
          if (h.elig < LOOSEST.elig) continue;
          for (const [combo, c] of h.combos) {
            const rate = c.n / h.elig;
            if (rate < LOOSEST.rate || c.games.size < LOOSEST.games) continue;
            const ams = `${agent}|${map}|${side}`;
            const f = fresh.get(`${player}|${team}|${agent}|${map}|${side}`);
            const chance = f && f.elig >= MIN_CHANCE_ELIG ? { elig: f.elig, n: f.combos[combo] ?? 0 } : null;
            pair.candidates++;
            const others = history.others(team, player, ams, combo, OTHERS);
            cands.push({
              series: target.id, team, player, agent, map, side, combo,
              w: Number(combo.split("|").at(-1)), others, kind: kindOf(others.games ? others.used / others.games : null, others.games),
              oldRate: rate, oldN: c.n, oldElig: h.elig, oldGames: c.games.size, last: c.last,
              league: history.league(team, player, ams, combo),
              chance: chance && { ...chance, rate: chance.n / chance.elig },
            });
          }
        }
      }
    }
  }
  return { pairs, cands };
}

// ------------------------------------------------------------------------------------------------------------
// Statistics.

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Resample WHOLE series (clusters), not single setups. `rows` need .series and the numeric fields in `fields`. */
export function bootstrap(rows, stat, B = 1000, seed = 1) {
  const bySeries = new Map();
  for (const r of rows) {
    if (!bySeries.has(r.series)) bySeries.set(r.series, []);
    bySeries.get(r.series).push(r);
  }
  const clusters = [...bySeries.values()];
  if (clusters.length < 2) return { lo: null, hi: null };
  const rand = rng(seed);
  const vals = [];
  for (let b = 0; b < B; b++) {
    const sample = [];
    for (let i = 0; i < clusters.length; i++) sample.push(...clusters[Math.floor(rand() * clusters.length)]);
    const v = stat(sample);
    if (v !== null) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  return { lo: vals[Math.floor(0.025 * vals.length)], hi: vals[Math.ceil(0.975 * vals.length) - 1] };
}

const seen = (rows) => (rows.length ? rows.filter((r) => r.chance.n >= 1).length / rows.length : null);
const seen25 = (rows) => (rows.length ? rows.filter((r) => r.chance.rate >= 0.25).length / rows.length : null);
const diff = (rows) => (rows.length ? mean(rows.map((r) => r.chance.rate - r.oldRate)) : null);

export function gridCell(pairs, cands, cell) {
  const ok = (c) => c.oldRate >= cell.rate && c.oldGames >= cell.games && c.oldElig >= cell.elig;
  const per = new Map(pairs.map((p) => [`${p.series}|${p.team}`, 0]));
  for (const c of cands) if (ok(c)) per.set(`${c.series}|${c.team}`, per.get(`${c.series}|${c.team}`) + 1);
  const chances = cands.filter((c) => ok(c) && c.chance);
  return {
    ...cell,
    candidates_per_team_match_median: median([...per.values()]),
    candidates_per_team_match_mean: mean([...per.values()]),
    team_matches: per.size,
    chances: chances.length,
    series_with_chances: new Set(chances.map((c) => c.series)).size,
    seen_again: seen(chances),
    seen_again_ci: bootstrap(chances, seen),
    seen_25pct: seen25(chances),
    seen_25pct_ci: bootstrap(chances, seen25),
    mean_old_rate: mean(chances.map((c) => c.oldRate)),
    mean_new_rate: mean(chances.map((c) => c.chance.rate)),
    mean_new_minus_old: diff(chances),
    mean_new_minus_old_ci: bootstrap(chances, diff),
  };
}

export function fullGrid(pairs, cands) {
  const out = [];
  for (const rate of GRID.rate) for (const games of GRID.games) for (const elig of GRID.elig) out.push(gridCell(pairs, cands, { rate, games, elig }));
  return out;
}

// Window x kind: does a habit that is the player's own come back more often than the same setup is used by other teams' players?
const othersShare = (rows) => {
  const g = rows.reduce((a, r) => a + r.others.games, 0);
  return g ? rows.reduce((a, r) => a + r.others.used, 0) / g : null;
};
const gap25 = (rows) => {
  const a = seen25(rows);
  const b = othersShare(rows);
  return a === null || b === null ? null : a - b;
};

/**
 * @param {object[]} cands backtest candidates (loosest filter)
 * @param {{rate:number, games:number, elig:number}} cell the filter to apply on top
 */
export function windowKindTable(cands, cell) {
  const ok = (c) => c.chance && c.oldRate >= cell.rate && c.oldGames >= cell.games && c.oldElig >= cell.elig;
  const stat = (rows) => ({
    chances: rows.length,
    series: new Set(rows.map((r) => r.series)).size,
    distinct_setups: new Set(rows.map((r) => `${r.player}|${r.agent}|${r.map}|${r.side}|${r.combo}`)).size,
    seen_again: seen(rows),
    player_share_25: seen25(rows),
    player_share_25_ci: bootstrap(rows, seen25),
    others_share: othersShare(rows),
    others_share_ci: bootstrap(rows, othersShare),
    gap: gap25(rows),
    gap_ci: bootstrap(rows, gap25),
    mean_old_rate: mean(rows.map((r) => r.oldRate)),
    mean_new_rate: mean(rows.map((r) => r.chance.rate)),
  });
  const out = {};
  for (const [name, w] of [["setup", SETUP_WINDOW], ["first20", 0]]) {
    const rows = cands.filter((c) => ok(c) && c.w === w);
    out[name] = { all: stat(rows) };
    for (const kind of ["own", "mixed", "unknown", "common"]) out[name][kind] = stat(rows.filter((r) => r.kind === kind));
  }
  return out;
}

const CONTROLLERS = new Set(["omen", "brimstone", "viper", "astra", "harbor", "clove"]);

/** League comparison on the chances of one cell: does the gap separate routine setups from specific habits? */
export function leagueComparison(cands, cell) {
  const ok = (c) => c.oldRate >= cell.rate && c.oldGames >= cell.games && c.oldElig >= cell.elig && c.chance;
  const rows = cands.filter(ok).map((c) => ({ ...c, gap: c.league ? c.oldRate - c.league.rate : null }));
  const bins = [
    ["no comparison (<2 other players)", (r) => r.gap === null],
    ["gap < 0.10 (routine: the league does it too)", (r) => r.gap !== null && r.gap < 0.1],
    ["gap 0.10 to 0.20", (r) => r.gap !== null && r.gap >= 0.1 && r.gap < 0.2],
    ["gap >= 0.20 (distinctive)", (r) => r.gap !== null && r.gap >= 0.2],
  ];
  const stat = (rs) => ({
    chances: rs.length,
    seen_again: seen(rs),
    seen_again_ci: bootstrap(rs, seen),
    seen_25pct: seen25(rs),
    mean_old_rate: mean(rs.map((r) => r.oldRate)),
    mean_new_rate: mean(rs.map((r) => r.chance.rate)),
    mean_league_rate: mean(rs.filter((r) => r.league).map((r) => r.league.rate)),
  });
  const withGap = rows.filter((r) => r.gap !== null);
  const ctrl = withGap.filter((r) => CONTROLLERS.has(r.agent));
  const rest = withGap.filter((r) => !CONTROLLERS.has(r.agent));
  return {
    cell,
    chances: rows.length,
    by_gap: Object.fromEntries(bins.map(([label, f]) => [label, stat(rows.filter(f))])),
    mean_gap_controllers: mean(ctrl.map((r) => r.gap)),
    mean_gap_others: mean(rest.map((r) => r.gap)),
    mean_league_rate_controllers: mean(ctrl.map((r) => r.league.rate)),
    mean_league_rate_others: mean(rest.map((r) => r.league.rate)),
    correlation_gap_vs_league_rate: correlation(withGap.map((r) => r.league.rate), withGap.map((r) => r.gap)),
  };
}

function correlation(x, y) {
  if (x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// ------------------------------------------------------------------------------------------------------------
// IO: per-series cache, workers (at most 6 feeds at a time), main.

if (!isMainThread && workerData?.role === "backtest-worker") {
  parentPort.on("message", async (job) => {
    try {
      const s = await readSeries({ dir: job.dir, seriesId: job.seriesId, feed: job.feed, supplement: job.supplement });
      const games = job.games.map((g) => ({
        game_id: g.game_id,
        map: g.map,
        started_at: g.started_at,
        players: aggregateGame(g, s.rounds, s.casts, job.roster[g.game_id] ?? [], job.callouts[g.map] ?? [], { setupCasts: s.setup }),
      }));
      parentPort.postMessage({ ok: true, seriesId: job.seriesId, result: { v: CACHE_VERSION, games, vetoes: s.vetoes.map(([, , map]) => map), counts: castCounts(s) } });
    } catch (err) {
      parentPort.postMessage({ ok: false, seriesId: job.seriesId, error: String(err?.stack ?? err) });
    }
  });
}

/** Raw cast counts of one series, per ability key: [setup, timed (after the barrier), between rounds]. Counts only. */
function castCounts(s) {
  const byKey = {};
  const bump = (k, i) => ((byKey[k] ??= [0, 0, 0])[i]++);
  for (const c of s.setup) bump(normalizeKey(c[3]), 0);
  for (const c of s.casts) bump(normalizeKey(c[3]), 1);
  for (const [k, n] of Object.entries(s.betweenByKey ?? {})) (byKey[k] ??= [0, 0, 0])[2] += n;
  return { setup: s.setup.length, timed: s.casts.length, first20: s.casts.filter((c) => c[7] < 20).length, between: s.between ?? 0, betweenAfterLast: s.betweenAfterLast ?? 0, byKey };
}

async function loadCallouts(metaDir) {
  const maps = JSON.parse(readFileSync(join(metaDir, "maps.json"), "utf8")); // saved valorant-api.com response: no network
  const out = {};
  for (const m of maps.data) {
    if (!m.callouts) continue;
    out[m.displayName.toLowerCase()] = m.callouts.map((c) => ({
      name: `${c.superRegionName} ${c.regionName}`.replace("Attacker Side", "Attacker").replace("Defender Side", "Defender"),
      x: c.location.x,
      y: c.location.y,
    }));
  }
  return out;
}

async function runJobs(jobs, onDone) {
  const size = Math.max(1, Math.min(6, jobs.length, availableParallelism() - 1));
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, () => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { role: "backtest-worker" } });
      return new Promise((done) => {
        const feed = () => (next >= jobs.length ? (worker.terminate(), done()) : worker.postMessage(jobs[next++]));
        worker.on("message", async (m) => {
          await onDone(m);
          feed();
        });
        feed();
      });
    }),
  );
}

const pct = (x) => (x === null || x === undefined ? "n/a" : `${(100 * x).toFixed(1)}%`);
const ci = (c) => (c.lo === null ? "" : ` [${pct(c.lo)}, ${pct(c.hi)}]`);

async function main() {
  const args = process.argv.slice(2);
  const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const dataDir = resolve(arg("--data", process.env.STL_DATA_DIR));
  const out = resolve(arg("--out"));
  const cacheDir = resolve(arg("--cache", join(out, "cache")));
  const target = arg("--target", null);
  const focusTeam = arg("--team", null);
  const metaDir = arg("--meta-dir", process.env.VALORANT_API_DIR ?? null);
  await mkdir(out, { recursive: true });
  await mkdir(cacheDir, { recursive: true });
  const t0 = Date.now();

  const series = readCsv(join(dataDir, "val", "series.csv")).filter((s) => /^VCT Americas/.test(s.event));
  const seriesById = new Map(series.map((s) => [s.series_id, s]));
  const games = readCsv(join(dataDir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True" && seriesById.has(g.series_id));
  const gameIds = new Set(games.map((g) => g.game_id));
  const rosterRows = readCsv(join(dataDir, "meta", "rosters.csv")).filter((r) => r.title === "val" && gameIds.has(r.game_id));
  const roster = {};
  for (const r of rosterRows) (roster[r.game_id] ??= []).push({ team_id: r.team_id, player_id: r.player_id, character_name: r.character_name });
  const gamesBySeries = new Map();
  for (const g of games) {
    if (!gamesBySeries.has(g.series_id)) gamesBySeries.set(g.series_id, []);
    gamesBySeries.get(g.series_id).push({ game_id: g.game_id, map: g.map, started_at: g.started_at });
  }
  if (!metaDir) throw new Error("--meta-dir (a folder with maps.json) is required");
  const callouts = await loadCallouts(metaDir);

  const cached = new Map();
  const jobs = [];
  for (const [sid, gs] of gamesBySeries) {
    const p = join(cacheDir, `${sid}.json`);
    let c = null;
    if (existsSync(p)) {
      try {
        c = JSON.parse(await readFile(p, "utf8"));
      } catch {
        c = null;
      }
    }
    if (c?.v === CACHE_VERSION) cached.set(sid, c);
    else {
      const sr = seriesById.get(sid);
      jobs.push({ dir: dataDir, seriesId: sid, feed: sr.file, supplement: sr.ability_supplement || null, games: gs, roster: Object.fromEntries(gs.map((g) => [g.game_id, roster[g.game_id] ?? []])), callouts });
    }
  }
  console.log(`${gamesBySeries.size} series, ${cached.size} cached, ${jobs.length} to read (6 at a time)`);
  let done = 0;
  await runJobs(jobs, async (m) => {
    if (!m.ok) throw new Error(`series ${m.seriesId}: ${m.error}`);
    await writeFile(join(cacheDir, `${m.seriesId}.json`), JSON.stringify(m.result));
    cached.set(m.seriesId, m.result);
    if (++done % 20 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length} read (${Math.round((Date.now() - t0) / 1000)} s)`);
  });

  const all = [...gamesBySeries.keys()].map((id) => {
    const c = cached.get(id);
    const starts = c.games.map((g) => Date.parse(g.started_at));
    return { id, event: seriesById.get(id).event, startMs: Math.min(...starts), endMs: Math.max(...starts) + END_BUFFER_MS, vetoes: c.vetoes, games: c.games };
  });
  const { pairs, cands } = backtest(all);
  const results = { series: all.length, team_matches: pairs.length, candidates_loosest: cands.length, grid: fullGrid(pairs, cands), league: {} };
  for (const cell of [{ rate: 0.3, games: 2, elig: 8 }, { rate: 0.4, games: 3, elig: 8 }, { rate: 0.5, games: 4, elig: 12 }]) {
    results.league[`rate>=${cell.rate} games>=${cell.games} elig>=${cell.elig}`] = leagueComparison(cands, cell);
  }
  results.window_kind = { default_filter: windowKindTable(cands, { rate: 0.4, games: 3, elig: 8 }), loosest: windowKindTable(cands, { rate: 0.3, games: 2, elig: 8 }) };
  const total = { setup: 0, timed: 0, between: 0, betweenAfterLast: 0, first20: 0 };
  const byKey = {};
  for (const sid of gamesBySeries.keys()) {
    const k = cached.get(sid).counts;
    if (!k) continue;
    total.setup += k.setup;
    total.timed += k.timed;
    total.first20 += k.first20;
    total.between += k.between;
    total.betweenAfterLast += k.betweenAfterLast ?? 0;
    for (const [key, v] of Object.entries(k.byKey)) {
      const a = (byKey[key] ??= [0, 0, 0]);
      for (let i = 0; i < 3; i++) a[i] += v[i];
    }
  }
  await writeFile(join(out, "setup-counts.json"), JSON.stringify({ note: "raw casts after the supplement's own quality filters (in grid, position known, not gap_exceeded); byKey = [setup, after barrier, between rounds]", series: gamesBySeries.size, total, byKey }, null, 1));
  await writeFile(join(out, "backtest-grid.json"), JSON.stringify(results, null, 1));

  // The chosen match: candidates known BEFORE it, and (separately) what happened.
  if (target && focusTeam) {
    const t = all.find((s) => s.id === target);
    const mine = cands
      .filter((c) => c.series === target && c.team === focusTeam)
      .sort((a, b) => b.oldRate - a.oldRate || b.oldGames - a.oldGames || (a.combo < b.combo ? -1 : 1));
    const shown = mine.slice(0, 15);
    const candidates = shown.map((c) => ({
      player: c.player, agent: c.agent, map: c.map, side: c.side, setup: c.combo, old_rate: c.oldRate, old_rounds: c.oldN, eligible_rounds: c.oldElig,
      games: c.oldGames, league_rate: c.league?.rate ?? null, league_players: c.league?.players ?? 0, last_seen: c.last.slice(0, 10),
    }));
    await writeFile(join(out, "nrg-candidates.json"), JSON.stringify({ target, team: focusTeam, candidates_loosest: mine.length, shown: candidates }, null, 1));
    const outcome = shown.map((src, i) => {
      const c = candidates[i];
      const played = t.games.find((g) => g.map === c.map);
      if (!played) return { ...c, outcome: "map not played" };
      const f = played.players.find((p) => p.player_id === src.player && p.agent === src.agent && p.side === src.side && p.team_id === focusTeam);
      if (!f || f.elig < MIN_CHANCE_ELIG) return { ...c, outcome: f ? `no chance (${f.elig} eligible rounds)` : "no chance (other agent or side)" };
      const n = f.combos[src.combo] ?? 0;
      return { ...c, outcome: n >= 1 ? "appeared" : "did not appear", new_rounds: n, new_eligible: f.elig, new_rate: n / f.elig };
    });
    await writeFile(join(out, "nrg-outcome.json"), JSON.stringify({ OUTCOME: true, target, outcome }, null, 1));
  }
  console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; ${pairs.length} team-matches, ${cands.length} candidates (loosest)`);
  for (const c of results.grid) {
    console.log(`rate>=${c.rate} games>=${c.games} elig>=${c.elig}: cand/match median ${c.candidates_per_team_match_median}, chances ${c.chances} (${c.series_with_chances} series), seen ${pct(c.seen_again)}${ci(c.seen_again_ci)}, >=25% ${pct(c.seen_25pct)}, old ${pct(c.mean_old_rate)} new ${pct(c.mean_new_rate)}`);
  }
}

if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
