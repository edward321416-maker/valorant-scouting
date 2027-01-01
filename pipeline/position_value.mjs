// What a player's position is worth: pure functions, no file access (build_position_scores.mjs reads the caches).
//
//   logit of the chance that the attackers win = situation + attackers' position values - defenders' position values
//
//  - situation: players alive, spike, time, loadout, defuse (features() in key_plays.mjs);
//  - position value: a sum of weights for eight things read off the ten positions (FAMILIES), minus the average of the same
//    side, stage of the round and players alive on both teams. 0 = where players usually stand in that situation, so the
//    numbers advantage that kills create cannot leak into the position part;
//  - fights: when someone goes down (or the spike is planted or defused) the situation chance jumps. That jump is credited by
//    where everybody stood, never by the kill feed: distance to the victim, who was closest, could a teammate have traded
//    (EVENTS). Who fired and how much damage it did is not used;
//  - a value counts p x (1 - p) at each moment (p = chance from the situation alone): that turns it into win probability, and
//    a position in a round that is already decided counts hardly anything (a defender who saves is not "badly placed").
// Distances are walking distances on a graph of the squares players were really seen moving between, so walls count.
// fitPosition() is one objective with up to three goals, minimised with L-BFGS: no learning rate, no random order.
import { attackWinProb, decided, features, replay } from "./key_plays.mjs";

export const FAMILIES = ["teammate", "enemy", "numbers", "objective", "crossfire", "flanked", "arrival", "control"];
const K = FAMILIES.length;
const BINS = 8;
const STAGES = 7; // before the plant 0-20 s, 20-45 s, 45-75 s, later; after it 0-12 s, 12-28 s, later
const BLOCK = K * BINS; // weights of one side and stage
export const POSITION_WEIGHTS = 2 * STAGES * BLOCK;
export const EVENTS = ["enemy_down_closest", "enemy_down", "mate_down", "self_down", "objective"];
export const WEIGHTS = POSITION_WEIGHTS + 2 * EVENTS.length * BINS;
const GROUPS = 2 * STAGES * 36; // side, stage, own players alive, enemies alive
const BASE = 5; // most situation features one state can have
const BASE_SIZE = 135;
export const TICK_S = 3;
const HALF_MAP = 200; // metres; every map fits in +-200 m
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const safeLog = (x) => Math.log(Math.max(1e-12, x));
const bin = (x, edges) => {
  let i = 0;
  while (i < edges.length && x >= edges[i]) i++;
  return i;
};
export const weightName = (j) =>
  j >= POSITION_WEIGHTS
    ? { side: j - POSITION_WEIGHTS < EVENTS.length * BINS ? "attacker" : "defender", family: EVENTS[Math.floor((j - POSITION_WEIGHTS) / BINS) % EVENTS.length], bin: j % BINS }
    : { side: j < STAGES * BLOCK ? "attacker" : "defender", stage: Math.floor(j / BLOCK) % STAGES, family: FAMILIES[Math.floor((j % BLOCK) / BINS)], bin: j % BINS };

/** Bomb sites of a map from where the spike was planted: clusters of plants, the biggest first. */
export function findSites(plants, radius = 250, minShare = 0.05) {
  const centres = [];
  for (const p of plants) {
    const i = centres.findIndex((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) < radius);
    if (i < 0) centres.push([...p, 1]);
    else {
      const c = centres[i];
      c[2]++;
      c[0] += (p[0] - c[0]) / c[2];
      c[1] += (p[1] - c[1]) / c[2];
    }
  }
  const groups = centres.filter((c) => c[2] >= minShare * plants.length).sort((a, b) => b[2] - a[2]);
  return groups.slice(0, 3).map(([x, y]) => [x, y]);
}

/** Last known position of a track [t, x, y, ...] at t (0.1 s). Null before the first point. */
export function positionAt(track, t) {
  let lo = 0;
  let hi = track.length / 3;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid * 3] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo ? [track[lo * 3 - 2], track[lo * 3 - 1]] : null;
}

const NODE = 50; // 5 m squares
const NODES = 80; // per axis, +-200 m
const nodeOf = (x, y) => clamp(Math.floor((x / 10 + HALF_MAP) / (NODE / 10)), 0, NODES - 1) * NODES + clamp(Math.floor((y / 10 + HALF_MAP) / (NODE / 10)), 0, NODES - 1);

