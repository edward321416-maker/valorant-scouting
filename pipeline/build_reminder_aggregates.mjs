// Builds the supplemental reminder aggregates (one small JSON file per team) from the GRID data.
// Additive to build_web_snapshots.mjs: it does not touch web/public/data/ unless you point --out there.
//
//   node pipeline/build_reminder_aggregates.mjs --team 1079        # one team (repeat --team for more)
//   node pipeline/build_reminder_aggregates.mjs                    # every team (slow: reads every series)
//   node pipeline/build_reminder_aggregates.mjs --team 1079 --out D:/Temp/reminders
//
// Default output: <repo>/out/reminders/<team_id>.json (git ignores /out/). Do not commit generated files
// unless the owners decide to publish snapshots. Needs Node 24+ (zlib zstd). Feeds are streamed, never decompressed to disk.
// Writes counts only: no round IDs, no positions, no events.

import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { asOfProblem, buildContext, buildTeamAggregates } from "./reminders/aggregate.mjs";
import { CACHE_VERSION, readCsv, readSeries } from "./reminders/io.mjs";
import { loadMeta } from "./reminders/meta.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(REPO_ROOT, "pipeline", "cache", "reminders"); // git-ignored

function dataDir() {
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`GRID data folder not found: ${p}\nSet STL_DATA_DIR.`);
  return p;
}

async function main() {
  const args = process.argv.slice(2);
  const want = [];
  let out = join(REPO_ROOT, "out", "reminders");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--team") want.push(args[++i]);
    else if (args[i] === "--out") out = resolve(args[++i]);
    else throw new Error(`unknown argument ${args[i]}`);
  }
  const dir = dataDir();
  console.log(`GRID data: ${dir}\nOutput: ${out}`);
  const series = readCsv(join(dir, "val", "series.csv"));
  const seriesById = new Map(series.map((s) => [s.series_id, s]));
  const games = readCsv(join(dir, "meta", "games.csv")).filter((g) => g.title === "val" && g.session_valid === "True");
  const rosters = readCsv(join(dir, "meta", "rosters.csv")).filter((r) => r.title === "val");
  const teamIds = want.length ? want : [...new Set(games.flatMap((g) => [g.team1_id, g.team2_id]))];
  const teamSet = new Set(teamIds);
  const wantedGames = games.filter((g) => teamSet.has(g.team1_id) || teamSet.has(g.team2_id));
  const gameIds = new Set(wantedGames.map((g) => g.game_id));
  const rosterByGameTeam = new Map();
  for (const r of rosters) {
    if (!gameIds.has(r.game_id)) continue;
    const k = `${r.game_id}|${r.team_id}`;
    if (!rosterByGameTeam.has(k)) rosterByGameTeam.set(k, []);
    rosterByGameTeam.get(k).push(r);
  }

  // asof.json at the data folder's root marks a filtered data set (cutoff before one target match). Copied as `as_of`.
  // Absent = full season (as_of null). A present but unreadable file stops the build: never fall back silently.
  const asOfPath = join(dir, "asof.json");
  const asOf = existsSync(asOfPath) ? JSON.parse(readFileSync(asOfPath, "utf8")) : null;
  if (asOf !== null) {
    const problem = asOfProblem(asOf);
    if (problem) throw new Error(`${asOfPath} cannot be used: ${problem}`);
  }
  console.log(asOf ? `As-of: cutoff ${asOf.cutoff_utc} (series ${asOf.target_series_id})` : "As-of: none (full season)");

  await mkdir(CACHE, { recursive: true });
  const rounds = new Map();
  const casts = new Map();
  const vetoesBySeries = new Map();
  // With an as-of cutoff every series is read, because the map pool needs the vetoes of the whole stage.
  const seriesIds = [...new Set((asOf ? games : wantedGames).map((g) => g.series_id))];
  let n = 0;
  for (const id of seriesIds) {
    const p = join(CACHE, `${id}.json`);
    let s = null;
    if (existsSync(p)) {
      try {
        const cached = JSON.parse(await readFile(p, "utf8"));
        if (cached.v === CACHE_VERSION) s = cached;
      } catch {
        /* re-read */
      }
    }
    if (!s) {
      const sr = seriesById.get(id);
      s = await readSeries({ dir, seriesId: id, feed: sr.file, supplement: sr.ability_supplement || null });
      await writeFile(p, JSON.stringify(s));
    }
    if (asOf) vetoesBySeries.set(id, s.vetoes.map(([, , map]) => ({ map })));
    for (const r of s.rounds) {
      if (!gameIds.has(r.g)) continue;
      if (!rounds.has(r.g)) rounds.set(r.g, []);
      rounds.get(r.g).push(r);
    }
    for (const c of s.casts) {
      if (!gameIds.has(c[0])) continue;
      if (!casts.has(c[0])) casts.set(c[0], []);
      casts.get(c[0]).push(c);
    }
    if (++n % 10 === 0 || n === seriesIds.length) console.log(`  ${n}/${seriesIds.length} series read`);
  }

  const { callouts, abilityName } = await loadMeta();
  // Last lineup and map pool (only with an as-of cutoff; otherwise unknown).
  const rosterByGame = new Map();
  for (const r of rosters) {
    if (!rosterByGame.has(r.game_id)) rosterByGame.set(r.game_id, []);
    rosterByGame.get(r.game_id).push({ team_id: r.team_id, player_id: r.player_id });
  }
  const seriesInfo = new Map(series.map((sr) => [sr.series_id, { event: sr.event }]));
  await mkdir(out, { recursive: true });
  let total = 0;
  let bytes = 0;
  const allViolations = [];
  const skipped = { unknownSideRounds: 0, noSideRounds: 0 };
  for (const teamId of teamIds) {
    const tg = wantedGames.filter((g) => g.team1_id === teamId || g.team2_id === teamId);
    if (!tg.length) continue;
    const roster = new Map(tg.map((g) => [g.game_id, rosterByGameTeam.get(`${g.game_id}|${teamId}`) ?? []]));
    const teamContext = asOf
      ? buildContext({ teamId, cutoffUtc: asOf.cutoff_utc, series: seriesInfo, games, rosters: rosterByGame, vetoes: vetoesBySeries })
      : null;
    const { file, violations, stats } = buildTeamAggregates({ teamId, games: tg, rounds, casts, roster, callouts, abilityName, asOf, teamContext });
    skipped.unknownSideRounds += stats.unknownSideRounds;
    skipped.noSideRounds += stats.noSideRounds;
    allViolations.push(...violations.map((v) => `${teamId}: ${v}`));
    const json = JSON.stringify(file);
    if (json.length > 900_000) console.warn(`  team ${teamId}: ${Math.round(json.length / 1024)} KB, close to the 1 MB limit`);
    await writeFile(join(out, `${teamId}.json`), json);
    total++;
    bytes += json.length;
  }
  console.log(`Rounds skipped: ${skipped.unknownSideRounds} with an unrecognised side value, ${skipped.noSideRounds} with no side for the team`);
  console.log(`Wrote ${total} team files, ${Math.round(bytes / 1024)} KB in total, to ${out}`);
  if (allViolations.length) {
    console.warn(`${allViolations.length} players left out because their counts were impossible:`);
    for (const v of allViolations.slice(0, 20)) console.warn(`  ${v}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
