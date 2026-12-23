// Additive, lightweight C9 VCT map matchup summary builder (supplemental aggregate for B).
//
// Keeps v2 web snapshots and shared entrypoints untouched. Uses Node 24+ built-ins only.
// Reads GRID metadata/feeds locally via STL_DATA_DIR (or ../stl-hackathon-2026-grid-starter)
// and writes a small aggregate JSON outside tracked snapshot paths (default: pipeline/out/c9-vct-matchup-summary.json).
//
//   node pipeline/c9_vct_matchup_summary.mjs
//   node pipeline/c9_vct_matchup_summary.mjs --out D:\Temp\c9-vct-matchup-summary.json

import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";

export const SUPPLEMENTAL_SCHEMA = "c9-vct-map-matchup-summary/v1-draft";
export const C9_VCT_TEAM_ID = "79";
export const C9_GC_TEAM_ID = "3429";
export const DEFAULT_LEAGUE = "VCT Americas";
export const DEFAULT_SEASON = "2025";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT = join(REPO_ROOT, "pipeline", "out", "c9-vct-matchup-summary.json");

const FEED_NEEDLES = [
  '"type":"tournament-started-series"',
  '"type":"series-started-game"',
  '"type":"game-started-round"',
  '"type":"game-!started-round"',
  '"type":"series-!started-game"',
  '"type":"round-ended-freezetime"',
  '"type":"team-banned-map"',
  '"type":"team-!banned-map"',
  '"type":"team-picked-map"',
  '"type":"team-!picked-map"',
  '"type":"series-picked-map"',
  '"type":"series-!picked-map"',
  '"format":',
];

// Official VCT 7-map veto templates (A = first team to act, B = second team, D = series decider).
const VETO_TEMPLATES = {
  "best-of-3": [["BA", "BB", "PA", "PB", "BA", "BB", "D"]],
  "best-of-5": [
    // Standard Bo5 (Lower Final): 1 ban each, 2 picks each, decider.
    ["BA", "BB", "PA", "PB", "PA", "PB", "D"],
    // Upper-bracket Grand Final Bo5: upper team gets 2 bans, 2 picks each, decider.
    ["BA", "BA", "PA", "PB", "PA", "PB", "D"],
  ],
};

export function dataDir() {
  const raw = process.env.STL_DATA_DIR || "../stl-hackathon-2026-grid-starter";
  const p = isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
  if (!existsSync(p) || !statSync(p).isDirectory()) {
    throw new Error(
      `GRID data folder not found: ${p}. Set STL_DATA_DIR or clone the starter repo next to this repo.`,
    );
  }
  return p;
}

// Same RFC-4180 CSV reader convention as pipeline/build_web_snapshots.mjs.
export function readCsv(path) {
  const CR = String.fromCharCode(13);
  const LF = String.fromCharCode(10);
  const text = readFileSync(path, "utf8").split(CR).join("");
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
    } else if (ch === LF) {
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
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// Same league classifier convention as pipeline/build_web_snapshots.mjs.
export function leagueOf(event) {
  const ev = String(event ?? "");
  if (/^VCT Americas/.test(ev)) return "VCT Americas";
  if (/Masters/.test(ev)) return "Masters Toronto";
  const m = ev.match(/^Game Changers (\w+)/);
  if (!m) return "Other";
  const region = { NA: "NA", BR: "Brazil", LATAM: "LATAM", EMEA: "EMEA", Championship: "Championship" }[m[1]];
  return `Game Changers ${region ?? "Asia-Pacific"}`;
}

export function isGameChangersLeague(league) {
  return String(league ?? "").startsWith("Game Changers");
}

export function seasonOf(event, startedAt, scheduledStart) {
  const evMatch = String(event ?? "").match(/\b(20\d{2})\b/);
  if (evMatch) return evMatch[1];
  for (const ts of [startedAt, scheduledStart]) {
    const m = String(ts ?? "").match(/^(20\d{2})-/);
    if (m) return m[1];
  }
  return "unknown";
}

export function normalizeSeriesFormat(raw) {
  if (!raw) return "unknown";
  const val = typeof raw === "string" ? raw : raw.nameShortened || raw.name || "";
  const s = String(val).trim().toLowerCase();
  if (s === "best-of-3" || s === "bo3") return "best-of-3";
  if (s === "best-of-5" || s === "bo5") return "best-of-5";
  if (s === "best-of-1" || s === "bo1") return "best-of-1";
  return "unknown";
}

function normalizeMap(name) {
  return String(name ?? "").trim().toLowerCase();
}

function normalizeSide(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "attacker" || s === "attack") return "attack";
  if (s === "defender" || s === "defense") return "defense";
  return null;
}

function isTruthyFlag(val) {
  return val === true || val === "True" || val === "true" || val === "1";
}

export function makeUnknownRate() {
  return { status: "unknown", wins: null, losses: null, played: 0, rate: null, pct: null };
}

export function buildRate(wins, played) {
  if (!Number.isFinite(wins) || !Number.isFinite(played) || played <= 0 || wins < 0 || wins > played) {
    return makeUnknownRate();
  }
  const rate = wins / played;
  return { status: "available", wins, losses: played - wins, played, rate, pct: Math.round(rate * 100) };
}

