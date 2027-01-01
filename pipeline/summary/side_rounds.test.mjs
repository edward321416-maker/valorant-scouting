// Attack/defense rounds in the public summary. All data here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { buildSummaryForView } from "./build_match_record_summary.mjs";
import { validatePublicSummary } from "./publish_manifest.mjs";
import { computeRecordSummary, computeSideSummary } from "./record_summary.mjs";
import { addSideRounds, createRoundCollector, gameRoundsProblem, gameSideRounds, teamSideRounds } from "./side_rounds.mjs";
import { roundsFit } from "../../web/src/path/roundRules.ts";

const FIVE = ["p1", "p2", "p3", "p4", "p5"];
const OTHER_FIVE = ["p1", "p2", "p3", "p4", "p9"];
const CUTOFF = "2031-08-29T18:00:00Z";
const TEAM = "97";
const OPP = "81";

/** Feed envelopes for one game: `plan` is a list of [our side, winner] per round, in order. */
function gameEnvelopes(gameId, plan, { at = "2031-08-20T10:00:00Z", restart = [] } = {}) {
  const envs = [{ occurredAt: at, events: [{ type: "game-started-round", actor: { id: gameId } }] }];
  plan.forEach(([side, winner], i) => {
    const n = i + 1;
    const freeze = {
      occurredAt: at,
      events: [{ type: "round-ended-freezetime", actor: { state: { sequenceNumber: n, teams: [
        { id: TEAM, side },
        { id: OPP, side: side === "attacker" ? "defender" : "attacker" },
      ] } } }],
    };
    if (restart.includes(n)) {
      // A first attempt with the opposite sides, won by the other team; then the round restarts: only the last attempt counts.
      const flipped = { occurredAt: at, events: [{ type: "round-ended-freezetime", actor: { state: { sequenceNumber: n, teams: [
        { id: TEAM, side: side === "attacker" ? "defender" : "attacker" },
        { id: OPP, side },
      ] } } }] };
      envs.push(flipped);
      envs.push({ occurredAt: at, events: [{ type: "team-won-round", actor: { id: winner === TEAM ? OPP : TEAM }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: gameId }] } }] });
    }
    envs.push(freeze);
    envs.push({ occurredAt: at, events: [{ type: "team-won-round", actor: { id: winner }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: gameId }] } }] });
  });
  return envs;
}

/** A regulation plan: 12 rounds on `first`, then the other side, `ours` and `theirs` won in the order given by `wins`. */
function plan(first, wins) {
  const other = first === "attacker" ? "defender" : "attacker";
  return wins.map((w, i) => [i < 12 ? first : other, w ? TEAM : OPP]);
}

function roundsOf(gameId, p, opts, tamper = (envs) => envs) {
  const c = createRoundCollector();
  for (const env of tamper(gameEnvelopes(gameId, p, opts))) c.add(env);
  return c.byGame().get(gameId);
}
const won = (gameId, n, winner) => ({ occurredAt: "2031-08-20T10:00:00Z", events: [{ type: "team-won-round", actor: { id: winner }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: gameId }] } }] });
const freezeOf = (gameId, n, teams) => ({ occurredAt: "2031-08-20T10:00:00Z", events: [{ type: "round-ended-freezetime", actor: { state: { sequenceNumber: n, teams } } }] });
/** Envelopes with the freeze of round `n` replaced by one with `teams`. */
const withTeams = (n, teams) => (envs) => envs.map((e) => (e.events[0].type === "round-ended-freezetime" && e.events[0].actor.state.sequenceNumber === n ? freezeOf("g1", n, teams) : e));
const problemOf = (tamper, score = [13, 7]) => gameSideRounds(roundsOf("g1", NORMAL, {}, tamper), TEAM, score).problem;

const W = true, L = false;
// 13-7: first half on attack 8-4, second half on defense 5-3.
const NORMAL = plan("attacker", [W, W, L, W, W, L, W, W, L, W, L, W, W, W, L, W, L, W, L, W]);
// 13-11 after 12-12 with overtime: 12 on defense (7-5), 12 on attack (5-7), overtime attack won, defense won.
const OVERTIME = [
  ...plan("defender", [W, W, W, W, W, W, W, L, L, L, L, L, W, W, W, W, W, L, L, L, L, L, L, L]),
  ["attacker", TEAM],
  ["defender", TEAM],
];

test("rounds per side in a normal game add up to the score", () => {
  const r = teamSideRounds(roundsOf("g1", NORMAL), TEAM, [13, 7]);
  assert.deepEqual(r, { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } });
  assert.deepEqual(teamSideRounds(roundsOf("g1", NORMAL), OPP, [7, 13]), { attack: { played: 8, won: 3 }, defense: { played: 12, won: 4 } });
});

test("overtime rounds count on the side the team had in that round", () => {
  const r = teamSideRounds(roundsOf("g2", OVERTIME), TEAM, [14, 12]);
  assert.deepEqual(r, { attack: { played: 13, won: 6 }, defense: { played: 13, won: 8 } });
});

test("a restarted round counts once: its last attempt, with the last attempt's side and winner", () => {
  // Rounds 3 (attack, lost) and 15 (defense, lost) first ran with the other side and the other winner.
  const r = teamSideRounds(roundsOf("g1", NORMAL, { restart: [3, 15] }), TEAM, [13, 7]);
  assert.deepEqual(r, { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } });
  assert.equal(gameSideRounds(roundsOf("g1", NORMAL, { restart: [3, 15] }), TEAM, [13, 7]).problem, null);
});

