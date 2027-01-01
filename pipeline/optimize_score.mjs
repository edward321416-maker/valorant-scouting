// Fits the weights of a player score to win rate, and checks the result on matches the fit never saw.
//
//   node pipeline/optimize_score.mjs --data <folder with game_player_scores.csv> [--out <folder, default --data>]
//
// Score = sum of weight x percentile (weights >= 0, together 1,000). Each step moves the weights to lower the log loss of
// win = logistic(score) on the training series; it stops when the validation series stop improving; the test series are
// used once, at the end. Whole series go to one part, so the ten players of a game are never split.
// win_score = 1,000 x the fitted win probability: players at 700 should have won about 70% of their games.
// win_score_role is the same score after the role adjustment (role_scores.mjs): metrics ranked within the role and agent,
// weights per role. How strong both adjustments are is chosen by 5-fold cross-validation without the test series.
// Writes win_scores.csv and score_optimization.json; refuses a folder inside this repository (rows are GRID-derived).
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInside } from "./paths.mjs";
import { percentiles } from "./player_scores.mjs";
import { readCsv } from "./reminders/io.mjs";
import { groupBias, roleOf, rolePercentiles, ROLES } from "./role_scores.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const per = (k) => (r) => +r[k] / +r.rounds;
const INPUTS = {
  round_win_pct: (r) => +r.round_win_pct,
  kast: (r) => +r.kast,
  acs: (r) => +r.acs,
  dd_per_round: (r) => +r.dd_per_round,
  fk_diff: per("fk_diff"),
  trade_kills: per("trade_kills"),
  assists: per("assists"),
  survival: (r) => +r.survival_pct,
  clutches: (r) => [1, 2, 3, 4, 5].reduce((s, k) => s + +r[`clutch_1v${k}_won`], 0) / +r.rounds,
  objectives: (r) => (+r.plants + +r.defuses) / +r.rounds,
  ability_dmg: (r) => +r.ability_dmg_per_round,
  ability_vs_expected: (r) => +r.ability_dmg_vs_expected,
};
const TRACKER = ["round_win_pct", "kast", "acs", "dd_per_round"];
const PERSONAL = Object.keys(INPUTS).filter((k) => k !== "round_win_pct");
const MODELS = {
  tracker_equal: { keys: TRACKER, fixed: true },
  tracker_fitted: { keys: TRACKER },
  personal3_equal: { keys: TRACKER.slice(1), fixed: true },
  personal3_fitted: { keys: TRACKER.slice(1) },
  personal_ext_fitted: { keys: PERSONAL },
  // Without the two inputs that follow from the round result itself: whoever wins a round has more survivors.
  no_survival_fitted: { keys: PERSONAL.filter((k) => k !== "survival" && k !== "kast") },
};
// Not the best fit, on purpose: with survival allowed the fit gives it more than half of the weight, but survival mostly
// follows from a won round, so that score would describe the result instead of what the player did.
export const FINAL = "no_survival_fitted";

// Role adjustment grid. agentK: how many games an agent needs before its own ranking counts half (Infinity: role only).
// pull: how strongly a role's weights are held to the shared ones (Infinity: the same weights for every role).
const AGENT_K = [Infinity, 800, 200, 50];
const PULL = [Infinity, 0.1, 0.01, 0.001];
const TIE = 1e-4; // log loss differences below this do not justify a stronger adjustment

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
export const logLoss = (p, y) => -p.reduce((s, x, i) => s + Math.log(Math.min(1 - 1e-9, Math.max(1e-9, y[i] ? x : 1 - x))), 0) / p.length;

/** Area under the ROC curve: how often a winner scores above a loser. Ties count half. */
export function auc(score, y) {
  const r = percentiles(score);
  const n = score.length;
  const pos = y.reduce((a, b) => a + b, 0);
  const rankSum = r.reduce((s, x, i) => s + (y[i] ? x * n + 0.5 : 0), 0);
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * (n - pos));
}

/**
 * Projected gradient descent with momentum: theta >= 0, a free intercept.
 * With `start` it begins at those weights, and `pull` (L2) holds them there: how a role departs from the shared weights.
 * @returns {{theta:number[], b:number, trace:{step,train,val,weights}[], steps:number}} the step with the best validation loss
 */
