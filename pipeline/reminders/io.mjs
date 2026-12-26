// Shared readers for the reminder pipeline: zstd line streams, a small CSV reader and the per-series reader
// (rounds, ability casts and map vetoes). No caching here: callers cache in their own folders.
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createZstdDecompress } from "node:zlib";
import { RoundStartReader } from "./starts.mjs";

export const CACHE_VERSION = 5; // 2: adds vetoes. 3-4: adds setup casts (from the round's start event to the barrier drop), the start of each round, and a count of casts between rounds. 5: a cast at or after the next round's start belongs to that round; a start after the barrier drop counts as missing
const MAX_ROUND_S = 150; // same cut-off as the v2 snapshots

export async function* lines(path) {
  const rl = createInterface({ input: createReadStream(path).pipe(createZstdDecompress()), crlfDelay: Infinity });
  for await (const line of rl) if (line) yield line;
}

/** Keeps the first row of each game_id, as the map calculation does with repeated_game_id. Returns how many it skipped. */
export function firstOfEachGame(rows) {
  const seen = new Set();
  const games = [];
  for (const g of rows) {
    if (seen.has(g.game_id)) continue;
    seen.add(g.game_id);
    games.push(g);
  }
  return { games, repeated: rows.length - games.length };
}

export function readCsv(path) {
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

const WANTED = ["game-started-round", "round-started-freezetime", "round-ended-freezetime", "team-won-round", "team-banned-map", "team-picked-map", "series-picked-map"].map((t) => `"type":"${t}"`);

/** A round's start event time, or null when it is missing or comes after the barrier drop (restarted rounds). */
export const roundStart = (fs, fe) => (fs != null && fs <= fe ? fs : null);

/**
 * Which round a cast belongs to, and when. `rounds` of ONE game, sorted by barrier drop (`fe`), with `fs` (round start event),
 * `we` (round won) and `n`. Times in ms.
 *  - After the barrier drops and before the round is won: that round, `rel` seconds after the drop (the original rule, at most 150 s),
 *    unless the next round has already started (a round without a winner): then the next round's setup.
 *  - From a round's own start event to its barrier drop: that round's setup, `rel` negative, no fixed length.
 *    A start event after the barrier drop (a restarted round) counts as missing (roundStart()).
 *  - After a round was won and before the next round started: belongs to neither round, `{between: true}` (counted by the caller).
 *  - Anything else (before the first round started, a missing start or winner): null. Nothing is guessed.
 * @returns {{n:number, rel:number, setup:boolean}|{between:true, last:boolean}|null}
 */
export function locateCast(rounds, t) {
  let lo = 0;
  let hi = rounds.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rounds[mid].fe <= t) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const next = rounds[idx + 1];
  const nextStart = next ? roundStart(next.fs, next.fe) : null;
  if (idx >= 0) {
    const rel = (t - rounds[idx].fe) / 1000;
    if (rel <= MAX_ROUND_S && !(rounds[idx].we && t > rounds[idx].we) && !(nextStart != null && t >= nextStart)) {
      return { n: rounds[idx].n, rel: Math.round(rel * 10) / 10, setup: false };
    }
  }
  if (nextStart != null && t >= nextStart && t < next.fe) return { n: next.n, rel: Math.round(((t - next.fe) / 1000) * 10) / 10, setup: true };
  if (idx >= 0 && rounds[idx].we && t > rounds[idx].we && (!next || (nextStart != null && t < nextStart))) return { between: true, last: !next };
  return null;
}