test("two different winners within one attempt: no side information; the same winner twice is one winner", () => {
  // As in the review: contradictory winners appended for rounds 1 and 15 (no new freeze). The score would still add up.
  // Appended after later rounds have begun, they are late events now.
  assert.equal(problemOf((envs) => [...envs, won("g1", 1, OPP), won("g1", 15, TEAM)]), "late_event");
  // Within the latest round's attempt: two winners.
  assert.equal(problemOf((envs) => [...envs, won("g1", 20, OPP)]), "conflicting_winner");
  assert.equal(problemOf((envs) => [...envs, won("g1", 20, TEAM)]), null, "the same winner twice is one winner");
});

test("the team must be exactly once in a round's side list, with exactly the text attacker or defender", () => {
  const opp = { id: OPP, side: "defender" };
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "attacker" }, { id: TEAM, side: "defender" }, opp])), "bad_side_entry", "listed twice");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "attacker" }, { id: Number(TEAM), side: "attacker" }, opp])), "bad_side_entry", "listed twice, once as a number");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: ["attacker"] }, opp])), "bad_side_entry", "a list holding the text");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "Attacker" }, opp])), "bad_side_entry", "other case");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "attacker " }, opp])), "bad_side_entry", "trailing space");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "spectator" }, opp])), "bad_side_entry", "unknown value");
  assert.equal(problemOf(withTeams(1, [opp])), "bad_side_entry", "team not listed");
  assert.equal(problemOf(withTeams(1, [])), "bad_side_entry", "empty list");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "attacker" }, opp])), null, "control: the same round written normally");
});

test("rounds must run from 1 to the total score without gaps, and each last attempt must be complete", () => {
  // An extra freeze for round 21 without a winner, after the last complete round.
  assert.equal(problemOf((envs) => [...envs, freezeOf("g1", 21, [{ id: TEAM, side: "defender" }, { id: OPP, side: "attacker" }])]), "incomplete_round");
  // A freeze for round 22 alone leaves 21 out.
  assert.equal(problemOf((envs) => [...envs, freezeOf("g1", 22, [{ id: TEAM, side: "defender" }, { id: OPP, side: "attacker" }])]), "round_gap");
  // Round 1 renumbered to 21 (freeze and winner): 21 rounds counted as 20, but round 1 is missing.
  const renumber = (envs) => envs.map((e) => {
    const ev = e.events[0];
    if (ev.type === "round-ended-freezetime" && ev.actor.state.sequenceNumber === 1) return freezeOf("g1", 21, ev.actor.state.teams);
    if (ev.type === "team-won-round" && ev.target.state.sequenceNumber === 1) return won("g1", 21, ev.actor.id);
    return e;
  });
  assert.equal(problemOf(renumber), "late_event", "round 2 starts after round 21 has begun");
  // The settled last round started again at the end of the feed, its new attempt never finished.
  assert.equal(problemOf((envs) => [...envs, freezeOf("g1", 20, [{ id: TEAM, side: "defender" }, { id: OPP, side: "attacker" }])]), "settled_round_reset");
  // A round missing from the feed, and a sequence number written as text.
  assert.equal(gameSideRounds(roundsOf("g1", NORMAL.slice(0, 19)), TEAM, [13, 7]).problem, "round_count");
  assert.equal(problemOf(withTeams(1, [{ id: TEAM, side: "attacker" }])), null, "control");
  const textNumber = (envs) => envs.map((e) => (e.events[0].type === "round-ended-freezetime" && e.events[0].actor.state.sequenceNumber === 2
    ? { ...e, events: [{ ...e.events[0], actor: { state: { ...e.events[0].actor.state, sequenceNumber: "2" } } }] } : e));
  assert.equal(problemOf(textNumber), "round_gap");
});

test("a game over the round limit or won with fewer than 13 rounds has no side information", () => {
  const long = [];
  for (let i = 0; i < 100; i++) long.push([i % 2 ? "attacker" : "defender", i < 51 ? TEAM : OPP]);
  assert.equal(gameSideRounds(roundsOf("g1", long), TEAM, [51, 49]).problem, "over_round_limit");
  assert.equal(gameSideRounds(roundsOf("g1", NORMAL.slice(0, 13)), TEAM, [9, 4]).problem, "not_over_at_last", "stops at 9-4");
});

test("missing side information gives no rounds for the game", () => {
  assert.equal(teamSideRounds(undefined, TEAM, [13, 7]), null, "no feed rounds");
  assert.equal(teamSideRounds([], TEAM, [13, 7]), null);
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL.slice(0, 19)), TEAM, [13, 7]), null, "a round missing from the feed");
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL), TEAM, [13, 8]), null, "rounds do not add up to the score");
  assert.equal(gameSideRounds(roundsOf("g1", NORMAL), TEAM, [12, 8]).problem, "score_mismatch");
  assert.equal(gameSideRounds(roundsOf("g1", NORMAL), TEAM, [7, 13]).problem, "score_mismatch", "us and them swapped");
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL), "55", [13, 7]), null, "team not in the rounds");
  const noWinner = roundsOf("g1", NORMAL).map((r, i) => (i === 0 ? { ...r, winners: [], everWon: false } : r));
  assert.equal(gameSideRounds(noWinner, TEAM, [13, 7]).problem, "round_count", "an unfinished round 1, replayed as round 2: one round short");
  assert.equal(addSideRounds([{ attack: { played: 1, won: 1 }, defense: { played: 1, won: 0 } }, null]), null);
  assert.equal(addSideRounds([]), null);
});

