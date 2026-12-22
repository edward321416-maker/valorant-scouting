// Builds a shared, local, drop-in "as-of view" of STL_DATA_DIR containing ONLY matches
// in the requested (leagues, season) scope that fully ended before a target series started.
//
// Uses Node 24+ built-ins only, hard links (fs.linkSync) for included feeds/supplements,
// and recomputes all summary CSVs from included rows so no future transfers, renames, or
// match outcomes can leak.
//
//   node pipeline/match_cutoff.mjs --target-series <id> --league "VCT Americas" --season 2025 --out D:/Temp/c9-asof-views/<id>

import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";
import { dataDir, leagueOf, readCsv, seasonOf } from "./c9_vct_matchup_summary.mjs";

export const ASOF_SCHEMA_VERSION = 1;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);

const END_FEED_NEEDLES = [
  '"type":"team-won-series"',
  '"type":"team-!won-series"',
  '"type":"series-ended-game"',
  '"type":"series-!ended-game"',
];

const MANAGED_TOP_ENTRIES = new Set(["asof.json", "meta", "val", "val-ability-supplements"]);

function isTruthyFlag(val) {
  return val === true || val === "True" || val === "true" || val === "1";
}

function cmpAsc(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Parse ISO-like timestamps strictly as UTC (zoneless timestamps are UTC, NEVER local TZ).
export function parseUtcTimestampMs(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;

  const dateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const ms = Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isFinite(ms) ? ms : null;
  }

  const dt = s.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (!dt) return null;

  const frac = dt[7] ? `.${dt[7].slice(0, 3).padEnd(3, "0")}` : "";
  let zone = dt[8] ? dt[8].toUpperCase() : "Z";
  if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const normalized = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6]}${frac}${zone}`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

export function computeCutoff(targetSeriesRow, targetGames) {
  if (!targetSeriesRow) throw new Error("Target series row is required.");
  const schedMs = parseUtcTimestampMs(targetSeriesRow.scheduled_start);

  const validStarts = [];
  for (const g of targetGames ?? []) {
    if (g.title != null && g.title !== "val") continue;
    if (!isTruthyFlag(g.session_valid)) continue;
    const ms = parseUtcTimestampMs(g.started_at);
    if (ms != null) validStarts.push(ms);
  }
  const firstGameMs = validStarts.length > 0 ? Math.min(...validStarts) : null;

  if (schedMs == null && firstGameMs == null) {
    throw new Error(
      `Cannot determine cutoff for target series "${targetSeriesRow.series_id}": both scheduled_start and valid game started_at are missing.`,
    );
  }

  let cutoffMs;
  let cutoffSource;
  if (schedMs != null && (firstGameMs == null || schedMs <= firstGameMs)) {
    cutoffMs = schedMs;
    cutoffSource = "scheduled_start";
  } else {
    cutoffMs = firstGameMs;
    cutoffSource = "first_game_started_at";
  }

  return {
    cutoff_ms: cutoffMs,
    cutoff_utc: new Date(cutoffMs).toISOString(),
    cutoff_source: cutoffSource,
  };
}

// Pure event extractor for series end timestamps (respecting "!" cancellations).
export function extractSeriesEndFromEnvelopes(envelopes, validGameIds = []) {
  const wonSeries = []; // { actorId, ms }
  const endedGames = new Map(); // gameId -> ms

  for (const env of envelopes) {
    const occMs = parseUtcTimestampMs(env?.occurredAt);
    for (const e of env?.events ?? []) {
      const type = e?.type;
      if (type === "team-won-series") {
        if (occMs != null) {
          wonSeries.push({ actorId: e.actor?.id != null ? String(e.actor.id) : null, ms: occMs });
        }
      } else if (type === "team-!won-series") {
        const actorId = e.actor?.id != null ? String(e.actor.id) : null;
        let idx = -1;
        for (let i = wonSeries.length - 1; i >= 0; i--) {
          if (actorId == null || wonSeries[i].actorId === actorId) {
            idx = i;
            break;
          }
        }
        if (idx >= 0) wonSeries.splice(idx, 1);
      } else if (type === "series-ended-game") {
        const gid = e.target?.id != null ? String(e.target.id) : e.target?.state?.id != null ? String(e.target.state.id) : null;
        if (gid && occMs != null) endedGames.set(gid, occMs);
      } else if (type === "series-!ended-game") {
        const gid = e.target?.id != null ? String(e.target.id) : e.target?.state?.id != null ? String(e.target.state.id) : null;
        if (gid) endedGames.delete(gid);
      }
    }
  }

  if (wonSeries.length > 0) {
    return {
      end_ms: Math.max(...wonSeries.map((x) => x.ms)),
      source: "team-won-series",
    };
  }

  if (validGameIds.length > 0 && validGameIds.every((gid) => endedGames.has(String(gid)))) {
    return {
      end_ms: Math.max(...validGameIds.map((gid) => endedGames.get(String(gid)))),
      source: "series-ended-game",
    };
  }

  return { end_ms: null, source: null };
}

async function readSeriesEndFromFeed(feedPath, validGameIds) {
  if (!existsSync(feedPath)) return { end_ms: null, source: null };
  const envelopes = [];
  const rl = createInterface({
    input: createReadStream(feedPath).pipe(createZstdDecompress()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line || !END_FEED_NEEDLES.some((n) => line.includes(n))) continue;
    envelopes.push(JSON.parse(line));
  }
  return extractSeriesEndFromEnvelopes(envelopes, validGameIds);
}

function normalizePathForCompare(p) {
  const resolved = resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isSameOrSubpath(child, parent) {
  const c = normalizePathForCompare(child);
  const p = normalizePathForCompare(parent);
  const rel = relative(p, c);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function assertSafeOutputDir(outDir, inputDir, repoRoot = REPO_ROOT) {
  if (!outDir || !String(outDir).trim()) {
    throw new Error("--out directory is required.");
  }
  const absOut = resolve(outDir);
  const absIn = resolve(inputDir);
  const absRepo = resolve(repoRoot);

  if (isSameOrSubpath(absOut, absRepo)) {
    throw new Error(`Refusing to write as-of view inside the repository: ${absOut}`);
  }
  if (isSameOrSubpath(absOut, absIn) || isSameOrSubpath(absIn, absOut)) {
    throw new Error(`Refusing to write as-of view inside or enclosing STL_DATA_DIR: ${absOut}`);
  }

  if (existsSync(absOut)) {
    const st = statSync(absOut);
    if (!st.isDirectory()) {
      throw new Error(`Output path exists and is not a directory: ${absOut}`);
    }
    const entries = readdirSync(absOut);
    if (entries.length > 0) {
      const asofPath = join(absOut, "asof.json");
      let ownedByTool = false;
      if (existsSync(asofPath) && entries.every((name) => MANAGED_TOP_ENTRIES.has(name))) {
        try {
          const parsed = JSON.parse(readFileSync(asofPath, "utf8"));
          ownedByTool =
            parsed?.schema === ASOF_SCHEMA_VERSION &&
            typeof parsed?.target_series_id === "string" &&
            typeof parsed?.fingerprint === "string";
        } catch {
          ownedByTool = false;
        }
      }
      if (!ownedByTool) {
        throw new Error(
          `Refusing to write into non-empty folder not created by match_cutoff.mjs: ${absOut}`,
        );
      }
    }
  }
}

function escapeCsvCell(val) {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes(LF) || s.includes(CR)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function writeCsvFile(filePath, headers, rows) {
  mkdirSync(dirname(filePath), { recursive: true });
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(headers.map((h) => escapeCsvCell(r[h])).join(","));
  }
  writeFileSync(filePath, `${lines.join(LF)}${LF}`, "utf8");
}

function readCsvHeaders(filePath) {
  const firstLine = readFileSync(filePath, "utf8").split(CR).join("").split(LF)[0] ?? "";
  return firstLine ? firstLine.split(",") : [];
}

function recomputeTeamsRows(includedGames, includedSeriesById) {
  // Sort chronologically by started_at (UTC ms), tie-break by game_id.
  const ordered = [...includedGames].sort((a, b) => {
    const am = parseUtcTimestampMs(a.started_at) ?? 0;
    const bm = parseUtcTimestampMs(b.started_at) ?? 0;
    return am - bm || cmpAsc(String(a.game_id), String(b.game_id));
  });

  const byTeam = new Map();
  for (const g of ordered) {
    const s = includedSeriesById.get(String(g.series_id));
    const seenTs = g.started_at || s?.scheduled_start || "";
    const seenMs = parseUtcTimestampMs(seenTs) ?? 0;
    for (const [id, name] of [
      [String(g.team1_id), String(g.team1_name ?? "")],
      [String(g.team2_id), String(g.team2_name ?? "")],
    ]) {
      if (!id) continue;
      if (!byTeam.has(id)) {
        byTeam.set(id, {
          team_id: id,
          latest_name: name || id,
          names: new Set(),
          series: new Set(),
          events: new Set(),
          first_ms: seenMs,
          first_seen: seenTs,
          last_ms: seenMs,
          last_seen: seenTs,
        });
      }
      const rec = byTeam.get(id);
      if (name) {
        rec.names.add(name);
        rec.latest_name = name;
      }
      rec.series.add(String(g.series_id));
      if (s?.event) rec.events.add(String(s.event));
      if (seenTs && (!rec.first_seen || seenMs < rec.first_ms)) {
        rec.first_ms = seenMs;
        rec.first_seen = seenTs;
      }
      if (seenTs && (!rec.last_seen || seenMs >= rec.last_ms)) {
        rec.last_ms = seenMs;
        rec.last_seen = seenTs;
      }
    }
  }

  return [...byTeam.values()]
    .sort((a, b) => cmpAsc(a.team_id, b.team_id))
    .map((rec) => {
      const others = [...rec.names].filter((n) => n !== rec.latest_name).sort(cmpAsc);
      return {
        title: "val",
        team_id: rec.team_id,
        name: rec.latest_name,
        other_names: others.join("; "),
        series_count: String(rec.series.size),
        events: [...rec.events].sort(cmpAsc).join("; "),
        first_seen: rec.first_seen,
        last_seen: rec.last_seen,
      };
    });
}

/**
 * The two teams of the target series always have a row, even before their first match in scope: the schedule names
 * them before the match. A team added here has its id and name only, 0 series and no events or dates. Teams already
 * in the rows are left as they are, so a view where both teams played before is unchanged.
 */
export function withTargetTeams(teamRows, targetGames) {
  const have = new Set(teamRows.map((r) => String(r.team_id)));
  const add = new Map();
  for (const g of targetGames ?? []) {
    for (const [id, name] of [
      [String(g.team1_id ?? ""), String(g.team1_name ?? "")],
      [String(g.team2_id ?? ""), String(g.team2_name ?? "")],
    ]) {
      if (!id || have.has(id) || add.has(id)) continue;
      add.set(id, { title: "val", team_id: id, name: name || id, other_names: "", series_count: "0", events: "", first_seen: "", last_seen: "" });
    }
  }
  if (add.size === 0) return teamRows;
  return [...teamRows, ...add.values()].sort((a, b) => cmpAsc(String(a.team_id), String(b.team_id)));
}

function recomputePlayersRows(includedRosters, includedGameById) {
  const ordered = [...includedRosters].sort((a, b) => {
    const ag = includedGameById.get(String(a.game_id));
    const bg = includedGameById.get(String(b.game_id));
    const am = parseUtcTimestampMs(ag?.started_at) ?? 0;
    const bm = parseUtcTimestampMs(bg?.started_at) ?? 0;
    return am - bm || cmpAsc(String(a.game_id), String(b.game_id)) || cmpAsc(String(a.player_id), String(b.player_id));
  });

  const byPlayer = new Map();
  for (const r of ordered) {
    const pid = String(r.player_id ?? "");
    if (!pid) continue;
    const g = includedGameById.get(String(r.game_id));
    const seenTs = g?.started_at ?? "";
    const seenMs = parseUtcTimestampMs(seenTs) ?? 0;
    const pname = String(r.player_name ?? "");
    const tid = String(r.team_id ?? "");
    const tname = String(r.team_name ?? "");

    if (!byPlayer.has(pid)) {
      byPlayer.set(pid, {
        player_id: pid,
        latest_name: pname || pid,
        names: new Set(),
        latest_team_id: tid,
        latest_team_name: tname,
        team_ids: new Set(),
        series: new Set(),
        first_ms: seenMs,
        first_seen: seenTs,
        last_ms: seenMs,
        last_seen: seenTs,
      });
    }
    const rec = byPlayer.get(pid);
    if (pname) {
      rec.names.add(pname);
      rec.latest_name = pname;
    }
    if (tid) {
      rec.team_ids.add(tid);
      rec.latest_team_id = tid;
      rec.latest_team_name = tname;
    }
    rec.series.add(String(r.series_id));
    if (seenTs && (!rec.first_seen || seenMs < rec.first_ms)) {
      rec.first_ms = seenMs;
      rec.first_seen = seenTs;
    }
    if (seenTs && (!rec.last_seen || seenMs >= rec.last_ms)) {
      rec.last_ms = seenMs;
      rec.last_seen = seenTs;
    }
  }

  return [...byPlayer.values()]
    .sort((a, b) => cmpAsc(a.player_id, b.player_id))
    .map((rec) => {
      const others = [...rec.names].filter((n) => n !== rec.latest_name).sort(cmpAsc);
      return {
        title: "val",
        player_id: rec.player_id,
        name: rec.latest_name,
        other_names: others.join("; "),
        latest_team_id: rec.latest_team_id,
        latest_team_name: rec.latest_team_name,
        team_ids: [...rec.team_ids].sort(cmpAsc).join("; "),
        series_count: String(rec.series.size),
        first_seen: rec.first_seen,
        last_seen: rec.last_seen,
      };
    });
}

function recomputeTournamentsRows(origTournamentRows, includedSeriesRows) {
  const grouped = new Map(); // "<event>|<stage>" -> series[]
  for (const s of includedSeriesRows) {
    const key = `${s.event ?? ""}|${s.stage ?? ""}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(s);
  }

  const origMetaByKey = new Map();
  for (const t of origTournamentRows) {
    if (t.title && t.title !== "val") continue;
    const key = `${t.event ?? ""}|${t.stage ?? ""}`;
    if (!origMetaByKey.has(key)) origMetaByKey.set(key, t);
  }

  const out = [];
  for (const [key, list] of [...grouped.entries()].sort((a, b) => cmpAsc(a[0], b[0]))) {
    const orig = origMetaByKey.get(key);
    const schedPairs = list
      .map((s) => ({ raw: s.scheduled_start ?? "", ms: parseUtcTimestampMs(s.scheduled_start) }))
      .filter((x) => x.raw && x.ms != null)
      .sort((a, b) => a.ms - b.ms);
    out.push({
      title: "val",
      tournament_id: orig?.tournament_id ?? "",
      tournament_name: orig?.tournament_name ?? `${list[0].event} - ${list[0].stage}`,
      event: list[0].event ?? "",
      event_tournament_id: orig?.event_tournament_id ?? "",
      stage: list[0].stage ?? "",
      series_count: String(list.length),
      first_scheduled: schedPairs[0]?.raw ?? "",
      last_scheduled: schedPairs.at(-1)?.raw ?? "",
    });
  }
  return out;
}

