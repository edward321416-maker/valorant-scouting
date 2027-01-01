// Pure, fixed-rule match preparation classifier and order builder (provisional thresholds).
//
// No single score, no win probability, no prose sentences — reasons are structured data only.
// Never receives real match outcome data. Reuses existing veto and timestamp helpers.

import { allBansRecorded, classifySeriesVeto, leagueOf } from "./c9_vct_matchup_summary.mjs";
import { parseUtcTimestampMs } from "./match_cutoff.mjs";
import { stageOfEvent } from "./backtest_map_signals.mjs";

export const MATCH_PREP_SCHEMA = 1;

// Provisional rule parameters — copied verbatim into match_prep.json.config.
export const DEFAULT_MATCH_PREP_CONFIG = Object.freeze({
  min_maps_for_class: 2,
  pick_gap_min_num: 5,
  pick_gap_min_den: 100,
  ban_gap_max_num: -5,
  ban_gap_max_den: 100,
  pick_gap_min: 0.05,
  ban_gap_max: -0.05,
  them_often_bans_min_num: 1,
  them_often_bans_min_den: 3,
  them_often_bans_min_vetoes: 3,
  us_often_bans_min_num: 1,
  us_often_bans_min_den: 3,
  us_often_bans_min_vetoes: 3,
  thin_evidence_min_maps: 2,
  thin_evidence_max_maps: 3,
  fragile_sim_win_rounds: 13,
  fragile_sim_loss_rounds: 7,
  core_roster_min_shared: 4,
  core_roster_size: 5,
  practice_ban_overflow_after: 2,
});

function isTruthyFlag(val) {
  return val === true || val === "True" || val === "true" || val === "1";
}