const R_NORMAL = { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } };
const R_OT = { attack: { played: 13, won: 6 }, defense: { played: 13, won: 8 } };
const game = (id, n, map, startedAt, score, extra = {}) => ({ game_id: id, game_number: n, map, started_at: startedAt, score, five: FIVE, ...extra });

test("rounds cover exactly the games behind games and rate: not after the cutoff, not another five, not the target", () => {
  const { maps, reconciliation } = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent", "lotus"],
    series: [
      { series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [
        game("g1", 1, "bind", "2031-08-20T10:00:00Z", [13, 7], { rounds: R_NORMAL }),
        game("g2", 2, "bind", "2031-08-20T11:00:00Z", [14, 12], { rounds: R_OT }),
      ] },
      // After the cutoff: never counted, neither in games nor in rounds.
      { series_id: "s2", ended_at: "2031-08-30T12:00:00Z", games: [
        game("g3", 1, "bind", "2031-08-30T10:00:00Z", [13, 0], { rounds: { attack: { played: 12, won: 12 }, defense: { played: 1, won: 1 } } }),
      ] },
      // An older five: not behind the rate, so not in the rounds.
      { series_id: "s3", ended_at: "2031-08-10T12:00:00Z", games: [
        game("g4", 1, "bind", "2031-08-10T10:00:00Z", [5, 13], { five: OTHER_FIVE, rounds: { attack: { played: 6, won: 1 }, defense: { played: 12, won: 4 } } }),
      ] },
      { series_id: "900001", ended_at: "2031-08-21T12:00:00Z", games: [
        game("g5", 1, "bind", "2031-08-21T10:00:00Z", [13, 1], { rounds: { attack: { played: 12, won: 12 }, defense: { played: 2, won: 1 } } }),
      ] },
      { series_id: "s4", ended_at: "2031-08-19T12:00:00Z", games: [game("g6", 1, "ascent", "2031-08-19T10:00:00Z", [9, 13], { rounds: null })] },
    ],
  });
  assert.deepEqual(maps.bind, { games: 2, rate: 100, rounds: { attack: { played: 25, won: 14 }, defense: { played: 21, won: 13 } } });
  assert.deepEqual(Object.keys(maps.bind), ["games", "rate", "rounds"]);
  // Missing side information in a counted game: the map keeps games and rate, and has no rounds.
  assert.deepEqual(maps.ascent, { games: 1, rate: 0 });
  // No games: no rounds, and no 0%.
  assert.deepEqual(maps.lotus, { games: 0, rate: null });
  assert.equal(reconciliation.rounds_maps, 1);
  assert.equal(reconciliation.rounds_missing_maps, 1);
  assert.equal(reconciliation.rounds_missing_games, 1);
  assert.equal(reconciliation.reconciled, true);
  const played = maps.bind.rounds.attack.played + maps.bind.rounds.defense.played;
  const won = maps.bind.rounds.attack.won + maps.bind.rounds.defense.won;
  assert.equal(played, 13 + 7 + 14 + 12, "all rounds of the two counted games");
  assert.equal(won, 13 + 14, "rounds won add up to the scores");
});

test("one game without side information leaves the map without rounds, even when the others have them", () => {
  const { maps, reconciliation } = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind"],
    series: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [
      game("g1", 1, "bind", "2031-08-20T10:00:00Z", [13, 7], { rounds: R_NORMAL }),
      game("g2", 2, "bind", "2031-08-20T11:00:00Z", [14, 12]),
    ] }],
  });
  assert.deepEqual(maps.bind, { games: 2, rate: 100 });
  assert.equal(reconciliation.rounds_missing_maps, 1);
});

test("duplicate rows that disagree on rounds leave that game without side information", () => {
  const base = game("g1", 1, "bind", "2031-08-20T10:00:00Z", [13, 7], { rounds: R_NORMAL });
  const run = (other) => computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind"],
    series: [
      { series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [base] },
      { series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [other] },
    ],
  }).maps.bind;
  assert.deepEqual(run({ ...base }), { games: 1, rate: 100, rounds: R_NORMAL });
  assert.deepEqual(run({ ...base, rounds: { attack: { played: 12, won: 9 }, defense: { played: 8, won: 4 } } }), { games: 1, rate: 100 });
});

test("composition stays after rounds for the opponent, so removing rounds gives the old cell", () => {
  const g = (id, n, t) => game(id, n, "bind", t, [13, 7], { rounds: R_NORMAL, agents: ["sova", "omen", "jett", "viper", "sage"] });
  const { summary } = computeRecordSummary({
    usSeries: [],
    themSeries: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [g("g1", 1, "2031-08-20T10:00:00Z"), g("g2", 2, "2031-08-20T11:00:00Z")] }],
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind"],
  });
  assert.deepEqual(Object.keys(summary.them.maps.bind), ["games", "rate", "rounds", "composition", "agents"]);
  const { rounds, agents, ...old } = summary.them.maps.bind;
  assert.deepEqual(agents, Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 2, won: 2 }])));
  assert.deepEqual(rounds, { attack: { played: 24, won: 16 }, defense: { played: 16, won: 10 } });
  assert.deepEqual(old, { games: 2, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"] });
  assert.deepEqual(validatePublicSummary(summary, ["bind"]), []);
});

