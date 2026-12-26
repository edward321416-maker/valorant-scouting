// Everything match prep needs, in one command: for one team, its latest match against every opponent of a league and
// season, each built from the data known before that match, and the list of matches (matches.json).
//
//   node pipeline/build_opponents.mjs --us 79 --league "VCT Americas" --season 2025 \
//     --data <full data folder> --meta-dir <folder with maps.json, agents.json> \
//     --out <matches folder> --views <as-of views folder> [--only <series>[,<series>]] [--jobs 3]
//
// Per match, the scripts run in this order (see pipeline/README.md for each):
//   1. match_cutoff.mjs                 the as-of view, in <views>/<series>
//   2. build_match_prep.mjs             match_prep.json, match_outcome.json
//   3. build_reminder_candidates.mjs    reminder_candidates.json (them), own_habits.json (us), reminder_outcome.json
//   4. build_match_scenes.mjs           match_scenes.json
//   5. build_match_starts.mjs           match_starts.json
//   6. build_match_path.mjs             match_path.json
// A match is built in <out>/<series>.building and moved to <out>/<series> only when every step worked. The list is
// written last, from all match folders in <out>, and only when every match worked: if one fails the exit code is 1 and
// matches.json stays as it was. Each match's output goes to <views>/<series>.log. Refuses --out or --views inside this
// repository: everything here is GRID data.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMatchList, writeMatchList } from "./build_match_list.mjs";
import { leagueOf, readCsv, seasonOf } from "./c9_vct_matchup_summary.mjs";
import { isInside } from "./paths.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");

/**
 * The team's latest series against every opponent in the league and season, newest first.
 * @param {{series_id:string, event:string, scheduled_start?:string}[]} series val/series.csv rows
 * @param {{series_id:string, started_at:string, team1_id:string, team1_name:string, team2_id:string, team2_name:string}[]} games meta/games.csv rows
 */
export function latestPerOpponent({ series, games, us, league, season }) {
  const inScope = new Set(series.filter((s) => leagueOf(s.event) === league && seasonOf(s.event, null, s.scheduled_start) === String(season)).map((s) => s.series_id));
  const last = new Map(); // opponent id -> { series, them, name, start }
  for (const g of games) {
    if (!inScope.has(g.series_id) || !g.started_at) continue;
    const side = g.team1_id === us ? 2 : g.team2_id === us ? 1 : 0;
    if (!side) continue;
    const them = side === 2 ? g.team2_id : g.team1_id;
    const name = side === 2 ? g.team2_name : g.team1_name;
    const was = last.get(them);
    // The series' first game decides when it was; a later series replaces an earlier one.
    if (!was || (was.series !== g.series_id && g.started_at > was.start)) last.set(them, { series: g.series_id, them, name, start: g.started_at });
    else if (was.series === g.series_id && g.started_at < was.start) was.start = g.started_at;
  }
  return [...last.values()].sort((a, b) => (a.start < b.start ? 1 : -1));
}

/** The commands for one match, in order. `node` runs each; `env` adds to the environment. */
export function stepsFor({ series, us, them, league, season, data, meta, view, dir }) {
  const s = (name) => join(HERE, name);
  return [
    { name: "as-of view", env: { STL_DATA_DIR: data }, args: [s("match_cutoff.mjs"), "--target-series", series, "--league", league, "--season", String(season), "--out", view] },
    { name: "match prep", env: { STL_DATA_DIR: view }, args: [s("build_match_prep.mjs"), "--us", us, "--them", them, "--full-data", data, "--out", dir] },
    {
      name: "habits",
      env: {},
      args: [s("build_reminder_candidates.mjs"), "--data", view, "--out", dir, "--meta-dir", meta, "--job", `${them}=reminder_candidates.json`, "--job", `${us}=own_habits.json`, "--outcome-data", data, "--outcome-team", them],
    },
    { name: "scenes", env: {}, args: [s("build_match_scenes.mjs"), "--data", view, "--candidates", join(dir, "reminder_candidates.json"), "--meta-dir", meta, "--out", dir] },
    { name: "starts", env: {}, args: [s("build_match_starts.mjs"), "--data", view, "--candidates", join(dir, "reminder_candidates.json"), "--meta-dir", meta, "--out", dir] },
    { name: "path", env: {}, args: [s("build_match_path.mjs"), "--full-data", data, "--match", dir, "--out", dir] },
  ];
}