function cmpAsc(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Exact rational comparison of (usWon/usPlayed - themWon/themPlayed) against (threshNum/threshDen).
// Returns 1 if gap > thresh, -1 if gap < thresh, 0 if exact tie.
export function compareGapToThresholdExact(usWon, usPlayed, themWon, themPlayed, threshNum, threshDen) {
  const gapNum = BigInt(usWon) * BigInt(themPlayed) - BigInt(themWon) * BigInt(usPlayed);
  const gapDen = BigInt(usPlayed) * BigInt(themPlayed);
  const left = gapNum * BigInt(threshDen);
  const right = BigInt(threshNum) * gapDen;
  return left > right ? 1 : left < right ? -1 : 0;
}

// Exact comparison of two gaps (a vs b). Returns >0 if gapA > gapB, <0 if gapA < gapB, 0 if equal.
function compareTwoGapsExact(a, b) {
  if (a.gap_num == null && b.gap_num == null) return 0;
  if (a.gap_num == null) return -1;
  if (b.gap_num == null) return 1;
  const left = a.gap_num * b.gap_den;
  const right = b.gap_num * a.gap_den;
  return left > right ? 1 : left < right ? -1 : 0;
}

export function classifyMapGapExact({
  usMaps,
  themMaps,
  usWon,
  usPlayed,
  themWon,
  themPlayed,
  config = DEFAULT_MATCH_PREP_CONFIG,
}) {
  if (usMaps < config.min_maps_for_class || themMaps < config.min_maps_for_class) return "hold";
  if (usPlayed <= 0 || themPlayed <= 0) return "hold";

  const cmpPick = compareGapToThresholdExact(
    usWon,
    usPlayed,
    themWon,
    themPlayed,
    config.pick_gap_min_num,
    config.pick_gap_min_den,
  );
  if (cmpPick > 0) return "pick";

  const cmpBan = compareGapToThresholdExact(
    usWon,
    usPlayed,
    themWon,
    themPlayed,
    config.ban_gap_max_num,
    config.ban_gap_max_den,
  );
  if (cmpBan < 0) return "ban";

  return "practice";
}

// True if one more 13-7 map for the trailing side (or either direction for practice) flips the class.
export function isFragile13To7({
  mapClass,
  usMaps,
  themMaps,
  usWon,
  usPlayed,
  themWon,
  themPlayed,
  config = DEFAULT_MATCH_PREP_CONFIG,
}) {
  if (mapClass === "hold") return false;
  const winR = config.fragile_sim_win_rounds;
  const lossR = config.fragile_sim_loss_rounds;
  const simTotal = winR + lossR;

  const simForThem = () =>
    classifyMapGapExact({
      usMaps: usMaps + 1,
      themMaps: themMaps + 1,
      usWon: usWon + lossR,
      usPlayed: usPlayed + simTotal,
      themWon: themWon + winR,
      themPlayed: themPlayed + simTotal,
      config,
    });

  const simForUs = () =>
    classifyMapGapExact({
      usMaps: usMaps + 1,
      themMaps: themMaps + 1,
      usWon: usWon + winR,
      usPlayed: usPlayed + simTotal,
      themWon: themWon + lossR,
      themPlayed: themPlayed + simTotal,
      config,
    });

  if (mapClass === "pick") return simForThem() !== "pick";
  if (mapClass === "ban") return simForUs() !== "ban";
  if (mapClass === "practice") return simForUs() !== "practice" || simForThem() !== "practice";
  return false;
}

function getLatestRosterSet(teamGames, rosterByGameTeam, teamId) {
  if (!teamGames.length) return { game_id: null, players: new Set() };
  const sorted = [...teamGames].sort(
    (a, b) => (b.started_ms - a.started_ms) || cmpAsc(b.game_id, a.game_id),
  );
  for (const g of sorted) {
    const players = rosterByGameTeam.get(`${g.game_id}|${teamId}`);
    if (players && players.size > 0) return { game_id: g.game_id, players };
  }
  return { game_id: sorted[0].game_id, players: new Set() };
}

function countSharedPlayers(setA, setB) {
  let n = 0;
  for (const p of setA) if (setB.has(p)) n++;
  return n;
}

function buildTeamMapStats(teamGamesOnMap, teamId, latestRoster, rosterByGameTeam, config) {
  if (!teamGamesOnMap.length) {
    return {
      maps: 0,
      wins: 0,
      losses: 0,
      rounds_won: 0,
      rounds_played: 0,
      round_rate: null,
      last_played: null,
      core_roster_maps: 0,
    };
  }
  let wins = 0;
  let roundsWon = 0;
  let roundsPlayed = 0;
  let lastPlayed = null;
  let lastMs = -Infinity;
  let coreMaps = 0;

  for (const g of teamGamesOnMap) {
    const isT1 = g.team1_id === teamId;
    const won = g.winner_team_id === teamId;
    if (won) wins++;
    const rw = isT1 ? g.team1_score : g.team2_score;
    const rp = g.team1_score + g.team2_score;
    roundsWon += rw;
    roundsPlayed += rp;
    if (g.started_ms >= lastMs) {
      lastMs = g.started_ms;
      lastPlayed = g.started_at ? String(g.started_at).slice(0, 10) : null;
    }
    const gRoster = rosterByGameTeam.get(`${g.game_id}|${teamId}`);
    if (
      latestRoster.players.size >= config.core_roster_min_shared &&
      gRoster &&
      countSharedPlayers(gRoster, latestRoster.players) >= config.core_roster_min_shared
    ) {
      coreMaps++;
    }
  }

  return {
    maps: teamGamesOnMap.length,
    wins,
    losses: teamGamesOnMap.length - wins,
    rounds_won: roundsWon,
    rounds_played: roundsPlayed,
    round_rate: roundsPlayed > 0 ? roundsWon / roundsPlayed : null,
    last_played: lastPlayed,
    core_roster_maps: coreMaps,
  };
}

// The first Americas Stage 2 veto (2843068) confirms the primer's seven maps.
const announcedPools = [{
  league: "VCT Americas", season: 2025, stage: "Stage 2",
  maps: ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"],
  published: "2025-06-26",
  url: "https://valorantesports.com/en-GB/news/vct-emea-stage-2-2025-primer-format-and-key-dates",
}];

function announcedPool(entries, asOf, stage, targetLeague) {
  const { leagues, season } = asOf.scope ?? {};
  const league = targetLeague ?? (Array.isArray(leagues) && leagues.length === 1 ? leagues[0] : null);
  const cutoff = parseUtcTimestampMs(asOf.cutoff_utc);
  if (cutoff === null) return null;
  const day = new Date(cutoff).toISOString().slice(0, 10);
  const hit = entries.find(p => p.league === league && String(p.season) === String(season) &&
    p.stage === stage && p.published < day);
  if (!hit) return null;
  const { url, published, maps } = hit;
  return { status: "known", stage, source_series_id: null, maps: [...maps], announced: { url, published } };
}

export function buildMatchPrep({
  asOf,
  usTeamId,
  themTeamId,
  targetStage,
  targetLeague,
  announcements = announcedPools,
  games = [],
  series = [],
  rosters = [],
  teams = [],
  vetoBySeries = {},
  config = DEFAULT_MATCH_PREP_CONFIG,
}) {
  if (!asOf || asOf.schema !== 1 || !asOf.target_series_id || !asOf.cutoff_utc) {
    throw new Error("Valid asof.json metadata (schema 1) is required.");
  }
  const usId = String(usTeamId ?? "").trim();
  const themId = String(themTeamId ?? "").trim();
  if (!usId || !themId || usId === themId) {
    throw new Error(`Distinct usTeamId ("${usId}") and themTeamId ("${themId}") are required.`);
  }
  const stage = String(targetStage ?? "").trim() || "Unknown";

  const cfg = { ...DEFAULT_MATCH_PREP_CONFIG, ...config };
  const seriesById = new Map(series.map((s) => [String(s.series_id), s]));
  const teamNames = new Map();
  for (const t of teams) {
    if (t.title && t.title !== "val") continue;
    if (t.team_id != null && t.name) teamNames.set(String(t.team_id), String(t.name));
  }

  // Filter valid finished games from the as-of view.
  const validGames = [];
  const gamesBySeries = new Map();
  const observedTeamsBySeries = new Map();
  const countedGameIds = new Set();
  const usGamesLeftOut = [];
  const themGamesLeftOut = [];
  for (const raw of games) {
    if (raw.title != null && raw.title !== "val") continue;
    if (!isTruthyFlag(raw.session_valid) || !isTruthyFlag(raw.finished)) continue;
    const t1 = String(raw.team1_id ?? "");
    const t2 = String(raw.team2_id ?? "");
    const w = String(raw.winner_team_id ?? "");
    const map = String(raw.map ?? "").trim().toLowerCase();
    const gameId = String(raw.game_id);
    const s1 = Number(raw.team1_score);
    const s2 = Number(raw.team2_score);
    const startMs = parseUtcTimestampMs(raw.started_at) ?? 0;
    if (!t1 || !t2 || t1 === t2) continue;
    const sid = String(raw.series_id);
    if (!observedTeamsBySeries.has(sid)) observedTeamsBySeries.set(sid, new Set());
    observedTeamsBySeries.get(sid).add(t1).add(t2);
    const scorePresent = (score) => (typeof score === "number" || typeof score === "string") && String(score).trim() !== "";
    let reason = null;
    if (countedGameIds.has(gameId)) reason = "repeated_game_id";
    else if (!scorePresent(raw.team1_score) || !scorePresent(raw.team2_score) ||
      !Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 0 || s2 < 0 || s1 + s2 <= 0) reason = "no_score";
    else if (w !== t1 && w !== t2) reason = "no_winner";
    else if (!map) reason = "no_map";
    if (reason) {
      const leftOut = { game_id: gameId, series_id: String(raw.series_id), map, reason };
      if (t1 === usId || t2 === usId) usGamesLeftOut.push(leftOut);
      if (t1 === themId || t2 === themId) themGamesLeftOut.push(leftOut);
      continue;
    }
    countedGameIds.add(gameId);

    if (!teamNames.has(t1) && raw.team1_name) teamNames.set(t1, String(raw.team1_name));
    if (!teamNames.has(t2) && raw.team2_name) teamNames.set(t2, String(raw.team2_name));

    const g = {
      game_id: gameId,
      series_id: String(raw.series_id),
      map,
      started_at: String(raw.started_at ?? ""),
      started_ms: startMs,
      team1_id: t1,
      team2_id: t2,
      team1_score: s1,
      team2_score: s2,
      winner_team_id: w,
    };
    validGames.push(g);
    if (!gamesBySeries.has(g.series_id)) gamesBySeries.set(g.series_id, []);
    gamesBySeries.get(g.series_id).push(g);
  }

  // Index rosters: "<game_id>|<team_id>" -> Set(player_id)
  const rosterByGameTeam = new Map();
  for (const r of rosters) {
    if (r.title != null && r.title !== "val") continue;
    const gid = String(r.game_id ?? "");
    const tid = String(r.team_id ?? "");
    const pid = String(r.player_id ?? "");
    if (!gid || !tid || !pid) continue;
    const k = `${gid}|${tid}`;
    if (!rosterByGameTeam.has(k)) rosterByGameTeam.set(k, new Set());
    rosterByGameTeam.get(k).add(pid);
  }

  const usAllGames = validGames.filter((g) => g.team1_id === usId || g.team2_id === usId);
  const themAllGames = validGames.filter((g) => g.team1_id === themId || g.team2_id === themId);
  const usLatestRoster = getLatestRosterSet(usAllGames, rosterByGameTeam, usId);
  const themLatestRoster = getLatestRosterSet(themAllGames, rosterByGameTeam, themId);

  // Classify vetoes for same-stage series before cutoff.
  const sameStageSeries = [];
  const cutoff = parseUtcTimestampMs(asOf.cutoff_utc);
  for (const s of series) {
    const sid = String(s.series_id);
    if (sid === String(asOf.target_series_id) || stageOfEvent(s.event) !== stage) continue;
    const sg = gamesBySeries.get(sid) ?? [];
    const teamIds = new Set(sg.flatMap((g) => [g.team1_id, g.team2_id]));
    const playedMaps = new Set(sg.map((g) => g.map));
    const rawVeto = vetoBySeries instanceof Map ? vetoBySeries.get(sid) : vetoBySeries?.[sid];
    const classified = classifySeriesVeto({
      rawVeto,
      seriesTeamIds: teamIds.size === 2 ? teamIds : null,
      playedMaps,
    });
    const orderMs =
      sg.length > 0
        ? Math.max(...sg.map((g) => g.started_ms))
        : (parseUtcTimestampMs(s.scheduled_start) ?? 0);
    if (cutoff !== null && orderMs >= cutoff) continue;
    sameStageSeries.push({
      series_id: sid,
      order_ms: orderMs,
      start_ms: parseUtcTimestampMs(s.scheduled_start) ?? (sg.length > 0 ? Math.min(...sg.map((g) => g.started_ms)) : 0),
      team_ids: teamIds.size > 0 ? teamIds : (observedTeamsBySeries.get(sid) ?? new Set()),
      classified,
    });
  }
  sameStageSeries.sort((a, b) => a.order_ms - b.order_ms || cmpAsc(a.series_id, b.series_id));

  // POOL: the seven maps of the latest complete veto in the same stage before the cutoff.
  const completeSameStage = sameStageSeries.filter((s) => s.classified.status === "complete");
  let pool;
  let evaluatedMaps;
  if (completeSameStage.length > 0) {
    const latestComplete = completeSameStage.at(-1);
    const poolMaps = latestComplete.classified.actions.map((a) => a.map).sort(cmpAsc);
    pool = {
      status: "known",
      stage,
      source_series_id: latestComplete.series_id,
      maps: poolMaps,
    };
    evaluatedMaps = poolMaps;
  } else {
    const target = seriesById.get(String(asOf.target_series_id));
    pool = announcedPool(announcements, asOf, stage, targetLeague ?? (target?.event ? leagueOf(target.event) : undefined));
    if (pool) evaluatedMaps = pool.maps;
  }
  if (!pool) {
    pool = {
      status: "unknown",
      stage,
      source_series_id: null,
      reason: "no_complete_veto_in_stage",
      maps: [],
    };
    // Do not guess a 7-map pool; evaluate any maps played by either team if present (empty if none).
    evaluatedMaps = [...new Set([...usAllGames, ...themAllGames].map((g) => g.map))].sort(cmpAsc);
  }

  const countedStageVetoes = sameStageSeries.filter((s) => allBansRecorded(s.classified));
  const usStageVetoSeries = countedStageVetoes.filter((s) => s.team_ids.has(usId));
  const themStageVetoSeries = countedStageVetoes.filter((s) => s.team_ids.has(themId));
  const leftOutVetoes = (teamId) => sameStageSeries
    .filter((s) => s.team_ids.has(teamId) && !allBansRecorded(s.classified))
    .sort((a, b) => a.start_ms - b.start_ms || cmpAsc(a.series_id, b.series_id))
    .map((s) => ({ series_id: s.series_id, status: s.classified.status, reason: s.classified.reason }));
  const usVetoesLeftOut = leftOutVetoes(usId);
  const themVetoesLeftOut = leftOutVetoes(themId);

  function countTeamStageVetoOnMap(vetoSeriesList, teamId, mapName) {
    let vetoesSeen = 0;
    let banned = 0;
    let picked = 0;
    let bannedAgainst = 0;
    for (const s of vetoSeriesList) {
      const actions = s.classified.actions;
      // All bans are recorded, so unmentioned pool maps were not banned.
      if (!actions.some((a) => a.map === mapName) &&
        !(s.classified.status === "partial" && pool.maps.includes(mapName))) continue;
      vetoesSeen++;
      for (const a of actions) {
        if (a.map !== mapName) continue;
        if (a.action === "ban") {
          if (a.team_id === teamId) banned++;
          else if (a.team_id) bannedAgainst++;
        } else if (a.action === "pick" && a.team_id === teamId) {
          picked++;
        }
      }
    }
    return {
      vetoes_seen: vetoesSeen,
      banned,
      picked,
      banned_against: bannedAgainst,
    };
  }

  const mapEntries = evaluatedMaps.map((mapName) => {
    const usGamesOnMap = usAllGames.filter((g) => g.map === mapName);
    const themGamesOnMap = themAllGames.filter((g) => g.map === mapName);
    const us = buildTeamMapStats(usGamesOnMap, usId, usLatestRoster, rosterByGameTeam, cfg);
    const them = buildTeamMapStats(themGamesOnMap, themId, themLatestRoster, rosterByGameTeam, cfg);

    // H2H on this exact map before cutoff.
    const h2hGames = usGamesOnMap.filter((g) => g.team1_id === themId || g.team2_id === themId);
    let h2hUsWins = 0;
    let h2hUsRounds = 0;
    let h2hThemRounds = 0;
    for (const g of h2hGames) {
      if (g.winner_team_id === usId) h2hUsWins++;
      if (g.team1_id === usId) {
        h2hUsRounds += g.team1_score;
        h2hThemRounds += g.team2_score;
      } else {
        h2hUsRounds += g.team2_score;
        h2hThemRounds += g.team1_score;
      }
    }

    const usVeto = countTeamStageVetoOnMap(usStageVetoSeries, usId, mapName);
    const themVeto = countTeamStageVetoOnMap(themStageVetoSeries, themId, mapName);

    // them_often_bans & us_often_bans: >= 1/3 of recorded vetoes in same stage, with >= 3 vetoes.
    let themBanHabit;
    if (themVeto.vetoes_seen < cfg.them_often_bans_min_vetoes) {
      themBanHabit = "unknown";
    } else if (themVeto.banned * cfg.them_often_bans_min_den >= themVeto.vetoes_seen * cfg.them_often_bans_min_num) {
      themBanHabit = "often";
    } else {
      themBanHabit = "not_often";
    }

    let usBanHabit;
    if (usVeto.vetoes_seen < cfg.us_often_bans_min_vetoes) {
      usBanHabit = "unknown";
    } else if (usVeto.banned * cfg.us_often_bans_min_den >= usVeto.vetoes_seen * cfg.us_often_bans_min_num) {
      usBanHabit = "often";
    } else {
      usBanHabit = "not_often";
    }

    const gap = us.round_rate != null && them.round_rate != null ? us.round_rate - them.round_rate : null;
    const gapNum =
      us.rounds_played > 0 && them.rounds_played > 0
        ? BigInt(us.rounds_won) * BigInt(them.rounds_played) - BigInt(them.rounds_won) * BigInt(us.rounds_played)
        : null;
    const gapDen =
      us.rounds_played > 0 && them.rounds_played > 0
        ? BigInt(us.rounds_played) * BigInt(them.rounds_played)
        : null;

    const mapClass = classifyMapGapExact({
      usMaps: us.maps,
      themMaps: them.maps,
      usWon: us.rounds_won,
      usPlayed: us.rounds_played,
      themWon: them.rounds_won,
      themPlayed: them.rounds_played,
      config: cfg,
    });

    const fragile = isFragile13To7({
      mapClass,
      usMaps: us.maps,
      themMaps: them.maps,
      usWon: us.rounds_won,
      usPlayed: us.rounds_played,
      themWon: them.rounds_won,
      themPlayed: them.rounds_played,
      config: cfg,
    });

    const tags = [];
    if (themBanHabit === "often") tags.push("them_often_bans");
    if (usBanHabit === "often") tags.push("us_often_bans");
    const hasThinEvidence =
      (us.maps >= cfg.thin_evidence_min_maps && us.maps <= cfg.thin_evidence_max_maps) ||
      (them.maps >= cfg.thin_evidence_min_maps && them.maps <= cfg.thin_evidence_max_maps);
    if (hasThinEvidence) tags.push("thin_evidence");

    // Structured data-only reasons (NO prose sentences); include exact counts for both ban tags.
    const reasons = [];
    if (mapClass === "hold") {
      reasons.push({
        code: "insufficient_maps",
        us_maps: us.maps,
        them_maps: them.maps,
        min_maps: cfg.min_maps_for_class,
      });
    } else {
      reasons.push({
        code: `class_${mapClass}`,
        gap,
        us_rounds_won: us.rounds_won,
        us_rounds_played: us.rounds_played,
        them_rounds_won: them.rounds_won,
        them_rounds_played: them.rounds_played,
        pick_gap_min: cfg.pick_gap_min,
        ban_gap_max: cfg.ban_gap_max,
      });
    }
    if (themBanHabit === "often") {
      reasons.push({
        code: "them_often_bans",
        banned: themVeto.banned,
        vetoes_seen: themVeto.vetoes_seen,
        them_banned: themVeto.banned,
        them_vetoes_seen: themVeto.vetoes_seen,
        min_vetoes: cfg.them_often_bans_min_vetoes,
      });
    } else if (themBanHabit === "unknown") {
      reasons.push({
        code: "them_ban_habit_unknown",
        vetoes_seen: themVeto.vetoes_seen,
        them_vetoes_seen: themVeto.vetoes_seen,
        min_vetoes: cfg.them_often_bans_min_vetoes,
      });
    }
    if (usBanHabit === "often") {
      reasons.push({
        code: "us_often_bans",
        banned: usVeto.banned,
        vetoes_seen: usVeto.vetoes_seen,
        us_banned: usVeto.banned,
        us_vetoes_seen: usVeto.vetoes_seen,
        min_vetoes: cfg.us_often_bans_min_vetoes,
      });
    } else if (usBanHabit === "unknown") {
      reasons.push({
        code: "us_ban_habit_unknown",
        vetoes_seen: usVeto.vetoes_seen,
        us_vetoes_seen: usVeto.vetoes_seen,
        min_vetoes: cfg.us_often_bans_min_vetoes,
      });
    }
    if (hasThinEvidence) {
      reasons.push({
        code: "thin_evidence",
        us_maps: us.maps,
        them_maps: them.maps,
        max_maps: cfg.thin_evidence_max_maps,
      });
    }
    if (fragile) {
      reasons.push({
        code: "fragile_13_7",
        sim_win_rounds: cfg.fragile_sim_win_rounds,
        sim_loss_rounds: cfg.fragile_sim_loss_rounds,
      });
    }

    return {
      map: mapName,
      class: mapClass,
      tags,
      fragile,
      gap,
      _gap_num: gapNum,
      _gap_den: gapDen,
      us,
      them,
      head_to_head: {
        maps: h2hGames.length,
        us_wins: h2hUsWins,
        them_wins: h2hGames.length - h2hUsWins,
        us_rounds_won: h2hUsRounds,
        them_rounds_won: h2hThemRounds,
      },
      veto_this_stage: {
        stage,
        us: {
          vetoes_seen: usVeto.vetoes_seen,
          banned: usVeto.banned,
          picked: usVeto.picked,
          banned_against_us: usVeto.banned_against,
          ban_habit: usBanHabit,
        },
        them: {
          vetoes_seen: themVeto.vetoes_seen,
          banned: themVeto.banned,
          picked: themVeto.picked,
          banned_against_them: themVeto.banned_against,
          ban_habit: themBanHabit,
        },
      },
      reasons,
    };
  });

  // Strip internal BigInt helpers before returning JSON-serializable output.
  const cleanMaps = mapEntries.map(({ _gap_num, _gap_den, ...rest }) => rest);

  // Revision 4: When pool is unknown, leave all orders empty with reason pool_unknown, while returning per-map records.
  if (pool.status === "unknown") {
    return {
      schema: MATCH_PREP_SCHEMA,
      as_of: asOf,
      teams: {
        us: {
          team_id: usId,
          name: teamNames.get(usId) ?? usId,
          total_maps_before_cutoff: usAllGames.length,
          latest_match_game_id: usLatestRoster.game_id,
          latest_roster_size: usLatestRoster.players.size,
          games_left_out: usGamesLeftOut,
          vetoes_left_out: usVetoesLeftOut,
        },
        them: {
          team_id: themId,
          name: teamNames.get(themId) ?? themId,
          total_maps_before_cutoff: themAllGames.length,
          latest_match_game_id: themLatestRoster.game_id,
          latest_roster_size: themLatestRoster.players.size,
          games_left_out: themGamesLeftOut,
          vetoes_left_out: themVetoesLeftOut,
        },
      },
      config: { ...cfg },
      pool,
      maps: cleanMaps,
      orders: {
        reason: { code: "pool_unknown" },
        pick_order: [],
        pick_order_reason: { code: "pool_unknown" },
        fallback_pick: null,
        fallback_pick_reason: { code: "pool_unknown" },
        ban_order: [],
        practice_order: [],
        likely_banned: [],
        our_usual_bans: [],
      },
    };
  }

  const isThemOftenBans = (m) => m.tags.includes("them_often_bans");
  const isUsOftenBans = (m) => m.tags.includes("us_often_bans");
  const isBothOftenBan = (m) => isThemOftenBans(m) && isUsOftenBans(m);

  // 1. ban_order stays as it is (a map may appear in ban_order, our_usual_bans, and likely_banned).
  const banMaps = mapEntries
    .filter((m) => m.class === "ban")
    .sort((a, b) => {
      const ob = Number(isThemOftenBans(a)) - Number(isThemOftenBans(b));
      if (ob !== 0) return ob;
      const pk = b.veto_this_stage.them.picked - a.veto_this_stage.them.picked;
      if (pk !== 0) return pk;
      const gp = compareTwoGapsExact(
        { gap_num: a._gap_num, gap_den: a._gap_den },
        { gap_num: b._gap_num, gap_den: b._gap_den },
      );
      if (gp !== 0) return gp;
      return cmpAsc(a.map, b.map);
    });

  const banOrder = banMaps.map((m, idx) => ({
    map: m.map,
    rank: idx + 1,
    them_picked: m.veto_this_stage.them.picked,
    gap: m.gap,
    tags: [...m.tags],
    reasons: [
      { code: "ban_priority", them_picked: m.veto_this_stage.them.picked, gap: m.gap },
      ...(isThemOftenBans(m)
        ? [{
            code: "them_often_bans",
            banned: m.veto_this_stage.them.banned,
            vetoes_seen: m.veto_this_stage.them.vetoes_seen,
            them_banned: m.veto_this_stage.them.banned,
            them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
          }]
        : []),
      ...(isUsOftenBans(m)
        ? [{
            code: "us_often_bans",
            banned: m.veto_this_stage.us.banned,
            vetoes_seen: m.veto_this_stage.us.vetoes_seen,
            us_banned: m.veto_this_stage.us.banned,
            us_vetoes_seen: m.veto_this_stage.us.vetoes_seen,
          }]
        : []),
    ],
  }));

  // 2. pick_order: exclude us_often_bans maps completely; sort remaining pick maps by gap DESC.
  const pickMapsAll = mapEntries.filter((m) => m.class === "pick");
  const pickMaps = pickMapsAll
    .filter((m) => !isUsOftenBans(m))
    .sort((a, b) => {
      const gp = compareTwoGapsExact(
        { gap_num: b._gap_num, gap_den: b._gap_den },
        { gap_num: a._gap_num, gap_den: a._gap_den },
      );
      if (gp !== 0) return gp;
      return cmpAsc(a.map, b.map);
    });

  const pickOrderReason =
    pickMaps.length === 0 && pickMapsAll.length > 0
      ? {
          code: "picks_are_our_usual_bans",
          excluded_pick_maps: pickMapsAll.map((m) => m.map).sort(cmpAsc),
          count: pickMapsAll.length,
        }
      : pickMapsAll.length === 0 ? { code: "no_pick_maps" } : null;

  const pickOrder = pickMaps.map((m, idx) => ({
    map: m.map,
    rank: idx + 1,
    gap: m.gap,
    tags: [...m.tags],
    reasons: [
      { code: "pick_priority", gap: m.gap },
      ...(isThemOftenBans(m)
        ? [{
            code: "them_often_bans",
            banned: m.veto_this_stage.them.banned,
            vetoes_seen: m.veto_this_stage.them.vetoes_seen,
            them_banned: m.veto_this_stage.them.banned,
            them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
          }]
        : []),
    ],
  }));

  const practiceMapsAll = mapEntries
    .filter((m) => m.class === "practice")
    .sort((a, b) => {
      const gp = compareTwoGapsExact(
        { gap_num: b._gap_num, gap_den: b._gap_den },
        { gap_num: a._gap_num, gap_den: a._gap_den },
      );
      if (gp !== 0) return gp;
      return cmpAsc(a.map, b.map);
    });

  // fallback_pick skips maps tagged them_often_bans OR us_often_bans; if none left, null with reason code.
  const needsFallbackPick = pickMaps.length === 0 || pickMaps.every((m) => isThemOftenBans(m));
  let fallbackPick = null;
  let fallbackPickReason = null;
  if (needsFallbackPick) {
    const eligiblePractice = practiceMapsAll.filter((m) => !isThemOftenBans(m) && !isUsOftenBans(m));
    if (eligiblePractice.length > 0) {
      const bestPractice = eligiblePractice[0];
      fallbackPick = {
        map: bestPractice.map,
        class: bestPractice.class,
        gap: bestPractice.gap,
        tags: [...bestPractice.tags],
        reasons: [
          {
            code:
              pickMaps.length === 0 && pickMapsAll.length > 0
                ? "picks_are_our_usual_bans"
                : pickMaps.length === 0
                  ? "fallback_no_pick_maps"
                  : "fallback_all_picks_them_often_bans",
            pick_count: pickMaps.length,
            gap: bestPractice.gap,
          },
        ],
      };
    } else {
      fallbackPickReason = {
        code: "no_untagged_practice_maps",
        total_practice_maps: practiceMapsAll.length,
        skipped_them_often_bans: practiceMapsAll.filter((m) => isThemOftenBans(m)).length,
        skipped_us_often_bans: practiceMapsAll.filter((m) => isUsOftenBans(m)).length,
      };
    }
  }

  // our_usual_bans: all maps tagged us_often_bans with class, gap, and both counts.
  const ourUsualBans = mapEntries
    .filter((m) => isUsOftenBans(m))
    .sort((a, b) => b.veto_this_stage.us.banned - a.veto_this_stage.us.banned || cmpAsc(a.map, b.map))
    .map((m) => ({
      map: m.map,
      class: m.class,
      gap: m.gap,
      tags: [...m.tags],
      us_banned: m.veto_this_stage.us.banned,
      us_vetoes_seen: m.veto_this_stage.us.vetoes_seen,
      them_banned: m.veto_this_stage.them.banned,
      them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
      reasons: [
        {
          code: "us_often_bans",
          banned: m.veto_this_stage.us.banned,
          vetoes_seen: m.veto_this_stage.us.vetoes_seen,
          us_banned: m.veto_this_stage.us.banned,
          us_vetoes_seen: m.veto_this_stage.us.vetoes_seen,
        },
        ...(isThemOftenBans(m)
          ? [{
              code: "them_often_bans",
              banned: m.veto_this_stage.them.banned,
              vetoes_seen: m.veto_this_stage.them.vetoes_seen,
              them_banned: m.veto_this_stage.them.banned,
              them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
            }]
          : []),
      ],
    }));

  // likely_banned: maps tagged by BOTH teams with both counts.
  const likelyBanned = mapEntries
    .filter((m) => isBothOftenBan(m))
    .sort((a, b) => {
      const aSum = a.veto_this_stage.us.banned + a.veto_this_stage.them.banned;
      const bSum = b.veto_this_stage.us.banned + b.veto_this_stage.them.banned;
      return bSum - aSum || cmpAsc(a.map, b.map);
    })
    .map((m) => ({
      map: m.map,
      class: m.class,
      tags: [...m.tags],
      us_banned: m.veto_this_stage.us.banned,
      us_vetoes_seen: m.veto_this_stage.us.vetoes_seen,
      them_banned: m.veto_this_stage.them.banned,
      them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
      reasons: [
        {
          code: "both_often_ban",
          us_banned: m.veto_this_stage.us.banned,
          us_vetoes_seen: m.veto_this_stage.us.vetoes_seen,
          them_banned: m.veto_this_stage.them.banned,
          them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
        },
      ],
    }));

  // 3. practice_order: exclude all us_often_bans maps (including both-tagged maps) from every tier.
  const overflowBanMaps = banMaps.slice(cfg.practice_ban_overflow_after).filter((m) => !isUsOftenBans(m));
  const pickedHoldMaps = mapEntries
    .filter((m) => m.class === "hold" && m.veto_this_stage.them.picked > 0 && !isUsOftenBans(m))
    .sort((a, b) => b.veto_this_stage.them.picked - a.veto_this_stage.them.picked || cmpAsc(a.map, b.map));
  const practiceEligible = practiceMapsAll.filter((m) => !isUsOftenBans(m));

  const sortPracticeTier = (list) =>
    [...list].sort((a, b) => {
      const pk = b.veto_this_stage.them.picked - a.veto_this_stage.them.picked;
      if (pk !== 0) return pk;
      const gp = compareTwoGapsExact(
        { gap_num: a._gap_num, gap_den: a._gap_den },
        { gap_num: b._gap_num, gap_den: b._gap_den },
      );
      if (gp !== 0) return gp;
      return cmpAsc(a.map, b.map);
    });

  const practiceCandidates = [
    ...sortPracticeTier(practiceEligible.filter((m) => !isThemOftenBans(m))).map((m) => ({
      m,
      bucket: "practice_contested",
      reasons: [{ code: "practice_map", them_picked: m.veto_this_stage.them.picked, gap: m.gap }],
    })),
    ...overflowBanMaps
      .filter((m) => !isThemOftenBans(m))
      .map((m) => ({
        m,
        bucket: "ban_overflow",
        reasons: [
          { code: "ban_beyond_first_two", ban_rank: banMaps.indexOf(m) + 1, them_picked: m.veto_this_stage.them.picked, gap: m.gap },
        ],
      })),
    ...pickedHoldMaps
      .filter((m) => !isThemOftenBans(m))
      .map((m) => ({
        m,
        bucket: "hold_opponent_picked",
        reasons: [{ code: "hold_opponent_picked", them_picked: m.veto_this_stage.them.picked }],
      })),
    ...sortPracticeTier(practiceEligible.filter((m) => isThemOftenBans(m))).map((m) => ({
      m,
      bucket: "them_often_bans_last",
      reasons: [
        { code: "practice_map", them_picked: m.veto_this_stage.them.picked, gap: m.gap },
        {
          code: "them_often_bans",
          banned: m.veto_this_stage.them.banned,
          vetoes_seen: m.veto_this_stage.them.vetoes_seen,
          them_banned: m.veto_this_stage.them.banned,
          them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
        },
      ],
    })),
    ...overflowBanMaps
      .filter((m) => isThemOftenBans(m))
      .map((m) => ({
        m,
        bucket: "them_often_bans_last",
        reasons: [
          { code: "ban_beyond_first_two", ban_rank: banMaps.indexOf(m) + 1, them_picked: m.veto_this_stage.them.picked, gap: m.gap },
          {
            code: "them_often_bans",
            banned: m.veto_this_stage.them.banned,
            vetoes_seen: m.veto_this_stage.them.vetoes_seen,
            them_banned: m.veto_this_stage.them.banned,
            them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
          },
        ],
      })),
    ...pickedHoldMaps
      .filter((m) => isThemOftenBans(m))
      .map((m) => ({
        m,
        bucket: "them_often_bans_last",
        reasons: [
          { code: "hold_opponent_picked", them_picked: m.veto_this_stage.them.picked },
          {
            code: "them_often_bans",
            banned: m.veto_this_stage.them.banned,
            vetoes_seen: m.veto_this_stage.them.vetoes_seen,
            them_banned: m.veto_this_stage.them.banned,
            them_vetoes_seen: m.veto_this_stage.them.vetoes_seen,
          },
        ],
      })),
  ];

  const practiceOrder = practiceCandidates.map((entry, idx) => ({
    map: entry.m.map,
    rank: idx + 1,
    class: entry.m.class,
    bucket: entry.bucket,
    tags: [...entry.m.tags],
    reasons: entry.reasons,
  }));

  return {
    schema: MATCH_PREP_SCHEMA,
    as_of: asOf,
    teams: {
      us: {
        team_id: usId,
        name: teamNames.get(usId) ?? usId,
        total_maps_before_cutoff: usAllGames.length,
        latest_match_game_id: usLatestRoster.game_id,
        latest_roster_size: usLatestRoster.players.size,
        games_left_out: usGamesLeftOut,
        vetoes_left_out: usVetoesLeftOut,
      },
      them: {
        team_id: themId,
        name: teamNames.get(themId) ?? themId,
        total_maps_before_cutoff: themAllGames.length,
        latest_match_game_id: themLatestRoster.game_id,
        latest_roster_size: themLatestRoster.players.size,
        games_left_out: themGamesLeftOut,
        vetoes_left_out: themVetoesLeftOut,
      },
    },
    config: { ...cfg },
    pool,
    maps: cleanMaps,
    orders: {
      reason: null,
      pick_order: pickOrder,
      pick_order_reason: pickOrderReason,
      fallback_pick: fallbackPick,
      fallback_pick_reason: fallbackPickReason,
      ban_order: banOrder,
      practice_order: practiceOrder,
      likely_banned: likelyBanned,
      our_usual_bans: ourUsualBans,
    },
  };
}