export function fitWeights(X, y, train, val, { fixed = false, rate = 2, maxSteps = 3000, patience = 100, start = null, pull = 0 } = {}) {
  const k = X[0].length;
  let theta = start ? [...start.theta] : Array(k).fill(1);
  let b = start?.b ?? 0;
  const v = Array(k + 1).fill(0);
  const p = (i) => {
    const x = X[i];
    let z = 0;
    for (let j = 0; j < k; j++) z += theta[j] * x[j];
    return sigmoid(b + z);
  };
  const loss = (ids) => {
    let sum = 0;
    for (const i of ids) sum -= Math.log(Math.min(1 - 1e-9, Math.max(1e-9, y[i] ? p(i) : 1 - p(i))));
    return sum / ids.length;
  };
  const share = () => theta.map((t) => Math.round((1000 * t) / (theta.reduce((s, x) => s + x, 0) || 1)));
  const trace = [];
  let best = { val: Infinity };
  for (let step = 0; step <= maxSteps; step++) {
    const lv = loss(val);
    if (step < 10 || step % 10 === 0) trace.push({ step, train: start ? null : loss(train), val: lv, weights: share() });
    if (lv < best.val - 1e-7) best = { val: lv, theta: [...theta], b, step };
    else if (step - best.step > patience) break;
    const g = Array(k).fill(0);
    let gb = 0;
    for (const i of train) {
      const e = p(i) - y[i];
      gb += e;
      for (let j = 0; j < k; j++) g[j] += e * X[i][j];
    }
    const mean = g.reduce((s, x) => s + x, 0) / k; // equal weights: all inputs move together, only the scale is fitted
    for (let j = 0; j < k; j++) {
      v[j] = 0.9 * v[j] - rate * ((fixed ? mean : g[j]) / train.length + (start ? pull * (theta[j] - start.theta[j]) : 0));
      theta[j] = Math.max(0, theta[j] + v[j]);
    }
    v[k] = 0.9 * v[k] - (rate * gb) / train.length;
    b += v[k];
  }
  return { theta: best.theta, b: best.b, steps: best.step, trace };
}

/** Win rate by score band: does a score of 700 win 70%? */
export function winRateTable(score, y, width = 100) {
  const rows = [];
  for (let lo = 0; lo < 1000; lo += width) {
    const ids = score.flatMap((s, i) => (s >= lo && (s < lo + width || (lo + width >= 1000 && s === 1000)) ? [i] : []));
    if (ids.length) rows.push({ from: lo, to: lo + width, n: ids.length, mean_score: Math.round(ids.reduce((s, i) => s + score[i], 0) / ids.length), win_rate: Math.round((1000 * ids.reduce((s, i) => s + y[i], 0)) / ids.length) / 10 });
  }
  return rows;
}
/** Calibration error a perfect score would still show from chance alone, if all rows were independent (so: a lower bound). */
export function calibrationFloor(score, n = 100) {
  let s = 7;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += calibrationError(score, score.map((x) => (rnd() < x / 1000 ? 1 : 0)));
  return sum / n;
}

/** Shared weights first, then each role moves away from them as far as `pull` allows. */
export function fitRoles(X, y, roles, train, val, pull, shared = fitWeights(X, y, train, val)) {
  const fits = {};
  for (const r of ROLES) {
    const mine = (ids) => ids.filter((i) => roles[i] === r);
    fits[r] = pull === Infinity || !mine(train).length || !mine(val).length ? shared : fitWeights(X, y, mine(train), mine(val), { start: shared, pull });
  }
  return { shared, fits, prob: roleProb(X, roles, fits) };
}
const roleProb = (X, roles, fits) => X.map((x, i) => sigmoid(fits[roles[i]].b + x.reduce((s, z, j) => s + z * fits[roles[i]].theta[j], 0)));

/** Mean of several fits: one validation part alone decides when a role stops, which can be at step 0 by chance. */
export const meanFit = (list) => ({ theta: list[0].theta.map((_, j) => list.reduce((s, f) => s + f.theta[j], 0) / list.length), b: list.reduce((s, f) => s + f.b, 0) / list.length });

/** The lowest loss wins, but the weaker adjustment (listed first) is kept when it is within `tie`. */
export const pickSimplest = (list, tie = TIE) => list.find((c) => c.loss <= Math.min(...list.map((x) => x.loss)) + tie);

const calibrationError = (score, y) => winRateTable(score, y).reduce((s, r) => s + r.n * Math.abs(r.mean_score / 10 - r.win_rate), 0) / score.length;

/** Deterministic shuffle of the series into train / val / test = 60 / 20 / 20. */
export function split(ids, seed) {
  let s = seed;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const list = [...new Set(ids)].sort();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return new Map(list.map((id, i) => [id, i < list.length * 0.6 ? "train" : i < list.length * 0.8 ? "val" : "test"]));
}