test("builder reads rounds from the series feed: normal and overtime games, none for the game after the cutoff", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "summary-rounds-"));
  try {
    const viewDir = join(tmp, "view");
    mkdirSync(join(viewDir, "meta"), { recursive: true });
    mkdirSync(join(viewDir, "val"), { recursive: true });
    const feed = (sid, end, games) => {
      const envs = [];
      for (const [gid, p] of games) envs.push(...gameEnvelopes(gid, p));
      envs.push({ occurredAt: end, events: [{ type: "team-won-series", actor: { id: TEAM } }] });
      const file = `val/events_${sid}.jsonl.zst`;
      writeFileSync(join(viewDir, file), zstdCompressSync(Buffer.from(envs.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8")));
      return file;
    };
    const f1 = feed("5001", "2031-08-20T12:00:00Z", [["g1", NORMAL], ["g2", OVERTIME]]);
    const f2 = feed("5002", "2031-08-30T12:00:00Z", [["g3", NORMAL]]);
    const f3 = feed("5003", "2031-08-21T12:00:00Z", []); // no rounds in the feed at all
    writeFileSync(join(viewDir, "val", "series.csv"), `series_id,file\n5001,${f1}\n5002,${f2}\n5003,${f3}\n`);
    writeFileSync(join(viewDir, "meta", "games.csv"), [
      "title,series_id,game_id,game_number,map,started_at,finished,winner_team_id,team1_id,team1_score,team2_id,team2_score,session_valid",
      `val,5001,g1,1,bind,2031-08-20T10:00:00Z,True,${TEAM},${TEAM},13,${OPP},7,True`,
      `val,5001,g2,2,bind,2031-08-20T11:00:00Z,True,${TEAM},${OPP},12,${TEAM},14,True`,
      `val,5002,g3,1,bind,2031-08-30T10:00:00Z,True,${TEAM},${TEAM},13,${OPP},7,True`,
      `val,5003,g4,1,lotus,2031-08-21T10:00:00Z,True,${TEAM},${TEAM},13,${OPP},3,True`,
    ].join("\n") + "\n");
    writeFileSync(join(viewDir, "meta", "rosters.csv"), "title,game_id,team_id,player_id,character_name\n" +
      ["g1", "g2", "g3", "g4"].flatMap((g) => FIVE.map((p, i) => `val,${g},${TEAM},${p},${["sova", "omen", "jett", "viper", "sage"][i]}`)).join("\n") + "\n");
    writeFileSync(join(viewDir, "asof.json"), JSON.stringify({ target_series_id: "900001", cutoff_utc: CUTOFF }));
    const prepPath = join(tmp, "match_prep.json");
    writeFileSync(prepPath, JSON.stringify({
      as_of: { target_series_id: "900001", cutoff_utc: CUTOFF },
      teams: { us: { team_id: "79" }, them: { team_id: TEAM } },
      maps: [{ map: "bind" }, { map: "lotus" }, { map: "ascent" }],
    }));
    const res = await buildSummaryForView({ viewDir, matchPrepPath: prepPath });
    assert.deepEqual(res.summary.them.maps.bind, {
      games: 2,
      rate: 100,
      rounds: { attack: { played: 25, won: 14 }, defense: { played: 21, won: 13 } },
      composition: ["jett", "omen", "sage", "sova", "viper"],
      agents: Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 2, won: 2 }])),
    });
    assert.deepEqual(res.summary.them.maps.lotus, { games: 1, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"], agents: Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 1, won: 1 }])) });
    assert.deepEqual(res.summary.them.maps.ascent, { games: 0, rate: null });
    assert.equal(res.reconciliation.them.excluded_end_at_or_after_cutoff, 1);
    assert.equal(res.reconciliation.them.rounds_missing_maps, 1);
    assert.deepEqual(validatePublicSummary(res.summary, ["bind", "lotus", "ascent"]), []);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the release check accepts summaries with and without rounds and refuses tampered rounds", () => {
  const pool = ["bind", "ascent"];
  const sum = (cell, ascent = { games: 0, rate: null }) => ({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: cell, ascent } }, them: { maps: {} } });
  assert.deepEqual(validatePublicSummary(sum({ games: 2, rate: 50 }), pool), []);
  assert.deepEqual(validatePublicSummary(sum({ games: 2, rate: 50, rounds: { attack: { played: 20, won: 9 }, defense: { played: 24, won: 13 } } }), pool), []);
  const bad = [
    ["won over played", { games: 2, rate: 50, rounds: { attack: { played: 20, won: 21 }, defense: { played: 24, won: 13 } } }],
    ["negative", { games: 2, rate: 50, rounds: { attack: { played: -1, won: 0 }, defense: { played: 24, won: 13 } } }],
    ["fractional", { games: 2, rate: 50, rounds: { attack: { played: 20.5, won: 9 }, defense: { played: 24, won: 13 } } }],
    ["text", { games: 2, rate: 50, rounds: { attack: { played: "20", won: 9 }, defense: { played: 24, won: 13 } } }],
    ["one side only", { games: 2, rate: 50, rounds: { attack: { played: 20, won: 9 } } }],
    ["an extra side field", { games: 2, rate: 50, rounds: { attack: { played: 20, won: 9 }, defense: { played: 24, won: 13 }, overtime: { played: 2, won: 1 } } }],
    ["an extra count field", { games: 2, rate: 50, rounds: { attack: { played: 20, won: 9, pct: 45 }, defense: { played: 24, won: 13 } } }],
    ["a rate inside", { games: 2, rate: 50, rounds: { attack: { played: 20, won: 9 }, defense: { played: 24, won: 13, rate: 54 } } }],
    ["fewer rounds than games", { games: 2, rate: 50, rounds: { attack: { played: 1, won: 0 }, defense: { played: 0, won: 0 } } }],
    ["absurd total", { games: 1, rate: 100, rounds: { attack: { played: 500, won: 13 }, defense: { played: 0, won: 0 } } }],
    ["rounds as a list", { games: 2, rate: 50, rounds: [20, 9, 24, 13] }],
    ["null rounds", { games: 2, rate: 50, rounds: null }],
  ];
  for (const [name, cell] of bad) assert.notDeepEqual(validatePublicSummary(sum(cell), pool), [], name);
  const onZero = sum({ games: 2, rate: 50 }, { games: 0, rate: null, rounds: { attack: { played: 0, won: 0 }, defense: { played: 0, won: 0 } } });
  assert.notDeepEqual(validatePublicSummary(onZero, pool), [], "rounds on a map with no games");
});