function recomputeCharactersRows(includedRosters) {
  const byChar = new Map();
  for (const r of includedRosters) {
    const cid = String(r.character_id ?? "");
    const cname = String(r.character_name ?? "");
    const key = cid || cname;
    if (!key) continue;
    if (!byChar.has(key)) {
      byChar.set(key, { character_id: cid, name: cname, games: new Set() });
    }
    const rec = byChar.get(key);
    if (!rec.name && cname) rec.name = cname;
    rec.games.add(String(r.game_id));
  }
  return [...byChar.values()]
    .sort((a, b) => cmpAsc(a.character_id || a.name, b.character_id || b.name))
    .map((rec) => ({
      title: "val",
      character_id: rec.character_id,
      name: rec.name,
      games_played: String(rec.games.size),
    }));
}

export function computeFingerprint(targetSeriesId, cutoffUtc, includedGameIds) {
  const sortedGameIds = [...includedGameIds].map(String).sort(cmpAsc);
  const payload = [String(targetSeriesId), String(cutoffUtc), ...sortedGameIds].join(LF);
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export async function buildAsOfView({
  inputDir,
  outDir,
  targetSeriesId,
  leagues,
  season,
  repoRoot = REPO_ROOT,
}) {
  const targetId = String(targetSeriesId ?? "").trim();
  if (!targetId) throw new Error("--target-series is required.");

  const scopeLeagues = [...new Set((leagues ?? []).map((l) => String(l ?? "").trim()).filter(Boolean))];
  if (scopeLeagues.length === 0) throw new Error("At least one --league is required.");

  const seasonNum = Number(season);
  if (!Number.isInteger(seasonNum) || seasonNum < 2000 || seasonNum > 2100) {
    throw new Error(`Invalid --season: ${season}`);
  }
  const seasonStr = String(seasonNum);
  const leagueSet = new Set(scopeLeagues);

  const absIn = resolve(inputDir);
  const absOut = resolve(outDir);
  assertSafeOutputDir(absOut, absIn, repoRoot);

  const seriesPath = join(absIn, "val", "series.csv");
  const gamesPath = join(absIn, "meta", "games.csv");
  const rostersPath = join(absIn, "meta", "rosters.csv");
  const tournamentsPath = join(absIn, "meta", "tournaments.csv");

  const seriesHeaders = readCsvHeaders(seriesPath);
  const gamesHeaders = readCsvHeaders(gamesPath);
  const rostersHeaders = existsSync(rostersPath) ? readCsvHeaders(rostersPath) : [];

  const allSeries = readCsv(seriesPath);
  const allGames = readCsv(gamesPath);
  const allRosters = existsSync(rostersPath) ? readCsv(rostersPath) : [];
  const origTournaments = existsSync(tournamentsPath) ? readCsv(tournamentsPath) : [];

  const targetSeriesRow = allSeries.find((s) => String(s.series_id) === targetId);
  if (!targetSeriesRow) {
    throw new Error(`Target series "${targetId}" not found in ${seriesPath}.`);
  }

  const gamesBySeries = new Map();
  for (const g of allGames) {
    const sid = String(g.series_id ?? "");
    if (!gamesBySeries.has(sid)) gamesBySeries.set(sid, []);
    gamesBySeries.get(sid).push(g);
  }

  const cutoff = computeCutoff(targetSeriesRow, gamesBySeries.get(targetId) ?? []);

  const exclusions = {
    target: 0,
    out_of_scope: 0,
    after_cutoff: 0,
    not_ended: 0,
    unknown_end: 0,
    invalid: 0,
  };
  const unknownEndSeries = [];
  const includedSeriesRows = [];
  const includedGames = [];

  for (const s of allSeries) {
    const sid = String(s.series_id ?? "");
    if (sid === targetId) {
      exclusions.target++;
      continue;
    }

    const sGamesAll = gamesBySeries.get(sid) ?? [];
    const sValidGames = sGamesAll.filter((g) => {
      if (g.title != null && g.title !== "val") return false;
      if (!isTruthyFlag(g.session_valid) || !isTruthyFlag(g.finished)) return false;
      const t1 = String(g.team1_id ?? "");
      const t2 = String(g.team2_id ?? "");
      const w = String(g.winner_team_id ?? "");
      const map = String(g.map ?? "").trim();
      return Boolean(t1 && t2 && t1 !== t2 && map && (w === t1 || w === t2));
    });

    const firstStartRaw = sValidGames[0]?.started_at ?? sGamesAll[0]?.started_at ?? "";
    const sLeague = leagueOf(s.event);
    const sSeason = seasonOf(s.event, firstStartRaw, s.scheduled_start);
    if (!leagueSet.has(sLeague) || sSeason !== seasonStr) {
      exclusions.out_of_scope++;
      continue;
    }

    if (sValidGames.length === 0) {
      exclusions.invalid++;
      continue;
    }

    const startMsList = sValidGames.map((g) => parseUtcTimestampMs(g.started_at));
    if (startMsList.some((ms) => ms == null)) {
      exclusions.unknown_end++;
      unknownEndSeries.push(sid);
      continue;
    }

    const firstGameMs = Math.min(...startMsList);
    const lastGameMs = Math.max(...startMsList);

    if (firstGameMs >= cutoff.cutoff_ms) {
      exclusions.after_cutoff++;
      continue;
    }
    if (lastGameMs >= cutoff.cutoff_ms) {
      exclusions.not_ended++;
      continue;
    }

    if (cutoff.cutoff_ms - lastGameMs > TWENTY_FOUR_HOURS_MS) {
      includedSeriesRows.push(s);
      includedGames.push(...sValidGames);
      continue;
    }

    // Within 24h of cutoff: verify exact series end from that feed (never guess).
    const feedPath = s.file ? join(absIn, s.file) : "";
    const validGameIds = sValidGames.map((g) => String(g.game_id));
    const endInfo = feedPath ? await readSeriesEndFromFeed(feedPath, validGameIds) : { end_ms: null, source: null };
    if (endInfo.end_ms == null) {
      exclusions.unknown_end++;
      unknownEndSeries.push(sid);
      continue;
    }
    if (endInfo.end_ms < cutoff.cutoff_ms) {
      includedSeriesRows.push(s);
      includedGames.push(...sValidGames);
    } else {
      exclusions.not_ended++;
    }
  }

  const includedSeriesById = new Map(includedSeriesRows.map((s) => [String(s.series_id), s]));
  const includedGameById = new Map(includedGames.map((g) => [String(g.game_id), g]));

  const includedRosters = allRosters.filter(
    (r) =>
      (r.title == null || r.title === "val") &&
      includedSeriesById.has(String(r.series_id ?? "")) &&
      includedGameById.has(String(r.game_id ?? "")),
  );

  const recomputedTeams = withTargetTeams(recomputeTeamsRows(includedGames, includedSeriesById), gamesBySeries.get(targetId) ?? []);
  const recomputedPlayers = recomputePlayersRows(includedRosters, includedGameById);
  const recomputedTournaments = recomputeTournamentsRows(origTournaments, includedSeriesRows);
  const recomputedCharacters = recomputeCharactersRows(includedRosters);

  // Clean previous tool-managed view contents if overwriting a previously created view dir.
  mkdirSync(absOut, { recursive: true });
  for (const name of MANAGED_TOP_ENTRIES) {
    const p = join(absOut, name);
    if (existsSync(p)) rmSync(p, { recursive: true, force: true });
  }
  mkdirSync(join(absOut, "meta"), { recursive: true });
  mkdirSync(join(absOut, "val"), { recursive: true });

  // Write filtered and recomputed CSVs.
  writeCsvFile(
    join(absOut, "val", "series.csv"),
    seriesHeaders.length ? seriesHeaders : ["series_id", "event", "stage", "scheduled_start", "teams", "file", "ability_supplement"],
    includedSeriesRows,
  );
  writeCsvFile(join(absOut, "meta", "games.csv"), gamesHeaders, includedGames);
  if (rostersHeaders.length) {
    writeCsvFile(join(absOut, "meta", "rosters.csv"), rostersHeaders, includedRosters);
  }
  writeCsvFile(
    join(absOut, "meta", "teams.csv"),
    ["title", "team_id", "name", "other_names", "series_count", "events", "first_seen", "last_seen"],
    recomputedTeams,
  );
  writeCsvFile(
    join(absOut, "meta", "players.csv"),
    ["title", "player_id", "name", "other_names", "latest_team_id", "latest_team_name", "team_ids", "series_count", "first_seen", "last_seen"],
    recomputedPlayers,
  );
  writeCsvFile(
    join(absOut, "meta", "tournaments.csv"),
    ["title", "tournament_id", "tournament_name", "event", "event_tournament_id", "stage", "series_count", "first_scheduled", "last_scheduled"],
    recomputedTournaments,
  );
  writeCsvFile(
    join(absOut, "meta", "characters.csv"),
    ["title", "character_id", "name", "games_played"],
    recomputedCharacters,
  );

  // Hard-link ONLY included feeds and supplements (fs.linkSync, same drive; never junctions/symlinks).
  let hardlinkedFeeds = 0;
  let hardlinkedSupplements = 0;
  for (const s of includedSeriesRows) {
    if (s.file) {
      const srcFeed = join(absIn, s.file);
      const dstFeed = join(absOut, s.file);
      if (!existsSync(srcFeed)) {
        throw new Error(`Missing feed file for included series "${s.series_id}": ${srcFeed}`);
      }
      mkdirSync(dirname(dstFeed), { recursive: true });
      linkSync(srcFeed, dstFeed);
      hardlinkedFeeds++;
    }
    if (s.ability_supplement) {
      const srcSupp = join(absIn, s.ability_supplement);
      if (existsSync(srcSupp)) {
        const dstSupp = join(absOut, s.ability_supplement);
        mkdirSync(dirname(dstSupp), { recursive: true });
        linkSync(srcSupp, dstSupp);
        hardlinkedSupplements++;
      }
    }
  }

  const fingerprint = computeFingerprint(
    targetId,
    cutoff.cutoff_utc,
    includedGames.map((g) => g.game_id),
  );

  const asOf = {
    schema: ASOF_SCHEMA_VERSION,
    target_series_id: targetId,
    cutoff_utc: cutoff.cutoff_utc,
    cutoff_source: cutoff.cutoff_source,
    scope: {
      leagues: scopeLeagues,
      season: seasonNum,
    },
    included_series: includedSeriesRows.length,
    included_games: includedGames.length,
    fingerprint,
  };

  writeFileSync(join(absOut, "asof.json"), `${JSON.stringify(asOf, null, 2)}${LF}`, "utf8");

  return {
    as_of: asOf,
    exclusions,
    unknown_end_series: unknownEndSeries,
    recomputed_summary_tables: ["teams.csv", "players.csv", "tournaments.csv", "characters.csv"],
    hardlinked_feeds: hardlinkedFeeds,
    hardlinked_supplements: hardlinkedSupplements,
    out_dir: absOut,
  };
}

function parseCliArgs(argv) {
  let targetSeriesId = null;
  const leagues = [];
  let season = null;
  let outDir = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target-series" && argv[i + 1]) targetSeriesId = argv[++i];
    else if (arg === "--league" && argv[i + 1]) leagues.push(argv[++i]);
    else if (arg === "--season" && argv[i + 1]) season = argv[++i];
    else if (arg === "--out" && argv[i + 1]) outDir = argv[++i];
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }

  return { targetSeriesId, leagues, season, outDir };
}

async function runCli() {
  const { targetSeriesId, leagues, season, outDir } = parseCliArgs(process.argv.slice(2));
  const inputDir = dataDir();
  const result = await buildAsOfView({
    inputDir,
    outDir,
    targetSeriesId,
    leagues,
    season,
  });
  console.log(JSON.stringify(result, null, 2));
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