/** 95% interval of a statistic, drawing whole groups (series) again. */
export function bootstrap(groups, stat, n = 300) {
  const keys = [...groups.values()];
  let s = 11;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const out = Array.from({ length: n }, () => stat(keys.flatMap(() => keys[Math.floor(rnd() * keys.length)]))).sort((a, b) => a - b);
  return [out[Math.floor(n * 0.025)], out[Math.floor(n * 0.975)]];
}

/** Do the players' EARLIER scores (dates before the game) tell who wins the next game? One row per game: score gap and result. */
export function forwardGaps(rows, value, minGames = 3) {
  const past = new Map();
  rows.forEach((r, i) => past.set(r.player_id, [...(past.get(r.player_id) ?? []), [r.date, value[i]]]));
  const games = Map.groupBy(rows, (r) => `${r.series_id}|${r.game_id}`);
  const out = [];
  for (const list of games.values()) {
    const teams = [...Map.groupBy(list, (r) => r.team_id).values()].sort((a, b) => (a[0].team_id < b[0].team_id ? -1 : 1));
    const means = teams.map((t) => t.map((r) => past.get(r.player_id).filter(([d]) => d < r.date).map((x) => x[1])));
    if (teams.length !== 2 || means.flat().some((m) => m.length < minGames)) continue;
    const [a, b] = means.map((t) => t.reduce((s, m) => s + m.reduce((x, z) => x + z, 0) / m.length, 0) / t.length);
    out.push({ series: list[0].series_id, gap: a - b, won: +teams[0][0].won_game });
  }
  return out;
}

