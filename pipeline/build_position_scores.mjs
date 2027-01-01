// Win contribution of every player read from the ten positions over time, matched first to the existing score, then to results.
//
//   node --max-old-space-size=6000 pipeline/build_position_scores.mjs --data <folder with win_scores.csv> [--out <folder, default --data>]
//
// Step 1 fits the weights to the existing score (win_score_role); step 2 starts there and fits who won the rounds and games,
// still held to the old score as strongly as the validation series allow. Rules: position_value.mjs.
// Every game is scored by a model that never saw its series (5 folds). The settings are chosen on the train and validation
// series of split 1; its test series are used once, for the numbers in position_checks.json.
// Writes position_scores.csv (player per game), position_team_win_rates.csv and position_checks.json; refuses a folder
// inside this repository or the data folder (rows are GRID-derived). Needs the caches of position_tracks.mjs,
// build_player_scores.mjs and build_key_plays.mjs.
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { fitRoundModel } from "./key_plays.mjs";
import { auc, bootstrap, forwardGaps, logLoss, split, winRateTable } from "./optimize_score.mjs";
import { isInside } from "./paths.mjs";
import { EVENTS, POSITION_WEIGHTS, WEIGHTS, addFights, buildGraph, buildStates, dot, fightRows, findSites, fitPosition, gapRow, groupMeans, playerRows, positionAt, reader, weightName } from "./position_value.mjs";
import { readCsv } from "./reminders/io.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RIDGE = 0.001;
const AGREE = [3, 1, 0.3, 0.1, 0]; // strongest hold on the old score first
const GAME = [0.03, 0.1];
const TIE = 0.003; // game log loss that agreement with the old score may cost
const WORKERS = 5;
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** Step 1, then step 2 for every setting. */
function train({ S, states, players, games, mu, base, settings }) {
  const zero = { w: new Float64Array(WEIGHTS), base, mu };
  const step1 = fitPosition(S, { players, mu, start: zero, agree: 1, ridge: 1e-5, maxSteps: 200, use: (j) => j >= POSITION_WEIGHTS });
  return { step1, step2: settings.map((s) => fitPosition(S, { states, players, games, mu, start: step1, round: 1, ridge: RIDGE, ...s })) };
}
if (!isMainThread) parentPort.on("message", (job) => parentPort.postMessage(train(job)));

const shared = (a) => {
  const b = new a.constructor(new SharedArrayBuffer(a.byteLength));
  b.set(a);
  return b;
};
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
export function correlation(a, b) {
  const [ma, mb] = [mean(a), mean(b)];
  let [xy, xx, yy] = [0, 0, 0];
  a.forEach((v, i) => {
    xy += (v - ma) * (b[i] - mb);
    xx += (v - ma) ** 2;
    yy += (b[i] - mb) ** 2;
  });
  return xy / Math.sqrt(xx * yy);
}
/** Logistic regression on one input (Newton): turns a value into a win probability. */
export function calibrate(v, y, { intercept = true } = {}) {
  const sd = Math.sqrt(mean(v.map((x) => x * x))) || 1;
  let [a, b] = [0, 1];
  for (let k = 0; k < 40; k++) {
    let [ga, gb, aa, ab, bb] = [0, 0, 1e-9, 0, 1e-9];
    v.forEach((x0, i) => {
      const x = x0 / sd;
      const p = sigmoid(a + b * x);
      const h = p * (1 - p);
      ga += p - y[i];
      gb += (p - y[i]) * x;
      aa += h;
      ab += h * x;
      bb += h * x * x;
    });
    if (!intercept) b -= gb / bb;
    else {
      const det = aa * bb - ab * ab;
      a -= (bb * ga - ab * gb) / det;
      b -= (aa * gb - ab * ga) / det;
    }
  }
  return { a, b: b / sd };
}
const calibrationError = (p, y) => winRateTable(p.map((x) => 1000 * x), y).reduce((s, r) => s + r.n * Math.abs(r.mean_score / 10 - r.win_rate), 0) / p.length;