test("the round limit is applied before writing: a 100-round game handed in directly is left out, with its reason", () => {
  // As in the review: 50 rounds per side, 51 won. The release check and the site would refuse it, so it is never written.
  const { maps, reconciliation } = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent"],
    series: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [
      game("g1", 1, "bind", "2031-08-20T10:00:00Z", [51, 49], { rounds: { attack: { played: 50, won: 26 }, defense: { played: 50, won: 25 } } }),
      game("g2", 2, "ascent", "2031-08-20T11:00:00Z", [13, 7], { rounds: { attack: { played: 12, won: 9 }, defense: { played: 8, won: 5 } } }),
    ] }],
  });
  assert.deepEqual(maps.bind, { games: 1, rate: 100 });
  assert.deepEqual(maps.ascent, { games: 1, rate: 100 }, "rounds that do not add up to the score are left out too");
  assert.deepEqual(reconciliation.rounds_missing_reasons, { over_round_limit: 1, score_mismatch: 1 });
  assert.equal(validatePublicSummary({ schema_version: 1, kind: "match_record_summary", us: { maps }, them: { maps: {} } }, ["bind", "ascent"]).length, 0);
});

test("the private reconciliation counts why each counted game lost its rounds", async () => {
  const series = [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [
    game("g1", 1, "bind", "2031-08-20T10:00:00Z", [13, 7], { rounds: null, rounds_problem: "conflicting_winner" }),
    game("g2", 2, "bind", "2031-08-20T11:00:00Z", [13, 7], { rounds: null, rounds_problem: "bad_side_entry" }),
    game("g3", 3, "ascent", "2031-08-20T09:00:00Z", [13, 7], { rounds: null, rounds_problem: "round_gap" }),
    game("g4", 4, "lotus", "2031-08-20T08:00:00Z", [13, 7], { rounds: null, rounds_problem: "incomplete_round" }),
    game("g5", 5, "lotus", "2031-08-20T07:00:00Z", [13, 7]),
  ] }];
  const { maps, reconciliation } = computeSideSummary({ series, cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["bind", "ascent", "lotus"] });
  assert.deepEqual(maps, { bind: { games: 2, rate: 100 }, ascent: { games: 1, rate: 100 }, lotus: { games: 2, rate: 100 } });
  assert.deepEqual(reconciliation.rounds_missing_reasons, { conflicting_winner: 1, bad_side_entry: 1, round_gap: 1, incomplete_round: 1, no_side_information: 1 });
  assert.equal(reconciliation.rounds_missing_games, 5);
  assert.equal(reconciliation.rounds_missing_maps, 3);
  assert.equal(reconciliation.reconciled, true);
});

