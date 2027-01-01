// Which plays mattered in a game: pure functions, no file access (build_key_plays.mjs reads the feeds).
//
//  - round win probability: logistic model on players alive, spike, time and the loadout value of the living players.
//    A play is worth the change it made: probability right after the event minus right before it;
//  - weight of the round: how much the map win probability depends on this round at this score (12-12 counts, 12-3 hardly);
//  - a play = everything one player did in one round that raised their team's chance (kills, plant, defuse).
// The killer gets all of the credit for a kill. Flashes, smokes and information are not in the data and get none.

const COMBOS = 36; // attackers alive x defenders alive, 0-5 each
const F = { pre: 0, post: COMBOS, preT: 72, preGap: 84, postT: 96, postTNoAtt: 106, econPre: 116, econPost: 117, postGap: 118, defuse: 128, tooLate: 132, defuseLeft: 133, bias: 134 };
const SIZE = 135;
const FUSE_S = 45;
const DEFUSE_S = 7; // half of it is kept once the checkpoint is reached
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** [index, value] pairs of one state. t: seconds after the barriers dropped. */
export function features(s, t) {
  const cell = s.att * 6 + s.def;
  const gap = (s.att - s.def) / 2;
  const econ = Math.log((s.attLoadout + 500) / (s.defLoadout + 500));
  if (!s.planted) {
    const b = clamp(Math.floor(t / 10), 0, 11);
    return [[F.bias, 1], [F.pre + cell, 1], [F.preT + b, 1], [F.preGap + b, gap], [F.econPre, econ]];
  }
  const base = [[F.bias, 1], [F.post + cell, 1], [F.econPost, econ]];
  if (s.defuser) {
    // Without this a defuse that is about to succeed looks like a gamble against the clock.
    const need = Math.max(0, DEFUSE_S - s.defuseDone - (t - s.defuseFrom));
    if (need > FUSE_S - (t - s.plantedAt)) return [...base, [F.tooLate, 1]];
    return [...base, [F.defuse + Math.min(3, s.att), 1], [F.defuseLeft, need / DEFUSE_S]];
  }
  const b = clamp(Math.floor((t - s.plantedAt) / 5), 0, 9);
  return [...base, [(s.att ? F.postT : F.postTNoAtt) + b, 1], [F.postGap + b, gap]];
}

/** 1 / 0 when the rules already decide the round for / against the attackers, else null. */
export const decided = (s) => (s.done != null ? s.done : s.def === 0 ? 1 : s.att === 0 && !s.planted ? 0 : null);

/** Chance that the attackers win the round. */
export function attackWinProb(w, s, t) {
  const fixed = decided(s);
  return fixed ?? sigmoid(features(s, t).reduce((z, [j, v]) => z + w[j] * v, 0));
}

/**
 * Replays one round. round = {fe, players: [[id, team, side, loadout]], log: [{k, t, a, v?}]}; ends at the "won" event.
 * onTick(state, t, info, alive) every `every` seconds, onEvent(event, before, after, t, info) for kills, revives, plant, defuse (begin, stop, done) and explosion.
 */
export function replay(round, { onTick = () => {}, onEvent = () => {}, every = 5 }) {
  const info = new Map(round.players.map(([id, team, side, loadout]) => [id, { team, att: side === "attacker", loadout }]));
  const alive = new Set(info.keys());
  let s = { planted: false, plantedAt: 0, defuser: null, defuseFrom: 0, defuseDone: 0, done: null };
  const count = () => {
    Object.assign(s, { att: 0, def: 0, attLoadout: 0, defLoadout: 0 });
    for (const id of alive) {
      const p = info.get(id);
      s[p.att ? "att" : "def"]++;
      s[p.att ? "attLoadout" : "defLoadout"] += p.loadout;
    }
  };
  count();
  let next = 0;
  for (const [i, e] of round.log.entries()) {
    const t = (e.t - round.fe) / 1000;
    if (t < 0) continue;
    for (; next < t; next += every) onTick(s, next, info, alive);
    if (e.k === "won") return;
    const before = { ...s };
    if (["kill", "teamkill", "selfkill"].includes(e.k)) {
      if (!alive.delete(e.v)) continue;
      if (s.defuser === e.v) s.defuser = null;
    } else if (e.k === "revive") alive.add(e.v);
    else if (e.k === "plant") Object.assign(s, { planted: true, plantedAt: t });
    else if (e.k === "begin" && s.planted) Object.assign(s, { defuser: e.a, defuseFrom: t });
    else if (e.k === "half") {
      Object.assign(s, { defuseDone: DEFUSE_S / 2, defuseFrom: t });
      continue; // no news: the defuse just goes on
    } else if (e.k === "stop" && s.defuser === e.a) {
      // Killed while defusing: the kill, not the stop, carries the change.
      if (round.log.slice(i + 1, i + 6).some((x) => x.v === e.a && x.t - e.t <= 100)) continue;
      s.defuser = null;
    } else if (e.k === "defuse") s.done = 0;
    else if (e.k === "explode") s.done = 1;
    else continue;
    count();
    onEvent(e, before, { ...s }, t, info, alive);
  }
}

/** Undecided states of a round (every 5 s and after each event) as [features, attackers won]. */
export function samples(round) {
  const out = [];
  const add = (s, t) => decided(s) == null && out.push([features(s, t), round.attackWon]);
  replay(round, { onTick: add, onEvent: (_e, _b, after, t) => add(after, t) });
  return out;
}