function run(args, env, log) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.pipe(log, { end: false });
    p.stderr.pipe(log, { end: false });
    p.on("error", (e) => (log.write(`${e.message}\n`), ok(1)));
    p.on("close", (code) => ok(code ?? 1));
  });
}

async function buildOne(m, o) {
  const t0 = Date.now();
  const final = join(o.out, m.series);
  const dir = `${final}.building`;
  const view = join(o.views, m.series);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const logPath = join(o.views, `${m.series}.log`);
  const log = createWriteStream(logPath);
  let failed = null;
  for (const st of stepsFor({ ...m, us: o.us, league: o.league, season: o.season, data: o.data, meta: o.meta, view, dir })) {
    log.write(`--- ${st.name}\n`);
    if ((await run(st.args, st.env, log)) !== 0) {
      failed = st.name;
      break;
    }
  }
  await new Promise((ok) => log.end(ok));
  const secs = Math.round((Date.now() - t0) / 1000);
  if (failed) {
    console.log(`${m.series} ${m.name}: FAILED at ${failed} after ${secs}s, see ${logPath}`);
    return false;
  }
  rmSync(final, { recursive: true, force: true });
  renameSync(dir, final);
  console.log(`${m.series} ${m.name}: done in ${secs}s`);
  return true;
}

function parseArgs(argv) {
  const o = { us: null, league: null, season: null, data: process.env.STL_DATA_DIR || resolve(REPO_ROOT, "../stl-hackathon-2026-grid-starter"), meta: process.env.VALORANT_API_DIR || null, out: null, views: null, only: null, jobs: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--us") o.us = v();
    else if (a === "--league") o.league = v();
    else if (a === "--season") o.season = v();
    else if (a === "--data") o.data = v();
    else if (a === "--meta-dir") o.meta = v();
    else if (a === "--out") o.out = v();
    else if (a === "--views") o.views = v();
    else if (a === "--only") o.only = new Set(v().split(",").map((x) => x.trim()).filter(Boolean));
    else if (a === "--jobs") o.jobs = Math.max(1, Number(v()) || 1);
    else throw new Error(`Unknown argument: ${a}`);
  }
  for (const k of ["us", "league", "season", "meta", "out", "views"]) if (!o[k]) throw new Error(`--${k === "meta" ? "meta-dir" : k} is required`);
  o.data = resolve(o.data);
  o.out = resolve(o.out);
  o.views = resolve(o.views);
  for (const [flag, p] of [["--out", o.out], ["--views", o.views]]) {
    if (isInside(p, REPO_ROOT)) throw new Error(`Refusing to write inside the repository (${flag}): ${p}`);
    if (isInside(p, o.data) || isInside(o.data, p)) throw new Error(`${flag} must be outside the data folder: ${p}`);
  }
  return o;
}

async function main(argv) {
  const o = parseArgs(argv);
  const all = latestPerOpponent({ series: readCsv(join(o.data, "val", "series.csv")), games: readCsv(join(o.data, "meta", "games.csv")), us: o.us, league: o.league, season: o.season });
  if (o.only) for (const s of o.only) if (!all.some((m) => m.series === s)) throw new Error(`--only ${s}: not a latest match of team ${o.us} in ${o.league} ${o.season}`);
  const todo = o.only ? all.filter((m) => o.only.has(m.series)) : all;
  if (!todo.length) throw new Error(`No match of team ${o.us} in ${o.league} ${o.season}`);
  mkdirSync(o.out, { recursive: true });
  mkdirSync(o.views, { recursive: true });
  console.log(`${todo.length} of ${all.length} matches, ${o.jobs} at a time`);
  const t0 = Date.now();
  const queue = [...todo];
  const results = [];
  await Promise.all(
    Array.from({ length: Math.min(o.jobs, queue.length) }, async () => {
      for (let m = queue.shift(); m; m = queue.shift()) results.push(await buildOne(m, o));
    }),
  );
  const bad = results.filter((r) => !r).length;
  if (bad) {
    console.log(`${bad} of ${todo.length} matches failed: matches.json was not changed`);
    process.exitCode = 1;
    return;
  }
  const list = buildMatchList(o.out, o.views, (s) => console.log(s));
  const target = writeMatchList(o.out, list);
  console.log(`${target}: ${list.length} matches, ${Math.round((Date.now() - t0) / 1000)}s in all`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