test("the builder passes each game's problem to the reconciliation", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "summary-rounds-why-"));
  try {
    const viewDir = join(tmp, "view");
    mkdirSync(join(viewDir, "meta"), { recursive: true });
    mkdirSync(join(viewDir, "val"), { recursive: true });
    const envs = [...gameEnvelopes("g1", NORMAL), won("g1", 20, OPP), ...gameEnvelopes("g2", NORMAL)];
    envs.push({ occurredAt: "2031-08-20T12:00:00Z", events: [{ type: "team-won-series", actor: { id: TEAM } }] });
    writeFileSync(join(viewDir, "val/f.jsonl.zst"), zstdCompressSync(Buffer.from(envs.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8")));
    writeFileSync(join(viewDir, "val", "series.csv"), "series_id,file\n5001,val/f.jsonl.zst\n");
    writeFileSync(join(viewDir, "meta", "games.csv"), [
      "title,series_id,game_id,game_number,map,started_at,finished,winner_team_id,team1_id,team1_score,team2_id,team2_score,session_valid",
      `val,5001,g1,1,bind,2031-08-20T10:00:00Z,True,${TEAM},${TEAM},13,${OPP},7,True`,
      `val,5001,g2,2,ascent,2031-08-20T11:00:00Z,True,${TEAM},${TEAM},13,${OPP},7,True`,
    ].join("\n") + "\n");
    writeFileSync(join(viewDir, "meta", "rosters.csv"), "title,game_id,team_id,player_id,character_name\n" +
      ["g1", "g2"].flatMap((g) => FIVE.map((p) => `val,${g},${TEAM},${p},sova`)).join("\n") + "\n");
    writeFileSync(join(viewDir, "asof.json"), JSON.stringify({ target_series_id: "900001", cutoff_utc: CUTOFF }));
    const prepPath = join(tmp, "match_prep.json");
    writeFileSync(prepPath, JSON.stringify({ as_of: { target_series_id: "900001", cutoff_utc: CUTOFF }, teams: { us: { team_id: TEAM }, them: { team_id: "79" } }, maps: [{ map: "bind" }, { map: "ascent" }] }));
    const res = await buildSummaryForView({ viewDir, matchPrepPath: prepPath });
    assert.deepEqual(res.summary.us.maps.bind, { games: 1, rate: 100 });
    assert.deepEqual(res.summary.us.maps.ascent, { games: 1, rate: 100, rounds: R_NORMAL });
    assert.deepEqual(res.reconciliation.us.rounds_missing_reasons, { conflicting_winner: 1 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the release check compares rounds with games and rate: 13 rounds won per map won, 13 lost per map lost", () => {
  const sum = (cell) => ({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: cell } }, them: { maps: {} } });
  const ok = (cell) => assert.deepEqual(validatePublicSummary(sum(cell), ["bind"]), [], JSON.stringify(cell));
  const bad = (cell) => assert.notDeepEqual(validatePublicSummary(sum(cell), ["bind"]), [], JSON.stringify(cell));
  // As in the review: a one-game 100% map with zero rounds won across 13 rounds.
  bad({ games: 1, rate: 100, rounds: { attack: { played: 12, won: 0 }, defense: { played: 1, won: 0 } } });
  ok({ games: 1, rate: 100, rounds: { attack: { played: 12, won: 12 }, defense: { played: 1, won: 1 } } });
  bad({ games: 1, rate: 0, rounds: { attack: { played: 12, won: 12 }, defense: { played: 1, won: 1 } } }, "a lost map with 0 rounds lost");
  ok({ games: 1, rate: 0, rounds: { attack: { played: 12, won: 0 }, defense: { played: 1, won: 0 } } });
  // 2 of 3 maps won (67%): at least 26 rounds won and 13 lost.
  ok({ games: 3, rate: 67, rounds: { attack: { played: 30, won: 16 }, defense: { played: 26, won: 13 } } });
  bad({ games: 3, rate: 67, rounds: { attack: { played: 30, won: 15 }, defense: { played: 26, won: 10 } } }, "25 won");
  bad({ games: 3, rate: 67, rounds: { attack: { played: 30, won: 24 }, defense: { played: 26, won: 20 } } }, "12 lost");
  // The limit: 99 rounds per game.
  // The longest finished game under the limit: 50-48 (98 rounds, 49 per side). 51-49 is 100 rounds.
  ok({ games: 1, rate: 100, rounds: { attack: { played: 49, won: 25 }, defense: { played: 49, won: 25 } } });
  bad({ games: 1, rate: 100, rounds: { attack: { played: 50, won: 26 }, defense: { played: 50, won: 25 } } });
});

// Invented shapes like the two the real feeds showed: a round that never finished, then the feed numbered its replay as the next
// round. W/L are this team's results; null is the attempt without a winner.
const sideRun = (side, results) => results.map((r) => [side, r === null ? null : r ? TEAM : OPP]);

test("a replay under the next number is kept: the unfinished attempt is not counted", () => {
  // 13-5: 12 on attack (8-4), an unfinished round 13 on defense, then 6 on defense (5-1).
  const p = [...sideRun("attacker", [W, W, L, W, W, L, W, W, L, W, L, W]), ...sideRun("defender", [null, W, W, W, L, W, W])];
  assert.deepEqual(gameSideRounds(roundsOf("g1", p), TEAM, [13, 5]), { rounds: { attack: { played: 12, won: 8 }, defense: { played: 6, won: 5 } }, problem: null });
  // The same replay inside the first half.
  const q = [...sideRun("attacker", [W, W, L, null, W, W, L, W, W, L, W, L, W]), ...sideRun("defender", [W, W, W, L, W, W])];
  assert.deepEqual(gameSideRounds(roundsOf("g1", q), TEAM, [13, 5]).rounds, { attack: { played: 12, won: 8 }, defense: { played: 6, won: 5 } });
});

test("13 complete rounds before the side switch are dropped", () => {
  // 13-4: rounds 1-11 attack, 12 unfinished on attack, 13 and 14 still on attack, then 4 on defense.
  const p = [...sideRun("attacker", [W, W, L, W, W, W, W, L, L, W, W, null, W, W]), ...sideRun("defender", [W, W, W, L])];
  assert.equal(gameSideRounds(roundsOf("g1", p), TEAM, [13, 4]).problem, "half_order");
  // Without any unfinished round, a 13th attack round is dropped too.
  const q = [...sideRun("attacker", [W, W, L, W, W, W, W, L, L, W, W, W, W]), ...sideRun("defender", [W, W, W, L])];
  assert.equal(gameSideRounds(roundsOf("g1", q), TEAM, [13, 4]).problem, "half_order");
});

test("an unfinished round followed by a complete round on the other side is not its replay, and is dropped", () => {
  const p = [...sideRun("attacker", [W, W, L, W, W, L, W, W, L, W, L, W, null]), ...sideRun("defender", [W, W, W, L, W, W])];
  assert.equal(gameSideRounds(roundsOf("g1", p), TEAM, [13, 5]).problem, "replay_side_change");
});

test("overtime: each pair of rounds after 24 is one attack and one defense round", () => {
  const regulation = plan("defender", [W, W, W, W, W, W, W, L, L, L, L, L, W, W, W, W, W, L, L, L, L, L, L, L]); // 12-12
  const ot = (pairs) => [...regulation, ...pairs.flat().map(([side, w]) => [side, w ? TEAM : OPP])];
  // 16-14 after three overtime pairs, in either order within a pair.
  const good = ot([[["attacker", W], ["defender", L]], [["defender", W], ["attacker", L]], [["attacker", W], ["defender", W]]]);
  assert.deepEqual(gameSideRounds(roundsOf("g1", good), TEAM, [16, 14]).rounds, { attack: { played: 15, won: 7 }, defense: { played: 15, won: 9 } });
  const same = ot([[["attacker", W], ["attacker", W]]]);
  assert.equal(gameSideRounds(roundsOf("g1", same), TEAM, [14, 12]).problem, "half_order");
  const late = ot([[["attacker", W], ["defender", L]], [["defender", W], ["defender", W]]]);
  assert.equal(gameSideRounds(roundsOf("g1", late), TEAM, [15, 13]).problem, "half_order");
  // A second half that switches back early is dropped as well.
  const back = [...plan("attacker", [W, W, L, W, W, L, W, W, L, W, L, W, W, W, L, W, L, W, L]), ["attacker", TEAM]];
  assert.equal(gameSideRounds(roundsOf("g1", back), TEAM, [13, 7]).problem, "half_order");
});

// ---- second look (made-up feeds and summaries from the review)

const teamsOf = (side) => [{ id: TEAM, side }, { id: OPP, side: side === "attacker" ? "defender" : "attacker" }];

test("review: unfinished attempts, late winners and repeated settled freezes are dropped (late events)", () => {
  // Unfinished attempts before the first attack and first defense round, late winners for them after play, then the settled
  // rounds 2 and 17 started again. Score and halves would still match; the split would be 58%/75% instead of 67%/63%.
  const p = [["attacker", null], ...NORMAL.slice(0, 12), ["defender", null], ...NORMAL.slice(12)];
  const tamper = (envs) => [...envs, won("g1", 1, OPP), won("g1", 14, TEAM), freezeOf("g1", 2, teamsOf("attacker")), freezeOf("g1", 17, teamsOf("defender"))];
  assert.equal(gameSideRounds(roundsOf("g1", p, {}, tamper), TEAM, [13, 7]).problem, "late_event");
  assert.deepEqual(gameSideRounds(roundsOf("g1", p), TEAM, [13, 7]).rounds, { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } }, "control: the replays alone are kept");
});

test("a settled round started and won again after later rounds have begun is a late event", () => {
  // Rounds 2 (attack win) and 17 (defense loss) restarted after play with the other winner: totals and halves still match.
  const tamper = (envs) => [...envs, freezeOf("g1", 2, teamsOf("attacker")), won("g1", 2, OPP), freezeOf("g1", 17, teamsOf("defender")), won("g1", 17, TEAM)];
  assert.equal(problemOf(tamper), "late_event");
});

test("a settled latest round that starts again and gets no winner is never taken as a replay", () => {
  // Round 5 is won, started again while it is still the latest round, and the next round carries round 5's result.
  const p = [...NORMAL.slice(0, 5), ...NORMAL.slice(4)];
  const tamper = (envs) => {
    const i = envs.findIndex((e) => e.events[0].type === "team-won-round" && e.events[0].target.state.sequenceNumber === 5);
    return [...envs.slice(0, i + 1), freezeOf("g1", 5, teamsOf("attacker")), ...envs.slice(i + 1)];
  };
  assert.equal(gameSideRounds(roundsOf("g1", p, {}, tamper), TEAM, [13, 7]).problem, "settled_round_reset");
});

test("a game must end when it is decided: 14-7 is not a finished score", () => {
  const p = [...NORMAL, ["defender", TEAM]];
  assert.equal(gameSideRounds(roundsOf("g1", p), TEAM, [14, 7]).problem, "not_over_at_last", "over at 13-7, then one more round");
  assert.equal(gameRoundsProblem({ attack: { played: 12, won: 8 }, defense: { played: 9, won: 6 } }, [14, 7]), "unfinished_score");
  assert.equal(gameRoundsProblem({ attack: { played: 13, won: 7 }, defense: { played: 13, won: 6 } }, [13, 13]), "unfinished_score");
  assert.equal(gameRoundsProblem({ attack: { played: 14, won: 8 }, defense: { played: 13, won: 7 } }, [15, 12]), "unfinished_score", "a lead of three after 24");
  assert.equal(gameRoundsProblem(R_OT, [14, 12]), null, "control: 14-12 after overtime");
});

test("side rounds handed in directly must be possible for one finished game: all 20 rounds on attack is not", () => {
  assert.equal(gameRoundsProblem({ attack: { played: 20, won: 13 }, defense: { played: 0, won: 0 } }, [13, 7]), "side_split");
  assert.equal(gameRoundsProblem({ attack: { played: 11, won: 7 }, defense: { played: 9, won: 6 } }, [13, 7]), "side_split");
  const { maps, reconciliation } = computeSideSummary({
    cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["bind"],
    series: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [game("g1", 1, "bind", "2031-08-20T10:00:00Z", [13, 7], { rounds: { attack: { played: 20, won: 13 }, defense: { played: 0, won: 0 } } })] }],
  });
  assert.deepEqual(maps.bind, { games: 1, rate: 100 });
  assert.deepEqual(reconciliation.rounds_missing_reasons, { side_split: 1 });
});