/** Logistic regression, AdaGrad, fixed random order. Returns the mean weights of the second half, so the order of the data hardly matters. */
export function fitRoundModel(rounds, passes = 6) {
  const data = rounds.flatMap(samples);
  const w = new Float64Array(SIZE);
  const g2 = new Float64Array(SIZE).fill(1e-6);
  const mean = new Float64Array(SIZE);
  const steps = passes * data.length;
  const every = Math.max(1, Math.floor(steps / 2000));
  let kept = 0;
  let seed = 3;
  for (let k = 0; k < steps; k++) {
    seed = (seed * 48271) % 2147483647;
    const [x, y] = data[Math.floor((seed / 2147483647) * data.length)];
    const err = sigmoid(x.reduce((z, [j, v]) => z + w[j] * v, 0)) - y;
    for (const [j, v] of x) {
      const g = err * v + 1e-6 * w[j];
      g2[j] += g * g;
      w[j] -= (0.1 * g) / Math.sqrt(g2[j]);
    }
    if (k >= steps / 2 && k % every === 0) {
      kept++;
      for (let j = 0; j < SIZE; j++) mean[j] += (w[j] - mean[j]) / kept;
    }
  }
  return mean;
}

const memo = new Map();
/** Chance to win the map from a score when every round is 50:50. First to 13, two rounds ahead from 12-12 on. */
export function mapWinProb(a, b) {
  if (a >= 12 && b >= 12) return { 2: 1, 1: 0.75, 0: 0.5, "-1": 0.25, "-2": 0 }[clamp(a - b, -2, 2)];
  if (a >= 13 || b >= 13) return a > b ? 1 : 0;
  const k = a * 100 + b;
  if (!memo.has(k)) memo.set(k, (mapWinProb(a + 1, b) + mapWinProb(a, b + 1)) / 2);
  return memo.get(k);
}
export const roundWeight = (a, b) => mapWinProb(a + 1, b) - mapWinProb(a, b + 1);

/** Every play of one round. `score`: [own, enemy] rounds before it, by team id. round value: summed chance gains (1 = a whole round). */
export function roundPlays(w, round, weight) {
  const plays = new Map();
  const alone = new Map(); // player -> enemies alive when they became the last one of their team
  let kills = 0;
  let begun = null; // gain from starting the defuse, paid only when that same attempt succeeds (taps earn nothing)
  replay(round, {
    onEvent: (e, before, after, t, info, alive) => {
      for (const att of [true, false]) {
        const [own, enemy] = att ? [after.att, after.def] : [after.def, after.att];
        const last = own === 1 && enemy > 0 && [...alive].find((id) => info.get(id).att === att);
        if (last && !alone.has(last)) alone.set(last, enemy);
      }
      const first = e.k === "kill" && kills++ === 0;
      const { att, team } = info.get(e.a) ?? {};
      let gain = (attackWinProb(w, after, t) - attackWinProb(w, before, t)) * (att ? 1 : -1);
      if (e.k === "begin") begun = { player: e.a, gain };
      else if (!after.defuser && e.k !== "defuse") begun = null;
      if (!["kill", "plant", "defuse"].includes(e.k)) return;
      if (e.k === "defuse" && begun?.player === e.a) gain += begun.gain;
      if (!plays.has(e.a)) plays.set(e.a, { player: e.a, team, value: 0, events: [] });
      const p = plays.get(e.a);
      p.value += Math.max(0, gain);
      p.events.push({ k: e.k, t, first, victim: e.v, weapon: e.w, gain, own: att ? before.att : before.def, enemy: att ? before.def : before.att });
    },
  });
  return [...plays.values()].map((p) => ({ ...p, impact: p.value * weight, won: p.team === round.winner, clutch: p.team === round.winner ? (alone.get(p.player) ?? 0) : 0 }));
}

/** One grade instead of a second number. value 1 = the gains add up to a whole round. */
export const grade = (value) => (value >= 0.8 ? "결정적" : value >= 0.4 ? "큼" : "보통");

/** One type per play, the most telling one. */
export function playType(p) {
  const n = p.events.filter((e) => e.k === "kill").length;
  const has = (k) => p.events.some((e) => e.k === k);
  if (p.clutch) return "클러치";
  if (n >= 3) return "멀티킬";
  if (has("defuse")) return "해체";
  if (p.events[0].first) return "첫 킬";
  return has("plant") ? "설치" : "킬";
}

/** "2대2에서 2킬 → 해체" */
export function describe(p) {
  const steps = [];
  for (const e of p.events) {
    if (e.k === "kill" && steps.at(-1)?.k === "kill") steps.at(-1).n++;
    else steps.push({ k: e.k, n: 1 });
  }
  const text = steps.map((s) => (s.k === "kill" ? `${s.n}킬` : s.k === "plant" ? "설치" : "해체")).join(" → ");
  if (p.clutch) return `1대${p.clutch} 클러치 (${text})`;
  const e = p.events[0];
  if (!e.enemy) return `적 전멸 후 ${text}`;
  return e.first ? `첫 킬${p.events.length > 1 ? ` 포함 ${text}` : ""}` : `${e.own}대${e.enemy}에서 ${text}`;
}

/**
 * The short list of one game: what won it (the winner's plays in rounds it won) and the best of the rest (the loser's
 * plays, and plays in lost rounds). share: part of all play impact in the game, in percent.
 */
export function pickPlays(plays, winner, { main = 5, rest = 2 } = {}) {
  const total = plays.reduce((s, p) => s + p.impact, 0);
  const sorted = plays.map((p) => ({ ...p, share: total ? (100 * p.impact) / total : 0 })).sort((a, b) => b.impact - a.impact);
  const made = (p) => p.team === winner && p.won;
  return { won_it: sorted.filter(made).slice(0, main), rest: sorted.filter((p) => !made(p)).slice(0, rest) };
}