async function main() {
  const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  if (!arg("--data")) throw new Error("--data <folder with game_player_scores.csv> is required");
  const out = resolve(arg("--out") ?? arg("--data"));
  if (isInside(out, REPO_ROOT)) throw new Error(`Refusing to write GRID-derived rows inside the repository: ${out}`);
  const rows = readCsv(join(resolve(arg("--data")), "game_player_scores.csv"));
  for (const r of rows) r.series_id ??= r["\uFEFFseries_id"];
  const y = rows.map((r) => +r.won_game);
  const pct = Object.fromEntries(Object.entries(INPUTS).map(([k, f]) => [k, percentiles(rows.map(f)).map((x) => x - 0.5)]));

  const parts = (seed) => {
    const s = split(rows.map((r) => r.series_id), seed);
    const ids = { train: [], val: [], test: [] };
    rows.forEach((r, i) => ids[s.get(r.series_id)].push(i));
    return ids;
  };
  const run = (name, ids) => {
    const { keys, fixed } = MODELS[name];
    const X = rows.map((_, i) => keys.map((k) => pct[k][i]));
    const fit = fitWeights(X, y, ids.train, ids.val, { fixed });
    const total = fit.theta.reduce((s, x) => s + x, 0);
    const prob = X.map((x) => sigmoid(fit.b + x.reduce((s, z, j) => s + z * fit.theta[j], 0)));
    return { keys, fit, prob, X, weights: Object.fromEntries(keys.map((k, j) => [k, Math.round((1000 * fit.theta[j]) / total)])) };
  };

  const ids = parts(1);
  const testY = ids.test.map((i) => y[i]);
  const unseen = new Set([...ids.val, ...ids.test].map((i) => rows[i].series_id));
  const report = { rows: rows.length, series: { train: new Set(ids.train.map((i) => rows[i].series_id)).size, unseen: unseen.size }, models: {}, final: FINAL };
  const forward = (value) => {
    const g = forwardGaps(rows, value).filter((x) => unseen.has(x.series));
    const stat = (l) => auc(l.map((x) => x.gap), l.map((x) => x.won));
    return { games: g.length, auc: stat(g), ci95: bootstrap(Map.groupBy(g, (x) => x.series), stat) };
  };
  const results = {};
  for (const name of Object.keys(MODELS)) {
    const m = (results[name] = run(name, ids));
    const t = ids.test.map((i) => m.prob[i]);
    report.models[name] = {
      weights: m.weights, steps: m.fit.steps,
      test: { log_loss: logLoss(t, testY), auc: auc(t, testY), calibration_error_pp: calibrationError(t.map((x) => x * 1000), testY) },
      next_game: forward(m.prob.map((p) => Math.log(p / (1 - p)))),
    };
  }
  report.next_game_past_round_win_pct = forward(rows.map((r) => +r.round_win_pct));
  // How much do the weights depend on which series were used for fitting?
  const again = [2, 3, 4, 5, 6].map((s) => run(FINAL, parts(s)).weights);
  report.weight_range = Object.fromEntries(MODELS[FINAL].keys.map((k) => [k, [Math.min(...again.map((w) => w[k])), Math.max(...again.map((w) => w[k]))]]));
  const fin = results[FINAL];
  const score = fin.prob.map((p) => Math.round(1000 * p));
  report.trace = fin.fit.trace;
  report.trace_keys = fin.keys;
  report.win_rate_test = winRateTable(ids.test.map((i) => score[i]), testY);
  report.win_rate_all = winRateTable(score, y);
  report.trs_est_win_rate_test = winRateTable(ids.test.map((i) => +rows[i].trs_est), testY);
  report.trs_est_calibration_error_pp = calibrationError(ids.test.map((i) => +rows[i].trs_est), testY);

  // --- role adjustment ---
  const keys = MODELS[FINAL].keys;
  const roles = rows.map((r) => roleOf(r.agent));
  const agents = rows.map((r) => r.agent);
  const inputs = keys.map((k) => rows.map(INPUTS[k]));
  const designs = new Map(AGENT_K.map((k) => {
    const cols = inputs.map((v) => rolePercentiles(v, roles, agents, k));
    return [k, rows.map((_, i) => cols.map((c) => c[i] - 0.5))];
  }));
  const lossOn = (p, l) => logLoss(l.map((i) => p[i]), l.map((i) => y[i]));
  designs.set("none", rows.map((_, i) => keys.map((k) => pct[k][i]))); // no role adjustment, for comparison
  // 5-fold cross-validation over train + val; the test series of that split take no part in the choice or the fit.
  const folds = (p) => {
    const known = [...p.train, ...p.val];
    const fold = new Map([...new Set(known.map((i) => rows[i].series_id))].sort().map((id, i) => [id, i % 5]));
    return [0, 1, 2, 3, 4].map((f) => ({ train: known.filter((i) => fold.get(rows[i].series_id) !== f), val: known.filter((i) => fold.get(rows[i].series_id) === f) }));
  };
  const crossFit = (agentK, pulls, parts5) => {
    const X = designs.get(agentK);
    const shared = parts5.map((p) => fitWeights(X, y, p.train, p.val));
    return pulls.map((pull) => {
      const m = parts5.map((p, f) => fitRoles(X, y, roles, p.train, p.val, pull, shared[f]));
      const fits = Object.fromEntries(ROLES.map((r) => [r, meanFit(m.map((x) => x.fits[r]))]));
      return { agentK, pull, loss: m.reduce((t, x, f) => t + lossOn(x.prob, parts5[f].val), 0) / 5, shared: meanFit(shared), fits, prob: roleProb(X, roles, fits) };
    });
  };
  const five = folds(ids);
  const plain = crossFit("none", [Infinity], five)[0];
  const all = AGENT_K.map((k) => crossFit(k, PULL, five));
  const grid = PULL.flatMap((_, j) => all.map((l) => l[j]));
  const role = pickSimplest(grid);
  const pick = role;
  const norm = (f) => {
    const total = f.theta.reduce((a, b) => a + b, 0);
    return Object.fromEntries(keys.map((k, j) => [k, Math.round((1000 * f.theta[j]) / total)]));
  };
  const roleScore = role.prob.map((p) => Math.round(1000 * p));
  const againRoles = [2, 3, 4, 5, 6].map((seed) => {
    const p = parts(seed);
    const five = folds(p);
    const check = (m) => ({ log_loss: lossOn(m.prob, p.test), calibration_error_pp: calibrationError(p.test.map((i) => 1000 * m.prob[i]), p.test.map((i) => y[i])) });
    const m = crossFit(pick.agentK, [pick.pull], five)[0];
    return { weights: Object.fromEntries(ROLES.map((r) => [r, norm(m.fits[r])])), before: check(crossFit("none", [Infinity], five)[0]), after: check(m) };
  });
  const summary = (value, prob) => {
    const v = ids.test.map((i) => value[i]);
    const at = (l) => l.map((i) => value[i]);
    return {
      log_loss: lossOn(prob, ids.test), auc: auc(v, testY), calibration_error_pp: calibrationError(v, testY), calibration_floor_pp: calibrationFloor(v),
      per_role: Object.fromEntries(ROLES.map((r) => {
        const l = ids.test.filter((i) => roles[i] === r);
        return [r, { n: l.length, auc: auc(at(l), l.map((i) => y[i])), calibration_error_pp: calibrationError(at(l), l.map((i) => y[i])), calibration_floor_pp: calibrationFloor(at(l)) }];
      })),
      bias_role_all: groupBias(value, y, roles), bias_role_test: groupBias(v, testY, ids.test.map((i) => roles[i])),
      bias_agent_all: groupBias(value, y, agents, 200),
      next_game: forward(prob.map((p) => Math.log(p / (1 - p)))),
    };
  };
  const rowLoss = (p, i) => -Math.log(y[i] ? p[i] : 1 - p[i]);
  const gain = ids.test.map((i) => ({ series: rows[i].series_id, d: rowLoss(plain.prob, i) - rowLoss(role.prob, i) }));
  const meanGain = (l) => l.reduce((a, x) => a + x.d, 0) / l.length;
  report.role = {
    chosen: { agentK: String(pick.agentK), pull: String(pick.pull) }, grid: [plain, ...grid].map((g) => ({ agentK: String(g.agentK), pull: String(g.pull), loss: g.loss })),
    weights: { shared: norm(role.shared), ...Object.fromEntries(ROLES.map((r) => [r, norm(role.fits[r])])) },
    weight_range: Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(keys.map((k) => [k, [Math.min(...againRoles.map((a) => a.weights[r][k])), Math.max(...againRoles.map((a) => a.weights[r][k]))]]))])),
    other_splits: againRoles.map(({ before, after }) => ({ before, after })),
    before: summary(score, fin.prob), after: summary(roleScore, role.prob),
    test_loss_gain: { mean: meanGain(gain), ci95: bootstrap(Map.groupBy(gain, (x) => x.series), meanGain) },
    win_rate_test: winRateTable(ids.test.map((i) => roleScore[i]), testY),
    mean_abs_change: roleScore.reduce((a, x, i) => a + Math.abs(x - score[i]), 0) / rows.length,
  };

  await mkdir(out, { recursive: true });
  const cols = ["series_id", "event", "date", "game_id", "game_number", "map", "team", "opponent", "player_id", "player", "agent", "won_game", "trs_est"];
  const design = designs.get(pick.agentK);
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v);
  const part = split(rows.map((r) => r.series_id), 1);
  const csv = rows.map((r, i) => [...cols.map((c) => q(r[c])), score[i], ...fin.keys.map((k) => Math.round((pct[k][i] + 0.5) * fin.weights[k] * 10) / 10), roles[i], roleScore[i], ...keys.map((k, j) => Math.round((design[i][j] + 0.5) * report.role.weights[roles[i]][k] * 10) / 10), part.get(r.series_id)].join(","));
  await writeFile(join(out, "win_scores.csv"), `\uFEFF${[...cols, "win_score", ...fin.keys.map((k) => `pts_${k}`), "role", "win_score_role", ...keys.map((k) => `role_pts_${k}`), "split"].join(",")}\n${csv.join("\n")}\n`);
  await writeFile(join(out, "score_optimization.json"), JSON.stringify(report, null, 1));
  for (const [n, m] of Object.entries(report.models)) console.log(n, JSON.stringify(m.weights), `steps ${m.steps} | test loss ${m.test.log_loss.toFixed(4)} auc ${m.test.auc.toFixed(4)} cal ${m.test.calibration_error_pp.toFixed(1)}pp | next game auc ${m.next_game.auc.toFixed(3)} [${m.next_game.ci95.map((x) => x.toFixed(3))}] n=${m.next_game.games}`);
  console.log("next game, past round win %:", JSON.stringify(report.next_game_past_round_win_pct), "\nweight range", JSON.stringify(report.weight_range), "\ntrs_est as is, cal", report.trs_est_calibration_error_pp.toFixed(1));
  console.table(report.win_rate_test);
  console.table(report.trs_est_win_rate_test);
  for (const t of report.trace.filter((_, i, a) => [0, 1, 3, 5, 9, 12, 15, 20].includes(i) || i === a.length - 1)) console.log(t.step, t.train.toFixed(4), t.val.toFixed(4), t.weights.join("/"));
  const R = report.role;
  console.log("\nROLE", JSON.stringify(R.chosen), "gain", JSON.stringify(R.test_loss_gain), "other splits", JSON.stringify(R.other_splits), "mean change", R.mean_abs_change.toFixed(0));
  console.table(Object.fromEntries(R.grid.map((g) => [`pull ${g.pull} agentK ${g.agentK}`, g.loss.toFixed(5)])));
  console.table(R.weights);
  console.log(JSON.stringify(R.weight_range));
  for (const n of ["before", "after"]) {
    const { bias_role_all, bias_role_test, bias_agent_all, per_role, ...rest } = R[n];
    console.log(n, JSON.stringify(rest));
    console.table(Object.fromEntries(ROLES.map((r) => [r, { ...bias_role_all[r], bias_test: bias_role_test[r].bias, ...per_role[r] }])));
    console.log(Object.entries(bias_agent_all).map(([a, b]) => `${a} ${b.bias}`).join(", "));
  }
  console.table(R.win_rate_test);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