function makeUnknownFirstSide(totalGames = 0) {
  return {
    coverage: { verified_games: 0, unknown_games: totalGames, total_games: totalGames },
    attack_start: makeUnknownRate(),
    defense_start: makeUnknownRate(),
  };
}

function emptyVetoBucket() {
  return {
    total_series: 0,
    series_with_explicit_veto: 0,
    complete_series: 0,
    partial_series: 0,
    unexpected_series: 0,
    missing_series: 0,
  };
}

function addToVetoBucket(bucket, status) {
  bucket.total_series++;
  if (status === "missing") {
    bucket.missing_series++;
  } else {
    bucket.series_with_explicit_veto++;
    if (status === "complete") bucket.complete_series++;
    else if (status === "partial") bucket.partial_series++;
    else bucket.unexpected_series++;
  }
}

function makeEmptyTeamVetoForMap(status, coverage) {
  return {
    status,
    completeness:
      coverage.series_with_explicit_veto === 0
        ? "missing"
        : coverage.complete_series === coverage.total_series
          ? "complete"
          : "incomplete",
    coverage: { ...coverage },
    observed_in_complete_series: 0,
    observed_in_incomplete_series: 0,
    bans: null,
    picks: null,
    deciders: null,
    banned_against: null,
    picked_against: null,
  };
}

function makeEmptyH2hVetoForMap(status, coverage) {
  return {
    status,
    completeness:
      coverage.series_with_explicit_veto === 0
        ? "missing"
        : coverage.complete_series === coverage.total_series
          ? "complete"
          : "incomplete",
    coverage: { ...coverage },
    observed_in_complete_series: 0,
    observed_in_incomplete_series: 0,
    c9_bans: null,
    c9_picks: null,
    opponent_bans: null,
    opponent_picks: null,
    deciders: null,
  };
}

// Pure event accumulator for unit tests and zstd streaming alike.
export function createSeriesFeedExtractor() {
  const firstSidesByGame = new Map(); // game_id -> { [team_id]: "attack" | "defense" }
  const vetoActions = []; // deduplicated active actions respecting cancellations/replays
  let duplicateEventsDeduplicated = 0;
  let cancellationsApplied = 0;
  let format = "unknown";
  let currentGame = null;

  function findActiveVetoIndex(action, teamId, map) {
    for (let i = vetoActions.length - 1; i >= 0; i--) {
      const a = vetoActions[i];
      if (a.action === action && a.team_id === teamId && a.map === map) return i;
    }
    return -1;
  }

  function pushVetoAction(action, teamId, map) {
    if (!map) return;
    if (action !== "decider" && !teamId) return;
    const normalizedTeam = action === "decider" ? null : teamId;
    if (findActiveVetoIndex(action, normalizedTeam, map) >= 0) {
      duplicateEventsDeduplicated++;
      return;
    }
    vetoActions.push({ action, team_id: normalizedTeam, map });
  }

  function cancelVetoAction(action, teamId, map) {
    if (!map) return;
    const normalizedTeam = action === "decider" ? null : teamId;
    const idx = findActiveVetoIndex(action, normalizedTeam, map);
    if (idx >= 0) {
      vetoActions.splice(idx, 1);
      cancellationsApplied++;
    }
  }

  function processEnvelope(env) {
    for (const e of env?.events ?? []) {
      const type = e?.type;
      if (format === "unknown") {
        const detected = normalizeSeriesFormat(e?.actor?.state?.format ?? e?.target?.state?.format);
        if (detected !== "unknown") format = detected;
      }

      if (type === "game-started-round") {
        currentGame = e.actor?.id ? String(e.actor.id) : currentGame;
      } else if (type === "series-!started-game") {
        const g = e.target?.id ? String(e.target.id) : null;
        if (g) firstSidesByGame.delete(g);
      } else if (type === "game-!started-round") {
        const g = e.actor?.id ? String(e.actor.id) : currentGame;
        const seq = e.target?.state?.sequenceNumber;
        // Only invalidate verified R1 when sequenceNumber === 1 is explicitly confirmed.
        if (g && seq === 1) firstSidesByGame.delete(g);
      } else if (type === "round-ended-freezetime" && currentGame) {
        const st = e.actor?.state;
        if (st?.sequenceNumber === 1) {
          const sides = {};
          for (const t of st.teams ?? []) {
            const side = normalizeSide(t?.side);
            if (t?.id != null && side) sides[String(t.id)] = side;
          }
          // Restarted round 1 overwrites the aborted attempt.
          firstSidesByGame.set(currentGame, sides);
        }
      } else if (type === "team-banned-map") {
        pushVetoAction("ban", e.actor?.id != null ? String(e.actor.id) : null, normalizeMap(e.target?.state?.name));
      } else if (type === "team-!banned-map") {
        cancelVetoAction("ban", e.actor?.id != null ? String(e.actor.id) : null, normalizeMap(e.target?.state?.name));
      } else if (type === "team-picked-map") {
        pushVetoAction("pick", e.actor?.id != null ? String(e.actor.id) : null, normalizeMap(e.target?.state?.name));
      } else if (type === "team-!picked-map") {
        cancelVetoAction("pick", e.actor?.id != null ? String(e.actor.id) : null, normalizeMap(e.target?.state?.name));
      } else if (type === "series-picked-map") {
        pushVetoAction("decider", null, normalizeMap(e.target?.state?.name));
      } else if (type === "series-!picked-map") {
        cancelVetoAction("decider", null, normalizeMap(e.target?.state?.name));
      }
    }
  }

  function finalize() {
    return {
      format,
      firstSidesByGame: Object.fromEntries(firstSidesByGame),
      veto: {
        format,
        has_explicit_veto: vetoActions.length > 0,
        duplicate_events_deduplicated: duplicateEventsDeduplicated,
        cancellations_applied: cancellationsApplied,
        actions: vetoActions.map((a) => ({ ...a })),
      },
    };
  }

  return { processEnvelope, finalize };
}