// Same round and cast rules as readSeries() in build_web_snapshots.mjs, minus the plant events.
export async function readSeries({ dir, seriesId, feed, supplement }) {
  const rounds = new Map();
  const vetoes = []; // [kind, team id or null, map]: only 90 series have them
  const starts = new Map(); // "game:seq" -> time the round started (buy phase begins)
  let currentGame = null;
  for await (const line of lines(join(dir, feed))) {
    if (!WANTED.some((needle) => line.includes(needle))) continue;
    const env = JSON.parse(line);
    const t = Date.parse(env.occurredAt);
    for (const e of env.events) {
      if (e.type === "team-banned-map" || e.type === "team-picked-map" || e.type === "series-picked-map") {
        if (e.target?.type === "map" && e.target.id) vetoes.push([e.type, e.actor?.type === "team" ? e.actor.id : null, String(e.target.id)]);
      } else if (e.type === "game-started-round") currentGame = e.actor.id;
      else if (e.type === "round-started-freezetime" && currentGame) {
        const st = e.actor?.state ?? e.target?.state;
        if (st?.sequenceNumber != null) starts.set(`${currentGame}:${st.sequenceNumber}`, t);
      } else if (e.type === "round-ended-freezetime" && currentGame) {
        const st = e.actor.state;
        const sides = {};
        for (const team of st.teams ?? []) sides[team.id] = team.side;
        rounds.set(`${currentGame}:${st.sequenceNumber}`, { g: currentGame, n: st.sequenceNumber, fe: t, we: null, sides, w: null, fs: null });
      } else if (e.type === "team-won-round") {
        const g = e.seriesStateDelta?.games?.[0]?.id ?? currentGame;
        const r = rounds.get(`${g}:${e.target?.state?.sequenceNumber}`);
        if (r) {
          r.w = e.actor.id;
          r.we = t;
        }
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
  const casts = [];
  const setup = []; // same tuple as casts; `rel` is negative: seconds before the barrier of that round dropped
  let between = 0; // casts after a round was won and before the next one started: in no round
  const betweenByKey = {};
  let betweenAfterLast = 0; // part of `between`: after the last round of a game was won
  if (supplement && existsSync(join(dir, supplement))) {
    for await (const line of lines(join(dir, supplement))) {
      const c = JSON.parse(line);
      if (!c.in_grid || !c.ability || c.quality === "gap_exceeded" || !c.interpolated?.position) continue;
      const list = byGame.get(c.game_id);
      if (!list) continue;
      const hit = locateCast(list, Date.parse(c.occurred_at));
      if (!hit) continue;
      if (hit.between) {
        between++;
        if (hit.last) betweenAfterLast++;
        const k = String(c.ability).trim().replace(/\s+/g, " ").toLowerCase();
        betweenByKey[k] = (betweenByKey[k] ?? 0) + 1;
        continue;
      }
      const pos = c.interpolated.position;
      (hit.setup ? setup : casts).push([c.game_id, hit.n, c.player_id, c.ability, c.slot, Math.round(pos.x), Math.round(pos.y), hit.rel]);
    }
  }
  return { v: CACHE_VERSION, seriesId, rounds: [...rounds.values()], casts, setup, between, betweenAfterLast, betweenByKey, vetoes };
}


const START_NEEDLES = ["game-started-round", "round-started-freezetime", "round-ended-freezetime", "round-!ended-freezetime", "player-completed-plantBomb", "player-!completed-plantBomb"].map((t) => `"type":"${t}"`);

/** Reads the wanted rounds ("gameId:round") of one series feed with RoundStartReader. */
export async function readRoundStarts(path, wanted) {
  const reader = new RoundStartReader(wanted);
  for await (const line of lines(path)) {
    if (!START_NEEDLES.some((n) => line.includes(n))) continue;
    reader.push(JSON.parse(line));
  }
  return reader.result();
}

/** readSeries() with a per-series cache file in `cacheDir` (outside the repository's tracked files). `sr` is a series.csv row. */
export async function cachedSeries(cacheDir, dir, sr) {
  const p = join(cacheDir, `${sr.series_id}.json`);
  if (existsSync(p)) {
    try {
      const c = JSON.parse(await readFile(p, "utf8"));
      if (c.v === CACHE_VERSION) return c;
    } catch {
      /* re-read */
    }
  }
  const s = await readSeries({ dir, seriesId: sr.series_id, feed: sr.file, supplement: sr.ability_supplement || null });
  await mkdir(cacheDir, { recursive: true });
  // Written under a name of its own and renamed, so builds running side by side never read half a file.
  const tmp = `${p}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, p);
  } catch {
    await rm(tmp, { force: true }).catch(() => {}); // the cache is only a speed-up
  }
  return s;
}