async function main() {
  const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  if (!arg("--data")) throw new Error("--data <folder with win_scores.csv> is required");
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const dir = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  const out = resolve(arg("--out") ?? arg("--data"));
  if (isInside(out, REPO_ROOT) || isInside(out, dir)) throw new Error(`Refusing to write GRID-derived rows inside the repository or the data folder: ${out}`);
  const t0 = Date.now();
  const log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${m}`);
  // Only the main thread may import these: both files start listening for jobs when a worker loads them.
  const [{ loadRounds }, { CACHE, CACHE_VERSION }] = await Promise.all([import("./build_key_plays.mjs"), import("./position_tracks.mjs")]);

  const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True");
  const ids = [...new Set(games.map((g) => g.series_id))];
  const old = new Map(readCsv(join(resolve(arg("--data")), "win_scores.csv")).map((r) => [`${r.game_id}|${r.player_id}`, { ...r, series_id: r.series_id ?? r["\uFEFFseries_id"] }]));
  const tracks = new Map();
  for (const id of ids) {
    const c = JSON.parse(readFileSync(join(CACHE, `${id}.json`), "utf8"));
    if (c.v !== CACHE_VERSION) throw new Error(`Run position_tracks.mjs first: ${id}`);
    for (const r of c.rounds) tracks.set(`${id}|${r.session}|${r.g}|${r.n}`, r);
  }
  const { byGame, skipped } = loadRounds(games, ids);
  const rounds = [];
  let noTrack = 0;
  for (const [g, list] of byGame)
    for (const r of list) {
      const t = tracks.get(`${g.series_id}|${g.session}|${r.g}|${r.n}`);
      if (!t || t.fe !== r.fe) noTrack++;
      else rounds.push({ ...r, map: g.map, game: g, tracks: new Map(t.ids.map((id, i) => [id, t.tracks[i]])) });
    }
  const sites = {};
  const graphs = {};
  for (const [map, list] of Map.groupBy(rounds, (r) => r.map)) {
    sites[map] = findSites(list.flatMap((r) => r.log.filter((e) => e.k === "plant").map((e) => positionAt(r.tracks.get(e.a) ?? [], (e.t - r.fe) / 100)).filter(Boolean)));
    graphs[map] = buildGraph(list.flatMap((r) => [...r.tracks.values()]));
  }
  log(`${rounds.length} rounds, ${noTrack} without tracks, ${skipped.length} games skipped`);
  const S = buildStates(rounds, sites, graphs);
  for (const k of Object.keys(S)) if (ArrayBuffer.isView(S[k])) S[k] = shared(S[k]);
  const plainS = { ...S, slots: null };
  log(`${S.n} moments`);

  // --- one training job on a set of series ---
  const prepare = (isTrain) => {
    const mine = rounds.map((r) => isTrain(r.game.series_id));
    const base = fitRoundModel(rounds.filter((_, i) => mine[i]));
    const states = [];
    for (let n = 0; n < S.n; n++) if (mine[S.roundOf[n]]) states.push(n);
    const mu = groupMeans(S, states);
    const keyOf = (i) => rounds[i].game.game_id;
    const rows = addFights(playerRows(S, base, mu, keyOf), fightRows(rounds, graphs, base, keyOf));
    const matrix = new Float32Array(new SharedArrayBuffer(4 * WEIGHTS * rows.size));
    const players = [...rows].map(([k, row], i) => {
      const o = old.get(k);
      if (!o) throw new Error(`No existing score for ${k}: run optimize_score.mjs again`);
      const x = matrix.subarray(i * WEIGHTS, (i + 1) * WEIGHTS);
      x.set(row.x);
      return { x, o, target: +o.win_score_role / 1000, won: +o.won_game };
    });
    const gaps = [...Map.groupBy(players, (p) => p.o.game_id).values()].map((l) => {
      const [a, b] = [...Map.groupBy(l, (p) => p.o.team).values()].sort((x, y) => (x[0].o.team < y[0].o.team ? -1 : 1));
      return { x: gapRow(a, b), target: a[0].won, a, b, series: l[0].o.series_id };
    });
    return { base, states, mu, players, gaps, isTrain };
  };
  const pool = Array.from({ length: WORKERS }, () => new Worker(fileURLToPath(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1500 } }));
  const free = [...pool];
  const waiting = [];
  const run = async (d, settings) => {
    const w = free.pop() ?? (await new Promise((ok) => waiting.push(ok)));
    const slim = (l) => l.filter((r) => d.isTrain((r.o ?? r).series_id ?? r.series)).map(({ x, target }) => ({ x, target }));
    try {
      return await new Promise((ok, fail) => {
        w.once("message", ok);
        w.once("error", fail);
        // Every second state: neighbours 3 s apart say nearly the same.
        w.postMessage({ S: plainS, states: Int32Array.from(d.states.filter((_, i) => i % 2 === 0)), players: slim(d.players), games: slim(d.gaps), mu: d.mu, base: d.base, settings });
      });
    } finally {
      w.removeAllListeners("message");
      w.removeAllListeners("error");
      if (waiting.length) waiting.shift()(w);
      else free.push(w);
    }
  };
  const measure = (d, model, isIn, { withRounds = true } = {}) => {
    const pl = d.players.filter((p) => isIn(p.o.series_id));
    const gp = d.gaps.filter((g) => isIn(g.series));
    const known = d.gaps.filter((g) => d.isTrain(g.series));
    const cal = calibrate(known.map((g) => dot(g.x, model.w)), known.map((g) => g.target), { intercept: false });
    const v = gp.map((g) => dot(g.x, model.w));
    const y = gp.map((g) => g.target);
    const p = v.map((x) => sigmoid(cal.b * x));
    const sum = (l) => l.reduce((s, q) => s + q.target, 0);
    const m = {
      agree_player_r: correlation(pl.map((q) => dot(q.x, model.w)), pl.map((q) => q.target)), agree_team_r: correlation(v, gp.map((g) => sum(g.a) - sum(g.b))),
      games: gp.length, game_log_loss: logLoss(p, y), game_auc: auc(v, y), game_calibration_error_pp: calibrationError(p, y),
    };
    if (withRounds) {
      const rd = reader(S, model);
      const ns = [];
      for (let n = 0; n < S.n; n += 2) if (isIn(rounds[S.roundOf[n]].game.series_id)) ns.push(n);
      const won = ns.map((n) => S.y[n]);
      m.round_log_loss = logLoss(ns.map(rd.prob), won);
      m.round_log_loss_situation_only = logLoss(ns.map(reader(S, { ...model, w: new Float64Array(WEIGHTS), base: d.base }).prob), won);
    }
    return m;
  };

  // --- choose the settings on train and validation, look at test once ---
  const part = split(ids, 1);
  const is = (p) => (id) => part.get(id) === p;
  const d1 = prepare(is("train"));
  log("training data ready");
  const settings = AGREE.flatMap((agree) => GAME.map((game) => ({ agree, game })));
  const tried = (await Promise.all(settings.map(async (s) => {
    const r = await run(d1, [s]);
    return { ...s, step1: r.step1, model: r.step2[0], val: measure(d1, r.step2[0], is("val")) };
  })));
  if (tried.some((t) => !Number.isFinite(t.val.game_log_loss))) throw new Error("A fit gave no number");
  const best = Math.min(...tried.map((t) => t.val.game_log_loss));
  const pick = tried.find((t) => t.val.game_log_loss <= best + TIE);
  log(`chosen agree ${pick.agree}, game ${pick.game}`);
  const onlyPosition = fitPosition(S, { players: d1.players.filter((p) => d1.isTrain(p.o.series_id)), mu: d1.mu, start: { w: new Float64Array(WEIGHTS), base: d1.base }, agree: 1, ridge: 1e-5, maxSteps: 200, use: (j) => j < POSITION_WEIGHTS });
  const testGaps = d1.gaps.filter((g) => is("test")(g.series));
  const sumOld = (g) => g.a.reduce((s, q) => s + q.target, 0) - g.b.reduce((s, q) => s + q.target, 0);
  const report = {
    rounds: rounds.length, moments: S.n, rounds_without_tracks: noTrack,
    chosen: { agree: pick.agree, game: pick.game, ridge: RIDGE },
    tried: tried.map(({ agree, game, val }) => ({ agree, game, val })),
    test: { position_only: measure(d1, onlyPosition, is("test"), { withRounds: false }), step1: measure(d1, pick.step1, is("test"), { withRounds: false }), step2: measure(d1, pick.model, is("test")), old_score_game_auc: auc(testGaps.map(sumOld), testGaps.map((g) => g.target)) },
  };

  // The position part is small: is it more than chance? Series are drawn again.
  const alone = testGaps.map((g) => ({ series: g.series, v: dot(g.x, onlyPosition.w), y: g.target }));
  const aucOf = (l) => auc(l.map((g) => g.v), l.map((g) => g.y));
  const [full, bare] = [reader(S, pick.model), reader(S, { ...pick.model, w: new Float64Array(WEIGHTS), base: d1.base })];
  const gain = [];
  for (let n = 0; n < S.n; n += 10) {
    const series = rounds[S.roundOf[n]].game.series_id;
    if (is("test")(series)) gain.push({ series, d: Math.log(S.y[n] ? full.prob(n) : 1 - full.prob(n)) - Math.log(S.y[n] ? bare.prob(n) : 1 - bare.prob(n)) });
  }
  const bySeries = [...Map.groupBy(gain, (g) => g.series)].map(([k, l]) => [k, [{ sum: l.reduce((t, g) => t + g.d, 0), n: l.length }]]);
  const meanGain = (l) => l.reduce((t, g) => t + g.sum, 0) / l.reduce((t, g) => t + g.n, 0);
  report.test.position_only_game_auc_ci95 = bootstrap(Map.groupBy(alone, (g) => g.series), aucOf);
  report.test.round_loss_gain = { mean: meanGain(bySeries.map(([, l]) => l[0])), ci95: bootstrap(new Map(bySeries), meanGain) };

  // --- five folds: every game gets a score from a model that never saw its series ---
  const fold = new Map([...ids].sort().map((id, i) => [id, i % 5]));
  const scored = [];
  const weights = [];
  const jobs = [];
  for (const f of [0, 1, 2, 3, 4]) {
    const d = prepare((id) => fold.get(id) !== f);
    log(`fold ${f + 1} ready`);
    jobs.push(run(d, [{ agree: pick.agree, game: pick.game }]).then(({ step2: [m] }) => {
      weights[f] = m;
      const known = d.players.filter((p) => d.isTrain(p.o.series_id));
      const kv = known.map((p) => dot(p.x, m.w));
      const score = calibrate(kv, known.map((p) => p.won));
      const team = calibrate(d.gaps.filter((g) => d.isTrain(g.series)).map((g) => dot(g.x, m.w)), d.gaps.filter((g) => d.isTrain(g.series)).map((g) => g.target), { intercept: false });
      const usual = Array.from({ length: EVENTS.length + 1 }, (_, k) => mean(known.map((p) => partsOf(p.x, m.w)[k])));
      for (const p of d.players) {
        if (d.isTrain(p.o.series_id)) continue;
        // Points that add up: 0 = the usual player, position_score = 1,000 / (1 + e^(-sum / 100)) up to a small constant.
        const parts = partsOf(p.x, m.w).map((v, k) => 100 * score.b * (v - usual[k]));
        scored.push({ o: p.o, value: dot(p.x, m.w), k: team.b, position_score: Math.round(1000 * sigmoid(score.a + score.b * dot(p.x, m.w))), parts, total: parts.reduce((s, x) => s + x, 0) });
      }
    }));
  }
  await Promise.all(jobs);
  await Promise.all(pool.map((w) => w.terminate()));
  log("all games scored");

  const gamesOut = [];
  for (const l of Map.groupBy(scored, (s) => s.o.game_id).values()) {
    const [a, b] = [...Map.groupBy(l, (s) => s.o.team).values()];
    const gap = mean(a.map((s) => s.value)) - mean(b.map((s) => s.value));
    const oldGap = mean(a.map((s) => +s.o.win_score_role)) - mean(b.map((s) => +s.o.win_score_role));
    gamesOut.push({ a: a[0].o, b: b[0].o, p: sigmoid(a[0].k * gap), oldGap });
  }
  const oldK = calibrate(gamesOut.map((g) => g.oldGap), gamesOut.map((g) => +g.a.won_game), { intercept: false }).b;
  const teams = new Map();
  for (const g of gamesOut)
    for (const [o, p, q] of [[g.a, g.p, sigmoid(oldK * g.oldGap)], [g.b, 1 - g.p, 1 - sigmoid(oldK * g.oldGap)]]) {
      const t = teams.get(o.team) ?? { team: o.team, games: 0, wins: 0, est: 0, old: 0 };
      t.games++;
      t.wins += +o.won_game;
      t.est += p;
      t.old += q;
      teams.set(o.team, t);
    }
  const pct = (x, n) => Math.round((1000 * x) / n) / 10;
  const teamRows = [...teams.values()].sort((a, b) => b.games - a.games).map((t) => ({ 팀: t.team, 경기: t.games, "실제 승률(%)": pct(t.wins, t.games), "위치 추정 승률(%)": pct(t.est, t.games), "차이(%p)": Math.round((pct(t.est, t.games) - pct(t.wins, t.games)) * 10) / 10, "기존 점수 추정 승률(%)": pct(t.old, t.games) }));
  const big = [...teams.values()].filter((t) => t.games >= 20);
  const p = gamesOut.map((g) => g.p);
  const y = gamesOut.map((g) => +g.a.won_game);
  const forward = (value) => {
    const g = forwardGaps(scored.map((s) => ({ ...s.o, team_id: s.o.team })), value);
    const stat = (l) => auc(l.map((x) => x.gap), l.map((x) => x.won));
    return { games: g.length, auc: stat(g), ci95: bootstrap(Map.groupBy(g, (x) => x.series), stat) };
  };
  report.all_games_out_of_fold = {
    players: scored.length, games: gamesOut.length, agree_player_r: correlation(scored.map((s) => s.position_score), scored.map((s) => +s.o.win_score_role)),
    score_calibration_error_pp: calibrationError(scored.map((s) => s.position_score / 1000), scored.map((s) => +s.o.won_game)),
    win_rate_by_score: winRateTable(scored.map((s) => s.position_score), scored.map((s) => +s.o.won_game)),
    game_auc: auc(p, y), game_log_loss: logLoss(p, y), game_calibration_error_pp: calibrationError(p, y), game_right_pct: pct(p.filter((x, i) => x > 0.5 === (y[i] === 1)).length, p.length),
    teams_with_20_games: { teams: big.length, r: correlation(big.map((t) => t.est / t.games), big.map((t) => t.wins / t.games)), mean_gap_pp: 100 * mean(big.map((t) => Math.abs(t.est - t.wins) / t.games)), worst_gap_pp: 100 * Math.max(...big.map((t) => Math.abs(t.est - t.wins) / t.games)), mean_gap_old_score_pp: 100 * mean(big.map((t) => Math.abs(t.old - t.wins) / t.games)) },
    next_game: { position: forward(scored.map((s) => s.value * s.k)), old_score: forward(scored.map((s) => +s.o.win_score_role)) },
    part_spread_pts: Object.fromEntries(PARTS.map((n, k) => [n, Math.sqrt(mean(scored.map((s) => s.parts[k] ** 2)))])),
  };
  report.weights = Array.from({ length: WEIGHTS }, (_, j) => ({ ...weightName(j), mean: mean(weights.map((m) => m.w[j])), folds: weights.map((m) => m.w[j]) }));

  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const csv = (rows) => `\uFEFF${[Object.keys(rows[0]), ...rows.map(Object.values)].map((r) => r.map(q).join(",")).join("\n")}\n`;
  const r1 = (x) => Math.round(x * 10) / 10;
  await mkdir(out, { recursive: true });
  await Promise.all([
    writeFile(join(out, "position_scores.csv"), csv(scored.map(({ o, position_score, parts, total }) => ({
      series_id: o.series_id, date: o.date, game_id: o.game_id, map: o.map, team: o.team, opponent: o.opponent, player_id: o.player_id, player: o.player, agent: o.agent, won_game: o.won_game,
      position_score, win_score_role: o.win_score_role, contribution_pts: r1(total), ...Object.fromEntries(PARTS.map((n, k) => [`${n}_pts`, r1(parts[k])])),
    })))),
    writeFile(join(out, "position_team_win_rates.csv"), csv(teamRows)),
    writeFile(join(out, "position_checks.json"), JSON.stringify(report, null, 1)),
  ]);
  const { win_rate_by_score, ...rest } = report.all_games_out_of_fold;
  console.table(Object.fromEntries(report.tried.map((t) => [`agree ${t.agree} game ${t.game}`, t.val])));
  console.table(report.test);
  console.log(JSON.stringify(rest, null, 1));
  console.table(win_rate_by_score);
  console.log(JSON.stringify([report.test.position_only_game_auc_ci95, report.test.round_loss_gain]));
  log("done");
}
const PARTS = ["position", ...EVENTS];
/** Value split into the standing part and the five fight parts. */
export function partsOf(x, w) {
  const out = Array(PARTS.length).fill(0);
  for (let j = 0; j < WEIGHTS; j++) out[j < POSITION_WEIGHTS ? 0 : 1 + (Math.floor((j - POSITION_WEIGHTS) / 8) % EVENTS.length)] += x[j] * w[j];
  return out;
}
if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