export async function extractSeriesFirstSidesAndVeto(feedPath) {
  const extractor = createSeriesFeedExtractor();
  const rl = createInterface({
    input: createReadStream(feedPath).pipe(createZstdDecompress()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line || !FEED_NEEDLES.some((needle) => line.includes(needle))) continue;
    extractor.processEnvelope(JSON.parse(line));
  }
  return extractor.finalize();
}

export function classifySeriesVeto({ rawVeto, seriesTeamIds = null, playedMaps = null }) {
  const format = normalizeSeriesFormat(rawVeto?.format);
  const rawActions = Array.isArray(rawVeto?.actions) ? rawVeto.actions : [];

  // Deduplicate exact (action, team_id, map) entries defensively if caller supplied raw actions directly.
  const actions = [];
  const seenExact = new Set();
  for (const a of rawActions) {
    const action = a?.action;
    if (action !== "ban" && action !== "pick" && action !== "decider") continue;
    const map = normalizeMap(a?.map);
    const teamId = action === "decider" ? null : a?.team_id != null ? String(a.team_id) : null;
    if (!map || (action !== "decider" && !teamId)) continue;
    const key = `${action}|${teamId ?? ""}|${map}`;
    if (seenExact.has(key)) continue;
    seenExact.add(key);
    actions.push({ action, team_id: teamId, map });
  }

  if (actions.length === 0) {
    return { status: "missing", format, reason: null, actions: [] };
  }

  const templates = VETO_TEMPLATES[format] ?? null;
  if (!templates) {
    return { status: "unexpected", format, reason: "unknown_format", actions };
  }

  // Every map in a valid veto sequence should appear at most once.
  const seenMaps = new Set();
  for (const a of actions) {
    if (seenMaps.has(a.map)) {
      return { status: "unexpected", format, reason: "duplicate_map", actions };
    }
    seenMaps.add(a.map);
  }

  // Validate team actors belong to the series when known.
  if (seriesTeamIds && seriesTeamIds.size === 2) {
    for (const a of actions) {
      if (a.team_id != null && !seriesTeamIds.has(a.team_id)) {
        return { status: "unexpected", format, reason: "unknown_team_actor", actions };
      }
    }
  }

  // Check if any valid played map in the series was explicitly marked banned.
  if (playedMaps && playedMaps.size > 0) {
    for (const a of actions) {
      if (a.action === "ban" && playedMaps.has(a.map)) {
        return { status: "unexpected", format, reason: "played_map_banned", actions };
      }
    }
  }

  // Anonymize acting teams in order of first appearance (A, B) and compare against format templates.
  const actorOrder = new Map();
  const tokens = [];
  for (const a of actions) {
    if (a.action === "decider") {
      tokens.push("D");
      continue;
    }
    if (!actorOrder.has(a.team_id)) {
      if (actorOrder.size >= 2) {
        return { status: "unexpected", format, reason: "more_than_two_actors", actions };
      }
      actorOrder.set(a.team_id, actorOrder.size === 0 ? "A" : "B");
    }
    const prefix = a.action === "ban" ? "B" : "P";
    tokens.push(`${prefix}${actorOrder.get(a.team_id)}`);
  }

  const matchesExact = templates.some(
    (tpl) => tpl.length === tokens.length && tpl.every((step, i) => step === tokens[i]),
  );
  if (matchesExact) {
    return { status: "complete", format, reason: null, actions };
  }

  const matchesPrefix =
    tokens.length < 7 &&
    templates.some((tpl) => tokens.length < tpl.length && tokens.every((step, i) => step === tpl[i]));
  if (matchesPrefix) {
    return { status: "partial", format, reason: "truncated_prefix", actions };
  }

  return { status: "unexpected", format, reason: "unexpected_sequence", actions };
}

// An early stop still records every ban if only picks or the decider are missing.
export function allBansRecorded(classified) {
  if (classified.status === "complete") return true;
  if (classified.status !== "partial") return false;
  const actors = new Map();
  const tokens = classified.actions.map((a) => {
    if (a.action === "decider") return "D";
    if (!actors.has(a.team_id)) actors.set(a.team_id, actors.size === 0 ? "A" : "B");
    return `${a.action === "ban" ? "B" : "P"}${actors.get(a.team_id)}`;
  });
  const matches = (VETO_TEMPLATES[classified.format] ?? []).filter(
    (tpl) => tokens.length < tpl.length && tokens.every((step, i) => step === tpl[i]),
  );
  return matches.length > 0 && matches.every((tpl) => tpl.slice(tokens.length).every((step) => !step.startsWith("B")));
}

function getVerifiedFirstSide(firstSidesByGame, gameId, teamId, opponentId) {
  const sides = firstSidesByGame instanceof Map ? firstSidesByGame.get(gameId) : firstSidesByGame?.[gameId];
  if (!sides) return null;
  const s1 = normalizeSide(sides[teamId]);
  const s2 = normalizeSide(sides[opponentId]);
  if (!s1 || !s2 || s1 === s2) return null;
  return s1;
}

function getRawSeriesVeto(vetoBySeries, seriesId) {
  return vetoBySeries instanceof Map ? vetoBySeries.get(seriesId) : vetoBySeries?.[seriesId];
}

function computeTeamMapRecord(gamesForTeamOnMap, teamId, firstSidesByGame) {
  if (!gamesForTeamOnMap || gamesForTeamOnMap.length === 0) {
    return {
      status: "unknown",
      map_record: makeUnknownRate(),
      first_side: makeUnknownFirstSide(0),
    };
  }
  let wins = 0;
  let verified = 0;
  let unknown = 0;
  let atkPlayed = 0;
  let atkWins = 0;
  let defPlayed = 0;
  let defWins = 0;

  for (const g of gamesForTeamOnMap) {
    const oppId = g.team1_id === teamId ? g.team2_id : g.team1_id;
    const won = g.winner_team_id === teamId;
    if (won) wins++;
    const firstSide = getVerifiedFirstSide(firstSidesByGame, g.game_id, teamId, oppId);
    if (firstSide === "attack") {
      verified++;
      atkPlayed++;
      if (won) atkWins++;
    } else if (firstSide === "defense") {
      verified++;
      defPlayed++;
      if (won) defWins++;
    } else {
      unknown++;
    }
  }

  return {
    status: "available",
    map_record: buildRate(wins, gamesForTeamOnMap.length),
    first_side: {
      coverage: {
        verified_games: verified,
        unknown_games: unknown,
        total_games: gamesForTeamOnMap.length,
      },
      attack_start: buildRate(atkWins, atkPlayed),
      defense_start: buildRate(defWins, defPlayed),
    },
  };
}

function stageKeyOf(seriesRow) {
  const ev = String(seriesRow?.event ?? "").trim() || "Unknown Event";
  const st = String(seriesRow?.stage ?? "").trim() || "Unknown Stage";
  return `${ev} | ${st}`;
}

function computeTeamVetoSummary(seriesIds, teamId, classifiedVetoBySeries, seriesById) {
  const ids = [...seriesIds];
  const coverage = emptyVetoBucket();
  const byStage = new Map();
  const byMap = new Map();

  const touchMap = (map) => {
    if (!byMap.has(map)) {
      byMap.set(map, {
        observed_in_complete_series: 0,
        observed_in_incomplete_series: 0,
        bans: 0,
        picks: 0,
        deciders: 0,
        banned_against: 0,
        picked_against: 0,
      });
    }
    return byMap.get(map);
  };

  for (const sid of ids) {
    const cv = classifiedVetoBySeries.get(sid) ?? { status: "missing", actions: [] };
    addToVetoBucket(coverage, cv.status);

    const sk = stageKeyOf(seriesById.get(sid));
    if (!byStage.has(sk)) byStage.set(sk, emptyVetoBucket());
    addToVetoBucket(byStage.get(sk), cv.status);

    if (cv.status === "missing") continue;
    const mapsTouchedInSeries = new Set();
    for (const a of cv.actions) {
      const rec = touchMap(a.map);
      if (!mapsTouchedInSeries.has(a.map)) {
        mapsTouchedInSeries.add(a.map);
        if (cv.status === "complete") rec.observed_in_complete_series++;
        else rec.observed_in_incomplete_series++;
      }
      if (a.action === "ban") {
        if (a.team_id === teamId) rec.bans++;
        else if (a.team_id) rec.banned_against++;
      } else if (a.action === "pick") {
        if (a.team_id === teamId) rec.picks++;
        else if (a.team_id) rec.picked_against++;
      } else if (a.action === "decider") {
        rec.deciders++;
      }
    }
  }

  return {
    status: coverage.series_with_explicit_veto > 0 ? "observed" : "unknown",
    completeness:
      coverage.series_with_explicit_veto === 0
        ? "missing"
        : coverage.complete_series === coverage.total_series
          ? "complete"
          : "incomplete",
    coverage: {
      ...coverage,
      by_stage: Object.fromEntries([...byStage.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
    },
    unplayed_is_not_ban: true,
    maps:
      coverage.series_with_explicit_veto > 0
        ? Object.fromEntries([...byMap.entries()].sort((a, b) => a[0].localeCompare(b[0])))
        : {},
  };
}

function teamVetoForMap(teamVetoSummary, mapName) {
  const { by_stage: _ignored, ...flatCoverage } = teamVetoSummary.coverage;
  if (flatCoverage.series_with_explicit_veto === 0) {
    return makeEmptyTeamVetoForMap("unknown", flatCoverage);
  }
  const counts = teamVetoSummary.maps[mapName];
  // Never invent fictitious zeros for a map with no observed veto action.
  if (!counts) {
    return makeEmptyTeamVetoForMap("unobserved", flatCoverage);
  }
  return {
    status: "observed",
    completeness: flatCoverage.complete_series === flatCoverage.total_series ? "complete" : "incomplete",
    coverage: { ...flatCoverage },
    ...counts,
  };
}

function computeH2hVetoForMap(h2hSeriesIds, c9TeamId, opponentId, classifiedVetoBySeries, mapName) {
  const ids = [...h2hSeriesIds];
  const coverage = emptyVetoBucket();
  let observedComplete = 0;
  let observedIncomplete = 0;
  let c9Bans = 0;
  let c9Picks = 0;
  let oppBans = 0;
  let oppPicks = 0;
  let deciders = 0;

  for (const sid of ids) {
    const cv = classifiedVetoBySeries.get(sid) ?? { status: "missing", actions: [] };
    addToVetoBucket(coverage, cv.status);
    if (cv.status === "missing") continue;

    let sawMap = false;
    for (const a of cv.actions) {
      if (a.map !== mapName) continue;
      sawMap = true;
      if (a.action === "ban") {
        if (a.team_id === c9TeamId) c9Bans++;
        else if (a.team_id === opponentId) oppBans++;
      } else if (a.action === "pick") {
        if (a.team_id === c9TeamId) c9Picks++;
        else if (a.team_id === opponentId) oppPicks++;
      } else if (a.action === "decider") {
        deciders++;
      }
    }
    if (sawMap) {
      if (cv.status === "complete") observedComplete++;
      else observedIncomplete++;
    }
  }

  if (coverage.series_with_explicit_veto === 0) {
    return makeEmptyH2hVetoForMap("unknown", coverage);
  }
  if (observedComplete === 0 && observedIncomplete === 0) {
    return makeEmptyH2hVetoForMap("unobserved", coverage);
  }
  return {
    status: "observed",
    completeness: coverage.complete_series === coverage.total_series ? "complete" : "incomplete",
    coverage,
    observed_in_complete_series: observedComplete,
    observed_in_incomplete_series: observedIncomplete,
    c9_bans: c9Bans,
    c9_picks: c9Picks,
    opponent_bans: oppBans,
    opponent_picks: oppPicks,
    deciders,
  };
}

export function buildC9VctMatchupSummary({
  games = [],
  series = [],
  teams = [],
  firstSidesByGame = {},
  vetoBySeries = {},
  asOf = null,
  options = {},
}) {
  const c9TeamId = String(options.c9TeamId ?? C9_VCT_TEAM_ID);
  const league = String(options.league ?? DEFAULT_LEAGUE);
  const season = String(options.season ?? DEFAULT_SEASON);
  const excludedTeamIds = new Set((options.excludedTeamIds ?? [C9_GC_TEAM_ID]).map(String));

  if (c9TeamId === C9_GC_TEAM_ID || excludedTeamIds.has(c9TeamId) || isGameChangersLeague(league)) {
    throw new Error(
      `Game Changers (team_id="${C9_GC_TEAM_ID}" or league="${league}") is excluded from the C9 VCT baseline.`,
    );
  }

  const seriesById = new Map(series.map((s) => [String(s.series_id), s]));
  const teamNames = new Map();
  for (const t of teams) {
    if (t.title && t.title !== "val") continue;
    if (t.team_id != null && t.name) teamNames.set(String(t.team_id), String(t.name));
  }

  // Disjoint primary exclusion buckets: sum(exclusions) + in_scope_valid_games === games.length.
  const exclusions = {
    non_val: 0,
    invalid_session: 0,
    unfinished: 0,
    missing_winner: 0,
    invalid_map_or_teams: 0,
    missing_series: 0,
    game_changers: 0,
    c9_gc_non_gc_league: 0,
    other_league: 0,
    other_season: 0,
  };
  // Separate subtype breakdown (never summed on top of parent exclusions).
  const exclusionSubtypes = {
    game_changers_c9_gc: 0,
    game_changers_other_teams: 0,
    c9_gc_total_excluded: 0,
  };
  const otherContexts = new Map();
  const inScopeGames = [];

  for (const raw of games) {
    if (raw.title != null && raw.title !== "val") {
      exclusions.non_val++;
      continue;
    }
    if (!isTruthyFlag(raw.session_valid)) {
      exclusions.invalid_session++;
      continue;
    }
    if (raw.finished != null && !isTruthyFlag(raw.finished)) {
      exclusions.unfinished++;
      continue;
    }
    const team1Id = String(raw.team1_id ?? "");
    const team2Id = String(raw.team2_id ?? "");
    const winnerId = String(raw.winner_team_id ?? "");
    const mapName = normalizeMap(raw.map);
    if (!team1Id || !team2Id || team1Id === team2Id || !mapName) {
      exclusions.invalid_map_or_teams++;
      continue;
    }
    if (winnerId !== team1Id && winnerId !== team2Id) {
      exclusions.missing_winner++;
      continue;
    }
    const s = seriesById.get(String(raw.series_id ?? ""));
    if (!s) {
      exclusions.missing_series++;
      continue;
    }
    const gLeague = leagueOf(s.event);
    const gSeason = seasonOf(s.event, raw.started_at, s.scheduled_start);
    const involvesGcTeam = excludedTeamIds.has(team1Id) || excludedTeamIds.has(team2Id);

    if (isGameChangersLeague(gLeague)) {
      exclusions.game_changers++;
      if (involvesGcTeam) {
        exclusionSubtypes.game_changers_c9_gc++;
        exclusionSubtypes.c9_gc_total_excluded++;
      } else {
        exclusionSubtypes.game_changers_other_teams++;
      }
      const ctxKey = `${gLeague}|${gSeason}`;
      otherContexts.set(ctxKey, (otherContexts.get(ctxKey) ?? 0) + 1);
      continue;
    }
    if (involvesGcTeam) {
      exclusions.c9_gc_non_gc_league++;
      exclusionSubtypes.c9_gc_total_excluded++;
      const ctxKey = `${gLeague}|${gSeason}`;
      otherContexts.set(ctxKey, (otherContexts.get(ctxKey) ?? 0) + 1);
      continue;
    }
    if (gLeague !== league) {
      exclusions.other_league++;
      const ctxKey = `${gLeague}|${gSeason}`;
      otherContexts.set(ctxKey, (otherContexts.get(ctxKey) ?? 0) + 1);
      continue;
    }
    if (gSeason !== season) {
      exclusions.other_season++;
      const ctxKey = `${gLeague}|${gSeason}`;
      otherContexts.set(ctxKey, (otherContexts.get(ctxKey) ?? 0) + 1);
      continue;
    }

    if (!teamNames.has(team1Id) && raw.team1_name) teamNames.set(team1Id, String(raw.team1_name));
    if (!teamNames.has(team2Id) && raw.team2_name) teamNames.set(team2Id, String(raw.team2_name));

    inScopeGames.push({
      game_id: String(raw.game_id),
      series_id: String(raw.series_id),
      map: mapName,
      patch: String(raw.patch ?? ""),
      started_at: String(raw.started_at ?? ""),
      league: gLeague,
      season: gSeason,
      stage: String(s.stage ?? ""),
      team1_id: team1Id,
      team2_id: team2Id,
      winner_team_id: winnerId,
    });
  }

  // Index in-scope games by series, team, (team, map), and pairwise (teamA, teamB, map).
  const gamesByTeam = new Map();
  const seriesByTeam = new Map();
  const gamesByTeamMap = new Map();
  const pairGamesByMap = new Map();
  const pairSeries = new Map();
  const seriesTeams = new Map();
  const seriesPlayedMaps = new Map();

  const addToMapList = (map, key, val) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(val);
  };
  const addToMapSet = (map, key, val) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(val);
  };

  for (const g of inScopeGames) {
    addToMapSet(seriesTeams, g.series_id, g.team1_id);
    addToMapSet(seriesTeams, g.series_id, g.team2_id);
    addToMapSet(seriesPlayedMaps, g.series_id, g.map);
    for (const [a, b] of [
      [g.team1_id, g.team2_id],
      [g.team2_id, g.team1_id],
    ]) {
      addToMapList(gamesByTeam, a, g);
      addToMapSet(seriesByTeam, a, g.series_id);
      addToMapList(gamesByTeamMap, `${a}|${g.map}`, g);
      addToMapSet(pairSeries, `${a}|${b}`, g.series_id);
      const pk = `${a}|${b}|${g.map}`;
      const cur = pairGamesByMap.get(pk) ?? { wins: 0, played: 0 };
      cur.played++;
      if (g.winner_team_id === a) cur.wins++;
      pairGamesByMap.set(pk, cur);
    }
  }

  // Classify explicit veto completeness per in-scope series.
  const scopeSeriesIds = [...new Set(inScopeGames.map((g) => g.series_id))];
  const classifiedVetoBySeries = new Map();
  const scopeVetoCoverage = emptyVetoBucket();
  const scopeVetoByStage = new Map();
  const scopeVetoByFormat = new Map();

  for (const sid of scopeSeriesIds) {
    const cv = classifySeriesVeto({
      rawVeto: getRawSeriesVeto(vetoBySeries, sid),
      seriesTeamIds: seriesTeams.get(sid) ?? null,
      playedMaps: seriesPlayedMaps.get(sid) ?? null,
    });
    classifiedVetoBySeries.set(sid, cv);
    addToVetoBucket(scopeVetoCoverage, cv.status);

    const sk = stageKeyOf(seriesById.get(sid));
    if (!scopeVetoByStage.has(sk)) scopeVetoByStage.set(sk, emptyVetoBucket());
    addToVetoBucket(scopeVetoByStage.get(sk), cv.status);

    if (!scopeVetoByFormat.has(cv.format)) scopeVetoByFormat.set(cv.format, emptyVetoBucket());
    addToVetoBucket(scopeVetoByFormat.get(cv.format), cv.status);
  }

  const c9Games = gamesByTeam.get(c9TeamId) ?? [];
  const c9Series = seriesByTeam.get(c9TeamId) ?? new Set();
  const c9VetoSummary = computeTeamVetoSummary(c9Series, c9TeamId, classifiedVetoBySeries, seriesById);

  const c9MapsPlayed = [...new Set(c9Games.map((g) => g.map))].sort();
  const c9MapSummaries = c9MapsPlayed
    .map((mapName) => {
      const rec = computeTeamMapRecord(gamesByTeamMap.get(`${c9TeamId}|${mapName}`), c9TeamId, firstSidesByGame);
      return {
        map: mapName,
        ...rec,
        veto: teamVetoForMap(c9VetoSummary, mapName),
      };
    })
    .sort((a, b) => (b.map_record.played ?? 0) - (a.map_record.played ?? 0) || a.map.localeCompare(b.map));

  const c9Dates = c9Games.map((g) => g.started_at).filter(Boolean).sort();
  const c9Patches = [...new Set(c9Games.map((g) => g.patch).filter(Boolean))].sort(
    (a, b) => parseFloat(a) - parseFloat(b),
  );

  // Build opponent list from all other teams appearing in the exact same (league, season).
  const opponentIds = [...gamesByTeam.keys()].filter((id) => id !== c9TeamId).sort();
  const opponents = opponentIds.map((oppId) => {
    const oppGames = gamesByTeam.get(oppId) ?? [];
    const oppSeries = seriesByTeam.get(oppId) ?? new Set();
    const oppVetoSummary = computeTeamVetoSummary(oppSeries, oppId, classifiedVetoBySeries, seriesById);
    const h2hSeriesIds = pairSeries.get(`${c9TeamId}|${oppId}`) ?? new Set();
    const h2hGamesAll = c9Games.filter((g) => g.team1_id === oppId || g.team2_id === oppId);
    const h2hOverallWins = h2hGamesAll.filter((g) => g.winner_team_id === c9TeamId).length;

    const h2hVetoCoverage = emptyVetoBucket();
    for (const sid of h2hSeriesIds) {
      const cv = classifiedVetoBySeries.get(sid) ?? { status: "missing" };
      addToVetoBucket(h2hVetoCoverage, cv.status);
    }

    const oppMapsPlayed = new Set(oppGames.map((g) => g.map));
    const unionMaps = [...new Set([...c9MapsPlayed, ...oppMapsPlayed])];

    const mapRows = unionMaps.map((mapName) => {
      const c9Rec = computeTeamMapRecord(gamesByTeamMap.get(`${c9TeamId}|${mapName}`), c9TeamId, firstSidesByGame);
      const oppRec = computeTeamMapRecord(gamesByTeamMap.get(`${oppId}|${mapName}`), oppId, firstSidesByGame);
      const coverage =
        c9Rec.status === "available" && oppRec.status === "available"
          ? "both"
          : c9Rec.status === "available"
            ? "c9_only"
            : "opponent_only";

      const h2hRec = pairGamesByMap.get(`${c9TeamId}|${oppId}|${mapName}`);
      const headToHead = h2hRec ? buildRate(h2hRec.wins, h2hRec.played) : makeUnknownRate();

      // Same-map common opponents in the exact same (league, season).
      const commonList = [];
      let c9CommonWins = 0;
      let c9CommonPlayed = 0;
      let oppCommonWins = 0;
      let oppCommonPlayed = 0;

      for (const thirdId of gamesByTeam.keys()) {
        if (thirdId === c9TeamId || thirdId === oppId) continue;
        const c9VsThird = pairGamesByMap.get(`${c9TeamId}|${thirdId}|${mapName}`);
        const oppVsThird = pairGamesByMap.get(`${oppId}|${thirdId}|${mapName}`);
        if (!c9VsThird || !oppVsThird) continue;
        c9CommonWins += c9VsThird.wins;
        c9CommonPlayed += c9VsThird.played;
        oppCommonWins += oppVsThird.wins;
        oppCommonPlayed += oppVsThird.played;
        commonList.push({
          team_id: thirdId,
          name: teamNames.get(thirdId) ?? thirdId,
          c9_record: buildRate(c9VsThird.wins, c9VsThird.played),
          opponent_record: buildRate(oppVsThird.wins, oppVsThird.played),
        });
      }

      commonList.sort(
        (a, b) =>
          b.c9_record.played + b.opponent_record.played - (a.c9_record.played + a.opponent_record.played) ||
          a.team_id.localeCompare(b.team_id),
      );

      const commonOpponents =
        commonList.length === 0
          ? {
              status: "unknown",
              n_common_opponents: 0,
              c9_vs_common_total: makeUnknownRate(),
              opponent_vs_common_total: makeUnknownRate(),
              opponents: [],
            }
          : {
              status: "available",
              n_common_opponents: commonList.length,
              c9_vs_common_total: buildRate(c9CommonWins, c9CommonPlayed),
              opponent_vs_common_total: buildRate(oppCommonWins, oppCommonPlayed),
              opponents: commonList,
            };

      return {
        map: mapName,
        coverage,
        c9: c9Rec,
        opponent: oppRec,
        head_to_head: headToHead,
        common_opponents: commonOpponents,
        veto: {
          c9: teamVetoForMap(c9VetoSummary, mapName),
          opponent: teamVetoForMap(oppVetoSummary, mapName),
          h2h: computeH2hVetoForMap(h2hSeriesIds, c9TeamId, oppId, classifiedVetoBySeries, mapName),
        },
      };
    });

    const covOrder = { both: 0, c9_only: 1, opponent_only: 2 };
    mapRows.sort(
      (a, b) =>
        covOrder[a.coverage] - covOrder[b.coverage] ||
        b.c9.map_record.played + b.opponent.map_record.played -
          (a.c9.map_record.played + a.opponent.map_record.played) ||
        a.map.localeCompare(b.map),
    );

    const { by_stage: _oppStage, ...oppVetoFlat } = oppVetoSummary.coverage;

    return {
      team_id: oppId,
      name: teamNames.get(oppId) ?? oppId,
      league,
      season,
      n_games: oppGames.length,
      n_series: oppSeries.size,
      head_to_head_overall: buildRate(h2hOverallWins, h2hGamesAll.length),
      veto_coverage: oppVetoFlat,
      h2h_veto_coverage: h2hVetoCoverage,
      maps: mapRows,
    };
  });

  opponents.sort(
    (a, b) =>
      b.head_to_head_overall.played - a.head_to_head_overall.played ||
      b.n_games - a.n_games ||
      a.team_id.localeCompare(b.team_id),
  );

  // Scope-level first-side coverage diagnostics.
  let scopeFirstSideVerified = 0;
  for (const g of inScopeGames) {
    if (getVerifiedFirstSide(firstSidesByGame, g.game_id, g.team1_id, g.team2_id)) scopeFirstSideVerified++;
  }

  return {
    schema: SUPPLEMENTAL_SCHEMA,
    as_of: asOf ?? null,
    scope: {
      c9_team_id: c9TeamId,
      league,
      season,
      excluded_team_ids: [...excludedTeamIds],
      excludes_game_changers: true,
    },
    coverage: {
      total_input_games: games.length,
      in_scope_valid_games: inScopeGames.length,
      in_scope_series: scopeSeriesIds.length,
      first_side: {
        verified_games: scopeFirstSideVerified,
        unknown_games: inScopeGames.length - scopeFirstSideVerified,
        total_games: inScopeGames.length,
      },
      explicit_veto: {
        ...scopeVetoCoverage,
        unplayed_is_not_ban: true,
        by_stage: Object.fromEntries([...scopeVetoByStage.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
        by_format: Object.fromEntries([...scopeVetoByFormat.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
      },
      exclusions,
      exclusion_subtypes: exclusionSubtypes,
      other_contexts_excluded: Object.fromEntries(
        [...otherContexts.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      ),
    },
    c9_baseline: {
      team_id: c9TeamId,
      name: teamNames.get(c9TeamId) ?? "Cloud9",
      league,
      season,
      n_games: c9Games.length,
      n_series: c9Series.size,
      date_range: {
        from: c9Dates[0]?.slice(0, 10) ?? null,
        to: c9Dates.at(-1)?.slice(0, 10) ?? null,
      },
      patches: c9Patches,
      veto_summary: c9VetoSummary,
      maps: c9MapSummaries,
    },
    opponents,
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  let outPath = DEFAULT_OUT;
  const outIdx = args.indexOf("--out");
  if (outIdx >= 0 && args[outIdx + 1]) outPath = resolve(args[outIdx + 1]);

  const dir = dataDir();
  const asOfPath = join(dir, "asof.json");
  const asOf = existsSync(asOfPath) ? JSON.parse(readFileSync(asOfPath, "utf8")) : null;
  const series = readCsv(join(dir, "val", "series.csv"));
  const games = readCsv(join(dir, "meta", "games.csv"));
  const teams = readCsv(join(dir, "meta", "teams.csv"));

  const seriesById = new Map(series.map((s) => [s.series_id, s]));
  const inScopeSeriesIds = [
    ...new Set(
      games
        .filter((g) => {
          if (g.title !== "val" || g.session_valid !== "True" || g.finished !== "True") return false;
          const s = seriesById.get(g.series_id);
          if (!s) return false;
          return (
            leagueOf(s.event) === DEFAULT_LEAGUE &&
            seasonOf(s.event, g.started_at, s.scheduled_start) === DEFAULT_SEASON
          );
        })
        .map((g) => g.series_id),
    ),
  ];

  const firstSidesByGame = {};
  const vetoBySeries = {};
  for (const sid of inScopeSeriesIds) {
    const s = seriesById.get(sid);
    if (!s?.file) continue;
    const feedPath = join(dir, s.file);
    if (!existsSync(feedPath)) continue;
    const extracted = await extractSeriesFirstSidesAndVeto(feedPath);
    Object.assign(firstSidesByGame, extracted.firstSidesByGame);
    vetoBySeries[sid] = extracted.veto;
  }

  const summary = buildC9VctMatchupSummary({
    games,
    series,
    teams,
    firstSidesByGame,
    vetoBySeries,
    asOf,
  });

  await mkdir(dirname(outPath), { recursive: true });
  const json = `${JSON.stringify(summary, null, 2)}${String.fromCharCode(10)}`;
  await writeFile(outPath, json, "utf8");

  // Print aggregate-only diagnostics (never raw event data).
  console.log(
    JSON.stringify(
      {
        schema: summary.schema,
        as_of: summary.as_of,
        scope: summary.scope,
        coverage: summary.coverage,
        c9_games: summary.c9_baseline.n_games,
        c9_series: summary.c9_baseline.n_series,
        c9_maps_count: summary.c9_baseline.maps.length,
        c9_veto_coverage: summary.c9_baseline.veto_summary.coverage,
        opponents_count: summary.opponents.length,
        bytes_written: Buffer.byteLength(json, "utf8"),
        out_path: outPath,
      },
      null,
      2,
    ),
  );
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
