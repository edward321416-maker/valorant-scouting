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
import { addSideRounds, createRoundCollector, teamSideRounds } from "./side_rounds.mjs";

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
    envs.push(freeze);
    if (restart.includes(n)) {
      // A first attempt won by the other team, then the round restarts: only the second attempt counts.
      envs.push({ occurredAt: at, events: [{ type: "team-won-round", actor: { id: winner === TEAM ? OPP : TEAM }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: gameId }] } }] });
      envs.push(freeze);
    }
    envs.push({ occurredAt: at, events: [{ type: "team-won-round", actor: { id: winner }, target: { state: { sequenceNumber: n } }, seriesStateDelta: { games: [{ id: gameId }] } }] });
  });
  return envs;
}

/** A regulation plan: 12 rounds on `first`, then the other side, `ours` and `theirs` won in the order given by `wins`. */
function plan(first, wins) {
  const other = first === "attacker" ? "defender" : "attacker";
  return wins.map((w, i) => [i < 12 ? first : other, w ? TEAM : OPP]);
}

function roundsOf(gameId, p, opts) {
  const c = createRoundCollector();
  for (const env of gameEnvelopes(gameId, p, opts)) c.add(env);
  return c.byGame().get(gameId);
}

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

test("a restarted round counts once, its last attempt", () => {
  const r = teamSideRounds(roundsOf("g1", NORMAL, { restart: [3] }), TEAM, [13, 7]);
  assert.deepEqual(r, { attack: { played: 12, won: 8 }, defense: { played: 8, won: 5 } });
});

test("missing side information gives no rounds for the game", () => {
  assert.equal(teamSideRounds(undefined, TEAM, [13, 7]), null, "no feed rounds");
  assert.equal(teamSideRounds([], TEAM, [13, 7]), null);
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL.slice(0, 19)), TEAM, [13, 7]), null, "a round missing from the feed");
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL), TEAM, [13, 8]), null, "rounds do not add up to the score");
  assert.equal(teamSideRounds(roundsOf("g1", NORMAL), "55", [13, 7]), null, "team not in the rounds");
  const odd = roundsOf("g1", NORMAL).map((r, i) => (i === 0 ? { ...r, sides: { ...r.sides, [TEAM]: "spectator" } } : r));
  assert.equal(teamSideRounds(odd, TEAM, [13, 7]), null, "an unknown side value");
  const noWinner = roundsOf("g1", NORMAL).map((r, i) => (i === 0 ? { ...r, w: null } : r));
  assert.equal(teamSideRounds(noWinner, TEAM, [13, 7]), null, "a round without a winner leaves the game short of its score");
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
  assert.deepEqual(Object.keys(summary.them.maps.bind), ["games", "rate", "rounds", "composition"]);
  const { rounds, ...old } = summary.them.maps.bind;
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
    });
    assert.deepEqual(res.summary.them.maps.lotus, { games: 1, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"] });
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