test("the release check bounds games before comparing rounds, so a huge count fails at once", { timeout: 5000 }, () => {
  // Counts large enough to pass every cheap check, so only the bound stops a search over two billion map counts.
  const games = 2_000_000_000;
  const cell = { games, rate: 50, rounds: { attack: { played: 30 * games, won: 15 * games }, defense: { played: 30 * games, won: 15 * games } } };
  const errors = validatePublicSummary({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: cell } }, them: { maps: {} } }, ["bind"]);
  assert.ok(errors.some((e) => /invalid games/.test(e)), errors.join());
  assert.equal(roundsFit(cell.rounds, games, 50), false);
});

test("the release check: won maps have more rounds won than lost, lost maps fewer, and both sides are possible", () => {
  const sum = (cell) => ({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: cell } }, them: { maps: {} } });
  const bad = (cell, why) => assert.notDeepEqual(validatePublicSummary(sum(cell), ["bind"]), [], why);
  bad({ games: 1, rate: 100, rounds: { attack: { played: 14, won: 6 }, defense: { played: 14, won: 7 } } }, "a 13-15 loss as a 100% map");
  bad({ games: 2, rate: 100, rounds: { attack: { played: 28, won: 13 }, defense: { played: 28, won: 13 } } }, "two won maps, 26-30 in rounds");
  bad({ games: 1, rate: 100, rounds: { attack: { played: 12, won: 8 }, defense: { played: 9, won: 6 } } }, "14-7 in one game");
  bad({ games: 1, rate: 100, rounds: { attack: { played: 20, won: 13 }, defense: { played: 0, won: 0 } } }, "13-7 all on attack");
  bad({ games: 2, rate: 100, rounds: { attack: { played: 35, won: 25 }, defense: { played: 1, won: 1 } } }, "two games, one defense round");
  assert.deepEqual(validatePublicSummary(sum({ games: 2, rate: 100, rounds: { attack: { played: 24, won: 16 }, defense: { played: 16, won: 10 } } }), ["bind"]), [], "control");
});

