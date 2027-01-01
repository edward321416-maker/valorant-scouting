// Where every player was over time, from the GRID feeds: one track per player and round, cached per series.
//
//   node pipeline/position_tracks.mjs [--fresh]
//
// Nearly every event carries the 2D position of all ten players, so a track gets a new point whenever GRID shows a new
// position (median about 1.5 s apart, longer when nothing happens). Between points the last known position holds.
// Cache: pipeline/cache/positions/ (ignored by git, GRID-derived: never commit it).
// {v, rounds: [{session, g, n, fe, ids: [player id], tracks: [[t, x, y, t, x, y, ...]]}]}, t in 0.1 s after the barriers
// dropped, x and y in 10 cm steps.
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { lines, readCsv } from "./reminders/io.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CACHE = join(REPO_ROOT, "pipeline", "cache", "positions");
export const CACHE_VERSION = 1;

/** Collects the tracks of one series. Feed it envelopes in order, then read `rounds`. */
export class TrackReader {
  constructor() {
    this.rounds = new Map(); // a restarted round replaces the first attempt
    this.session = 0;
    this.cur = null;
    this.live = false;
  }
  add(env) {
    const t = Date.parse(env.occurredAt);
    for (const e of env.events) {
      if (e.type === "grid-started-feed") {
        this.session++;
        this.cur = null;
        this.live = false;
      } else if (e.type === "game-started-round") {
        this.cur = { session: this.session, g: e.actor.id, n: e.target.state?.sequenceNumber ?? +e.target.id.replace("round-", ""), fe: null, ids: [], tracks: [] };
        this.rounds.set(`${this.session}|${this.cur.g}|${this.cur.n}`, this.cur);
        this.live = false;
      } else if (e.type === "round-ended-freezetime" && this.cur) {
        Object.assign(this.cur, { fe: t, ids: [], tracks: [] });
        this.live = true;
      }
      if (!this.live) continue;
      // Earlier maps stay in the state: only the current game counts.
      const game = e.seriesState?.games?.find((g) => g.id === this.cur.g);
      for (const team of game?.teams ?? [])
        for (const p of team.players ?? []) {
          if (p.position?.x == null || p.participationStatus === "inactive") continue;
          let i = this.cur.ids.indexOf(p.id);
          if (i < 0) {
            i = this.cur.ids.push(p.id) - 1;
            this.cur.tracks.push([]);
          }
          const track = this.cur.tracks[i];
          const x = Math.round(p.position.x / 10);
          const y = Math.round(p.position.y / 10);
          if (track.at(-2) !== x || track.at(-1) !== y) track.push(Math.round((t - this.cur.fe) / 100), x, y);
        }
      if (e.type === "team-won-round") this.live = false;
    }
  }
}

if (!isMainThread)
  parentPort.on("message", async ({ id, path }) => {
    try {
      const r = new TrackReader();
      for await (const line of lines(path)) r.add(JSON.parse(line));
      // Write, then rename: a stopped run never leaves half a file behind.
      await writeFile(join(CACHE, `${id}.tmp`), JSON.stringify({ v: CACHE_VERSION, rounds: [...r.rounds.values()].filter((x) => x.fe) }));
      await rename(join(CACHE, `${id}.tmp`), join(CACHE, `${id}.json`));
      parentPort.postMessage(null);
    } catch (err) {
      parentPort.postMessage(`${id}: ${err?.message ?? err}`);
    }
  });

async function main() {
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const dir = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(dir)) throw new Error(`GRID data folder not found: ${dir}`);
  if (process.argv.includes("--fresh")) await rm(CACHE, { recursive: true, force: true });
  await mkdir(CACHE, { recursive: true });
  const file = new Map(readCsv(join(dir, "val", "series.csv")).map((s) => [s.series_id, s.file]));
  const ids = [...new Set(readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True").map((g) => g.series_id))];
  const done = (id) => existsSync(join(CACHE, `${id}.json`)) && readFileSync(join(CACHE, `${id}.json`), "utf8").startsWith(`{"v":${CACHE_VERSION},`);
  const jobs = ids.filter((id) => !done(id)).map((id) => ({ id, path: join(dir, file.get(id)) }));
  jobs.sort((a, b) => statSync(b.path).size - statSync(a.path).size);
  console.log(`${ids.length} series, ${jobs.length} to read`);
  const failed = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(jobs.length, Math.max(1, availableParallelism() - 4)) }, () =>
      new Promise((ok, fail) => {
        const w = new Worker(fileURLToPath(import.meta.url));
        const feed = () => (next < jobs.length ? w.postMessage(jobs[next++]) : w.terminate().then(ok));
        w.on("error", fail);
        w.on("message", (m) => {
          if (m) failed.push(m);
          feed();
        });
        feed();
      }),
    ),
  );
  if (failed.length) throw new Error(`Could not read ${failed.length} series:\n${failed.join("\n")}`);
}
if (isMainThread && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