/**
 * Walking distances of one map, learnt from the tracks: squares are joined when players were seen going from one to the
 * other at running speed at least `minSeen` times (teleports and long gaps are left out).
 * @returns {{at:Int16Array, size:number, dist:Float32Array}} at[square] = node; dist[a * size + b] in 10 cm steps, Infinity when never connected
 */
export function buildGraph(tracks, minSeen = 3) {
  const seen = new Map();
  for (const t of tracks)
    for (let i = 3; i < t.length; i += 3) {
      const dt = (t[i] - t[i - 3]) / 10;
      const d = Math.hypot(t[i + 1] - t[i - 2], t[i + 2] - t[i - 1]);
      if (dt > 2.5 || d > 75 * dt + 10 || d > 160) continue; // running is about 6.75 m/s; keep single short steps
      const [a, b] = [nodeOf(t[i - 2], t[i - 1]), nodeOf(t[i + 1], t[i + 2])].sort((x, y) => x - y);
      const k = a * 10000 + b;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  const at = new Int16Array(NODES * NODES).fill(-1);
  const cells = [];
  const edges = [];
  for (const [k, n] of seen) {
    if (n < minSeen) continue;
    const [a, b] = [Math.floor(k / 10000), k % 10000];
    for (const c of [a, b]) if (at[c] < 0) at[c] = cells.push(c) - 1;
    if (a !== b) edges.push([at[a], at[b], NODE * Math.hypot(Math.floor(a / NODES) - Math.floor(b / NODES), (a % NODES) - (b % NODES))]);
  }
  const size = cells.length;
  const dist = new Float32Array(size * size).fill(Infinity);
  for (let i = 0; i < size; i++) dist[i * size + i] = 0;
  for (const [a, b, d] of edges) dist[a * size + b] = dist[b * size + a] = d;
  for (let k = 0; k < size; k++)
    for (let i = 0; i < size; i++) {
      const ik = dist[i * size + k];
      if (ik === Infinity) continue;
      for (let j = 0; j < size; j++) if (ik + dist[k * size + j] < dist[i * size + j]) dist[i * size + j] = ik + dist[k * size + j];
    }
  // Squares nobody was seen crossing take the node of the nearest known square.
  for (let c = 0; c < at.length; c++) {
    if (at[c] >= 0) continue;
    let best = Infinity;
    cells.forEach((k, i) => {
      const d = Math.hypot(Math.floor(k / NODES) - Math.floor(c / NODES), (k % NODES) - (c % NODES));
      if (d < best) [best, at[c]] = [d, i];
    });
  }
  return { at, size, dist };
}
/** Walking distance between two positions; never shorter than the straight line. */
export function walk(graph, a, b) {
  const line = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const d = graph.dist[graph.at[nodeOf(...a)] * graph.size + graph.at[nodeOf(...b)]];
  return d === Infinity ? 1.5 * line : Math.max(line, d);
}
/** Share of the map each player reaches before all others. pos: positions or null. Every second node is enough. */
export function control(graph, pos) {
  const { size, dist } = graph;
  const rows = pos.map((p) => (p ? graph.at[nodeOf(...p)] * size : -1));
  const own = Array(pos.length).fill(0);
  let n = 0;
  for (let c = 0; c < size; c += 2) {
    let best = Infinity;
    let who = -1;
    for (let i = 0; i < rows.length; i++) if (rows[i] >= 0 && dist[rows[i] + c] < best) [best, who] = [dist[rows[i] + c], i];
    if (who >= 0) {
      own[who]++;
      n++;
    }
  }
  return own.map((x) => (n ? x / n : 0));
}

const wide = (a, b, from) => {
  const [ax, ay, bx, by] = [a[0] - from[0], a[1] - from[1], b[0] - from[0], b[1] - from[1]];
  return (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1) < 0.64; // more than 50 degrees apart
};

/**
 * Formation bins (0-7) of one player. own / enemies: positions of the other living players; target: spike or nearest site;
 * dist(a, b): walking distance; share: control() of this player.
 */
export function formation(me, own, enemies, target, dist, share) {
  const mates = own.map((p) => dist(me, p));
  const foes = enemies.map((p) => dist(me, p));
  const close = Math.min(...foes);
  const foe = enemies[foes.indexOf(close)];
  let cross = 0;
  if (close < 400) {
    const near = own.filter((p) => dist(p, foe) < 400);
    cross = !near.length ? 1 : near.some((p) => wide(me, p, foe)) ? 3 : 2;
  }
  const around = enemies.filter((_, i) => foes[i] < 400);
  const flanked = around.length < 2 ? 0 : around.some((a, i) => around.slice(i + 1).some((b) => wide(a, b, me))) ? 2 : 1;
  const mine = target ? dist(me, target) : 1e9;
  const lead = target ? Math.min(...enemies.map((p) => dist(p, target))) - mine : 0;
  return [
    own.length ? bin(Math.min(...mates), [50, 100, 180, 280, 420, 650]) : 7,
    bin(close, [80, 150, 230, 330, 450, 600, 800]),
    clamp(1 + mates.filter((x) => x < 300).length - foes.filter((x) => x < 300).length, -3, 4) + 3,
    bin(mine, [80, 150, 230, 330, 450, 600, 800]),
    cross,
    flanked,
    bin(lead, [-400, -200, -100, 0, 100, 200, 400]),
    bin(share, [0.02, 0.05, 0.08, 0.12, 0.17, 0.25, 0.4]),
  ];
}

/**
 * All undecided states of the rounds, one every TICK_S seconds, in flat arrays.
 * round = replay() round + {map, tracks: Map(player id -> track)}. Slots 0-4 are the attackers, 5-9 the defenders.
 * bins[(state * 10 + slot) * K + family]; group[state * 10 + slot] = situation group, -1 when dead.
 */
export function buildStates(rounds, sites, graphs) {
  let cap = Math.max(16, rounds.length * 30);
  const S = { n: 0, bins: new Uint8Array(cap * 10 * K), group: new Int16Array(cap * 10).fill(-1), baseI: new Uint8Array(cap * BASE).fill(255), baseV: new Float32Array(cap * BASE), y: new Uint8Array(cap), roundOf: new Int32Array(cap), time: new Uint8Array(cap), slots: [] };
  const per = { bins: 10 * K, group: 10, baseI: BASE, baseV: BASE, y: 1, roundOf: 1, time: 1 };
  const resize = (size) => {
    for (const [k, m] of Object.entries(per)) {
      const old = S[k];
      S[k] = new old.constructor(size * m);
      if (k === "group") S[k].fill(-1);
      if (k === "baseI") S[k].fill(255);
      S[k].set(old.length > S[k].length ? old.subarray(0, S[k].length) : old);
    }
    cap = size;
  };
  rounds.forEach((r, ri) => {
    const order = [...r.players].sort((a, b) => (a[2] === "attacker" ? 0 : 1) - (b[2] === "attacker" ? 0 : 1)).map((p) => p[0]);
    S.slots.push(order);
    const graph = graphs[r.map];
    const dist = (a, b) => walk(graph, a, b);
    let spike = null;
    replay(r, {
      every: TICK_S,
      onEvent: (e, _b, _a, t) => {
        if (e.k === "plant") spike = positionAt(r.tracks.get(e.a) ?? [], t * 10);
      },
      onTick: (s, t, _info, alive) => {
        if (decided(s) != null) return;
        const pos = order.map((id) => (alive.has(id) ? positionAt(r.tracks.get(id) ?? [], t * 10) : null));
        if (order.some((id, i) => alive.has(id) && !pos[i])) return; // someone's position is not known yet
        if (S.n === cap) resize(Math.ceil(cap * 1.3));
        const n = S.n++;
        const stage = s.planted ? 4 + bin(t - s.plantedAt, [12, 28]) : bin(t, [20, 45, 75]);
        features(s, t).forEach(([j, v], i) => {
          S.baseI[n * BASE + i] = j;
          S.baseV[n * BASE + i] = v;
        });
        S.y[n] = r.attackWon;
        S.roundOf[n] = ri;
        S.time[n] = Math.min(255, t);
        const share = control(graph, pos);
        pos.forEach((p, i) => {
          if (!p) return;
          const side = i < 5 ? 0 : 1;
          const own = pos.slice(side * 5, side * 5 + 5).filter((q) => q && q !== p);
          const enemies = pos.slice(5 - side * 5, 10 - side * 5).filter(Boolean);
          S.group[n * 10 + i] = ((side * STAGES + stage) * 6 + own.length + 1) * 6 + enemies.length;
          S.bins.set(formation(p, own, enemies, s.planted ? spike : nearest(sites[r.map], p).p, dist, share[i]), (n * 10 + i) * K);
        });
      },
    });
  });
  resize(S.n);
  return S;
}
function nearest(sites, p) {
  let best = { i: 0, p: null, d: Infinity };
  (sites ?? []).forEach((s, i) => {
    const d = Math.hypot(s[0] - p[0], s[1] - p[1]);
    if (d < best.d) best = { i, p: s, d };
  });
  return best;
}


const blockOf = (group) => Math.floor(group / 36) * BLOCK;

/** How often each bin occurs per situation group, over the given states: what "average position" means. */
export function groupMeans(S, states) {
  const mu = new Float64Array(GROUPS * BLOCK);
  const count = new Float64Array(GROUPS);
  for (const n of states)
    for (let i = 0; i < 10; i++) {
      const g = S.group[n * 10 + i];
      if (g < 0) continue;
      count[g]++;
      for (let k = 0; k < K; k++) mu[g * BLOCK + k * BINS + S.bins[(n * 10 + i) * K + k]]++;
    }
  for (let g = 0; g < GROUPS; g++) if (count[g]) for (let j = 0; j < BLOCK; j++) mu[g * BLOCK + j] /= count[g];
  return mu;
}
/** The average value of every group under weights w: subtracted from each position. */
function groupOffsets(mu, w) {
  const c = new Float64Array(GROUPS);
  for (let g = 0; g < GROUPS; g++) for (let j = 0, at = blockOf(g); j < BLOCK; j++) c[g] += mu[g * BLOCK + j] * w[at + j];
  return c;
}
const slotValue = (S, w, offset, n, i) => {
  const g = S.group[n * 10 + i];
  if (g < 0) return 0;
  const at = blockOf(g);
  let z = -offset[g];
  for (let k = 0; k < K; k++) z += w[at + k * BINS + S.bins[(n * 10 + i) * K + k]];
  return z;
};
const baseLogit = (S, base, n) => {
  let z = 0;
  for (let i = n * BASE; i < (n + 1) * BASE && S.baseI[i] !== 255; i++) z += base[S.baseI[i]] * S.baseV[i];
  return z;
};

/** Reads values off a fitted model {base, w, mu}. */
export function reader(S, model) {
  const offset = groupOffsets(model.mu, model.w);
  return {
    situation: (n) => sigmoid(baseLogit(S, model.base, n)),
    /** logit value of one player's position for their own team; 0 when dead */
    value: (n, slot) => slotValue(S, model.w, offset, n, slot),
    prob: (n) => {
      let z = baseLogit(S, model.base, n);
      for (let i = 0; i < 10; i++) z += (i < 5 ? 1 : -1) * slotValue(S, model.w, offset, n, i);
      return sigmoid(z);
    },
  };
}

/**
 * One dense row per player and key (a game): mean over the player's living states of p(1-p) x (bins - group average).
 * row . w = average win probability the player's position was worth. situation: base weights that give p; fixed, so rows are too.
 */
export function playerRows(S, situation, mu, keyOf) {
  const rows = new Map();
  for (let n = 0; n < S.n; n++) {
    const key = keyOf(S.roundOf[n]);
    if (key == null) continue;
    const p = sigmoid(baseLogit(S, situation, n));
    for (let i = 0; i < 10; i++) {
      const g = S.group[n * 10 + i];
      if (g < 0) continue;
      const id = `${key}|${S.slots[S.roundOf[n]][i]}`;
      let row = rows.get(id);
      if (!row) rows.set(id, (row = { n: 0, x: new Float32Array(WEIGHTS), groups: new Map() }));
      row.n++;
      row.groups.set(g, (row.groups.get(g) ?? 0) + p * (1 - p));
      const at = blockOf(g);
      for (let k = 0; k < K; k++) row.x[at + k * BINS + S.bins[(n * 10 + i) * K + k]] += p * (1 - p);
    }
  }
  for (const row of rows.values()) {
    for (const [g, c] of row.groups) for (let j = 0, at = blockOf(g); j < BLOCK; j++) row.x[at + j] -= c * mu[g * BLOCK + j];
    for (let j = 0; j < WEIGHTS; j++) row.x[j] /= row.n;
    delete row.groups;
  }
  return rows;
}
const EVENT_EDGES = [50, 100, 160, 230, 330, 450, 650]; // walking distance, 10 cm steps
/**
 * Fights per player and key: Map(id -> {n: rounds, x: weights-long row}); x sums the jump of the situation chance (>= 0) over the
 * events, filed under how the player stood to it, divided by rounds. Added to playerRows() by addFights().
 */
export function fightRows(rounds, graphs, situation, keyOf) {
  const rows = new Map();
  rounds.forEach((r, ri) => {
    const key = keyOf(ri);
    if (key == null) return;
    const rowOf = (id) => {
      const k = `${key}|${id}`;
      if (!rows.has(k)) rows.set(k, { n: 0, x: new Float32Array(WEIGHTS) });
      return rows.get(k);
    };
    for (const [id] of r.players) rowOf(id).n++;
    const dist = (a, b) => walk(graphs[r.map], a, b);
    replay(r, {
      onEvent: (e, before, after, t, info, alive) => {
        const jump = Math.abs(attackWinProb(situation, after, t) - attackWinProb(situation, before, t));
        const at = (id) => positionAt(r.tracks.get(id) ?? [], t * 10);
        const add = (id, family, d) => {
          rowOf(id).x[POSITION_WEIGHTS + ((info.get(id).att ? 0 : 1) * EVENTS.length + EVENTS.indexOf(family)) * BINS + bin(d, EVENT_EDGES)] += jump;
        };
        const down = e.k === "kill" || e.k === "teamkill" || e.k === "selfkill";
        if (!down && e.k !== "plant" && e.k !== "defuse") return;
        const who = down ? e.v : e.a;
        const spot = at(who);
        if (!spot || !info.has(who)) return;
        const near = [...alive].filter((id) => id !== who).map((id) => ({ id, own: info.get(id).att === info.get(who).att, p: at(id) })).filter((x) => x.p).map((x) => ({ ...x, d: dist(x.p, spot) })).sort((a, b) => a.d - b.d);
        if (!down) {
          add(who, "objective", 0);
          for (const x of near) if (x.own) add(x.id, "objective", Math.max(50, x.d));
          return;
        }
        add(who, "self_down", near.find((x) => x.own)?.d ?? 1e9);
        const closest = near.find((x) => !x.own);
        for (const x of near) add(x.id, x.own ? "mate_down" : x === closest ? "enemy_down_closest" : "enemy_down", x.d);
      },
    });
  });
  for (const row of rows.values()) for (let j = POSITION_WEIGHTS; j < WEIGHTS; j++) row.x[j] /= row.n;
  return rows;
}
/** playerRows() and fightRows() as one row per player and key. */
export function addFights(rows, fights) {
  for (const [k, row] of rows) {
    const f = fights.get(k);
    if (f) for (let j = POSITION_WEIGHTS; j < WEIGHTS; j++) row.x[j] = f.x[j];
  }
  return rows;
}
export const dot = (x, w) => {
  let z = 0;
  for (let j = 0; j < x.length; j++) z += x[j] * w[j];
  return z;
};
/** Own players' mean row minus the enemies' mean row. */
export function gapRow(own, enemy) {
  const x = new Float32Array(WEIGHTS);
  for (const [list, sign] of [[own, 1], [enemy, -1]]) for (const r of list) for (let j = 0; j < WEIGHTS; j++) x[j] += (sign * r.x[j]) / list.length;
  return x;
}

/** Minimises f(x, grad) -> value with L-BFGS (memory 8) and backtracking. Calls onStep(x, value, step) after every step. */
export function lbfgs(f, x0, { maxSteps = 60, tol = 1e-6, onStep = () => {} } = {}) {
  let x = Float64Array.from(x0);
  let g = new Float64Array(x.length);
  let fx = f(x, g);
  const mem = [];
  for (let step = 1; step <= maxSteps; step++) {
    const d = g.map((v) => -v);
    const alpha = [];
    for (let m = mem.length - 1; m >= 0; m--) {
      alpha[m] = mem[m].rho * dot(mem[m].s, d);
      for (let j = 0; j < d.length; j++) d[j] -= alpha[m] * mem[m].y[j];
    }
    const last = mem.at(-1);
    const scale = last ? 1 / (last.rho * dot(last.y, last.y)) : 1 / Math.max(1, Math.sqrt(dot(g, g)));
    for (let j = 0; j < d.length; j++) d[j] *= scale;
    mem.forEach((q, m) => {
      const b = q.rho * dot(q.y, d);
      for (let j = 0; j < d.length; j++) d[j] += (alpha[m] - b) * q.s[j];
    });
    const slope = dot(g, d);
    if (slope > -1e-14) break;
    let t = 1;
    let next;
    let fn;
    const gn = new Float64Array(x.length);
    for (let k = 0; ; k++) {
      next = x.map((v, j) => v + t * d[j]);
      fn = f(next, gn.fill(0));
      if (fn <= fx + 1e-4 * t * slope) break;
      if (k === 20) return x;
      t /= 2;
    }
    const s = next.map((v, j) => v - x[j]);
    const y = gn.map((v, j) => v - g[j]);
    const sy = dot(s, y);
    if (sy > 1e-12) mem.push({ s, y, rho: 1 / sy });
    if (mem.length > 8) mem.shift();
    const gain = fx - fn;
    [x, g, fx] = [next, gn, fn];
    onStep(x, fx, step);
    if (gain < tol * Math.max(1e-3, Math.abs(fx))) break;
  }
  return x;
}

/**
 * Fits the position weights (and the situation weights when `round` > 0) to
 *     round x (log loss of who won the round, over `states`)
 *   + agree x (log loss against the players' existing scores: rows {x, target}, players)
 *   + game  x (log loss of who won the game from the value gap of the teams: rows {x, target}, games)
 *   + ridge x |w - start|^2 / 2.
 * use(j) = false keeps weight j where it started. Step 1 = agree only; step 2 = all three, starting at (and held to) step 1.
 */
export function fitPosition(S, options) {
  const { f, x0, unpack } = objective(S, options);
  const { maxSteps = 60, onStep } = options;
  return unpack(lbfgs(f, x0, { maxSteps, onStep: onStep && ((x, v, step) => onStep(unpack(x), v, step)) }));
}
/** The objective of fitPosition(): f(x, grad) -> value, its start x0 and unpack(x) -> model. */
export function objective(S, { states = [], players = [], games = [], mu, start, round = 0, agree = 0, game = 0, ridge = 0, use = null }) {
  const W = WEIGHTS;
  const [iB, iS, iG] = [W + BASE_SIZE, W + BASE_SIZE + 1, W + BASE_SIZE + 2]; // agree intercept and scale, game scale
  const x0 = new Float64Array(W + BASE_SIZE + 3);
  x0.set(start.w);
  x0.set(start.base, W);
  x0.set([start.b ?? 0, start.scale ?? 10, start.gameScale ?? 100], iB);
  const errOf = new Float64Array(GROUPS);
  const f = (x, grad) => {
    let total = 0;
    if (round) {
      const offset = groupOffsets(mu, x);
      errOf.fill(0);
      const c = round / states.length;
      const base = x.subarray(W, W + BASE_SIZE);
      for (const n of states) {
        let z = baseLogit(S, base, n);
        for (let i = 0; i < 10; i++) z += (i < 5 ? 1 : -1) * slotValue(S, x, offset, n, i);
        const p = sigmoid(z);
        total -= c * safeLog(S.y[n] ? p : 1 - p);
        const e = c * (p - S.y[n]);
        for (let i = n * BASE; i < (n + 1) * BASE && S.baseI[i] !== 255; i++) grad[W + S.baseI[i]] += e * S.baseV[i];
        for (let i = 0; i < 10; i++) {
          const g = S.group[n * 10 + i];
          if (g < 0) continue;
          const se = i < 5 ? e : -e;
          errOf[g] += se;
          const at = blockOf(g);
          for (let k = 0; k < K; k++) grad[at + k * BINS + S.bins[(n * 10 + i) * K + k]] += se;
        }
      }
      for (let g = 0; g < GROUPS; g++) if (errOf[g]) for (let j = 0, at = blockOf(g); j < BLOCK; j++) grad[at + j] -= errOf[g] * mu[g * BLOCK + j];
    }
    for (const [rows, weight, bias, scale] of [[players, agree, iB, iS], [games, game, -1, iG]]) {
      if (!weight) continue;
      const c = weight / rows.length;
      for (const r of rows) {
        const v = dot(r.x, x);
        const p = sigmoid((bias < 0 ? 0 : x[bias]) + x[scale] * v);
        total -= c * (r.target * safeLog(p) + (1 - r.target) * safeLog(1 - p));
        const e = c * (p - r.target);
        if (bias >= 0) grad[bias] += e;
        if (round) grad[scale] += e * v; // alone, the size of w and the scale say the same thing
        for (let j = 0; j < W; j++) grad[j] += e * x[scale] * r.x[j];
      }
    }
    for (let j = 0; j < W; j++) {
      const d = x[j] - start.w[j];
      total += (ridge / 2) * d * d;
      grad[j] += ridge * d;
      if (use && !use(j)) grad[j] = 0;
    }
    return total;
  };
  const unpack = (x) => ({ w: x.slice(0, W), base: x.slice(W, W + BASE_SIZE), b: x[iB], scale: x[iS], gameScale: x[iG], mu });
  return { f, x0, unpack };
}