// ---- recheck of e5b1594

test("the writer replays the game: over at 13-11 after 24 and played on to 14-12 is dropped", () => {
  // OVERTIME with round 24 a win and round 26 a loss: 13-11 after 24, then an overtime pair split, final 14-12.
  const p = OVERTIME.map(([side, w], i) => (i === 23 ? [side, TEAM] : i === 25 ? [side, OPP] : [side, w]));
  assert.equal(gameSideRounds(roundsOf("g1", p), TEAM, [14, 12]).problem, "not_over_at_last");
  assert.equal(gameSideRounds(roundsOf("g1", OVERTIME), TEAM, [14, 12]).problem, null, "control: 12-12, then 14-12");
});

test("a 15-13 double overtime game passes the writer", () => {
  const regulation = plan("defender", [W, W, W, W, W, W, W, L, L, L, L, L, W, W, W, W, W, L, L, L, L, L, L, L]); // 12-12
  const p = [...regulation, ["defender", TEAM], ["attacker", OPP], ["defender", TEAM], ["attacker", TEAM]];
  assert.deepEqual(gameSideRounds(roundsOf("g1", p), TEAM, [15, 13]), { rounds: { attack: { played: 14, won: 6 }, defense: { played: 14, won: 9 } }, problem: null });
});

test("one early round on the other side breaks the first half: half_order itself", () => {
  const p = NORMAL.map(([side, w], i) => (i === 2 ? ["defender", w] : [side, w]));
  assert.equal(gameSideRounds(roundsOf("g1", p), TEAM, [13, 7]).problem, "half_order");
});

test("the release check: two 13-0 games cannot have 14 attack and 12 defense rounds", () => {
  const sum = (rounds) => ({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: { games: 2, rate: 100, rounds } } }, them: { maps: {} } });
  assert.notDeepEqual(validatePublicSummary(sum({ attack: { played: 14, won: 14 }, defense: { played: 12, won: 12 } }), ["bind"]), []);
  for (const a of [2, 13, 24]) assert.deepEqual(validatePublicSummary(sum({ attack: { played: a, won: a }, defense: { played: 26 - a, won: 26 - a } }), ["bind"]), [], `attack ${a}`);
});
