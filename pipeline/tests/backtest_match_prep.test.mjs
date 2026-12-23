// Invented data only: team ids, maps and times below are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSeriesRecords, computeMatchPrepBacktest } from "../backtest_match_prep.mjs";

const POOL = ["abyss", "ascent", "bind", "haven", "icebox", "lotus", "split"];
const pad = (n) => String(n).padStart(2, "0");

function scenario() {
  const series = [];
  const games = [];
  const vetoBySeries = {};
  /**
   * One best-of-3 between a and b on day `day`. `order` is the seven veto maps in template order
   * (ban a, ban b, pick a, pick b, ban a, ban b, decider). `played` is [map, winner, a rounds, b rounds][].
   */
  function bo3(sid, day, a, b, order, played, { stage = "Stage 1", veto = "full", validGames = true } = {}) {
    series.push({ series_id: sid, event: `VCT Americas 2025: ${stage}`, scheduled_start: `2025-04-${pad(day)}T17:00:00Z`, file: `val/${sid}.jsonl.zst` });
    played.forEach(([map, winner, ra, rb], i) => {
      const valid = validGames === true || !validGames.includes(map);
      games.push({
        title: "val", series_id: sid, game_id: `${sid}-g${i + 1}`, map, started_at: `2025-04-${pad(day)}T${pad(18 + i)}:00:00Z`,
        finished: "True", session_valid: valid ? "True" : "False", team1_id: a, team2_id: b, team1_score: String(ra), team2_score: String(rb), winner_team_id: winner,
      });
    });
    if (veto === "none") return;
    const actors = [a, b, a, b, a, b, null];
    const kinds = ["ban", "ban", "pick", "pick", "ban", "ban", "decider"];
    const n = veto === "full" ? 7 : veto;
    vetoBySeries[sid] = {
      format: "best-of-3",
      has_explicit_veto: true,
      actions: order.slice(0, n).map((map, i) => ({ action: kinds[i], team_id: actors[i], map })),
    };
  }
  return { series, games, vetoBySeries, bo3, run: (opts) => computeMatchPrepBacktest({ games, series, vetoBySeries, seriesEndMs: {}, options: opts }) };
}

// Four earlier Stage 1 series; team C takes part in three counted vetoes and bans abyss twice (often).
function withPriors(s) {
  s.bo3("s1", 1, "A", "B", ["abyss", "bind", "ascent", "haven", "icebox", "lotus", "split"], [["ascent", "A", 13, 9], ["haven", "A", 13, 11]]);
  s.bo3("s2", 2, "C", "D", ["abyss", "icebox", "lotus", "split", "ascent", "bind", "haven"], [["lotus", "C", 13, 5], ["split", "D", 13, 10], ["haven", "C", 13, 8]]);
  s.bo3("s3", 3, "C", "B", ["abyss", "bind", "split", "lotus", "icebox", "haven", "ascent"], [["split", "C", 13, 7], ["lotus", "C", 13, 6]]);
  s.bo3("s4", 4, "D", "C", ["haven", "icebox", "bind", "split", "ascent", "lotus", "abyss"], [["bind", "D", 13, 11], ["split", "C", 13, 3], ["abyss", "D", 13, 12]]);
}

const TARGET_ORDER = ["bind", "abyss", "ascent", "split", "icebox", "haven", "lotus"];
const TARGET_PLAYED = [["ascent", "A", 13, 10], ["split", "C", 13, 4], ["lotus", "C", 13, 9]];

test("buildSeriesRecords keeps the league and season, and the cutoff uses the earlier of schedule and first game", () => {
  const s = scenario();
  withPriors(s);
  s.series.push({ series_id: "x1", event: "Game Changers NA 2025", scheduled_start: "2025-04-05T17:00:00Z" });
  s.games.push({ title: "val", series_id: "x1", game_id: "x1-g1", map: "bind", started_at: "2025-04-05T18:00:00Z", finished: "True", session_valid: "True", team1_id: "A", team2_id: "B", team1_score: "13", team2_score: "2", winner_team_id: "A" });
  s.series.find((r) => r.series_id === "s2").scheduled_start = "2025-04-02T23:00:00Z";
  const records = buildSeriesRecords({ games: s.games, series: s.series, vetoBySeries: s.vetoBySeries });
  assert.deepEqual(records.map((r) => r.series_id), ["s1", "s2", "s3", "s4"]);
  assert.equal(records.find((r) => r.series_id === "s2").cutoff_utc, "2025-04-02T18:00:00.000Z");
});

test("a later match never leaks into the record of an earlier one", () => {
  const base = scenario();
  withPriors(base);
  base.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED);
  const without = base.run();

  const leaked = scenario();
  withPriors(leaked);
  leaked.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED);
  // Ten days later, in another stage: A loses ascent badly many times. Known before t, it would change ascent's class.
  for (let i = 0; i < 4; i++) {
    leaked.bo3(`late${i}`, 16 + i, "A", "C", ["bind", "abyss", "ascent", "split", "icebox", "haven", "lotus"], [["ascent", "C", 0, 13], ["split", "C", 0, 13]], { stage: "Stage 2" });
  }
  const withLater = leaked.run();
  assert.deepEqual(withLater.by_stage["Stage 1"], without.by_stage["Stage 1"]);
  assert.equal(withLater.by_stage["Stage 2"].open.team_matches, 8);
});

test("own picks are counted once per picking team; a pick that was not played is not counted", () => {
  const s = scenario();
  // A's pick (ascent) has no valid game, so only C's pick (split) is counted.
  s.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED, { validGames: ["ascent"] });
  const r = s.run();
  const n = (t) => Object.values(t).reduce((acc, c) => acc + c.n, 0);
  assert.equal(n(r.season.own_pick_by_class), 1);
  assert.equal(n(r.season.own_pick_by_group), 1);
  assert.equal(r.season.picks_not_played, 1);
  // Nothing is known before t, so the rule has no record of split at all.
  assert.equal(r.season.own_pick_by_class.not_evaluated.n, 1);
  assert.equal(r.season.own_pick_by_class.not_evaluated.hits, 1); // C picked split and won it
  assert.equal(r.season.own_pick_by_group.no_recommendation.n, 1);
});

// A has `aGames` earlier games on ascent; C has two. Everything else is the same.
function ascentCase(aGames) {
  const s = scenario();
  s.bo3("s1", 1, "A", "B", ["abyss", "bind", "ascent", "haven", "icebox", "lotus", "split"], [["ascent", "A", 13, 9], ["haven", "A", 13, 11]]);
  if (aGames === 2) s.bo3("s1b", 2, "A", "D", [], [["ascent", "A", 13, 0]], { veto: "none" });
  s.bo3("s2", 3, "C", "D", [], [["ascent", "C", 13, 5]], { veto: "none" });
  s.bo3("s3", 4, "C", "B", [], [["ascent", "C", 13, 7]], { veto: "none" });
  s.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED);
  return s.run().by_stage["Stage 1"].own_pick_by_class;
}

test("a map with one earlier game is hold; a second clearly better game makes it pick", () => {
  const one = ascentCase(1);
  for (const c of ["pick", "practice", "ban"]) assert.equal(one[c].n, 0, c);
  // t: A's ascent (one earlier game) and C's split (none). s1's picks had nothing before them at all.
  assert.equal(one.hold.n, 2);
  assert.equal(one.not_evaluated.n, 2);

  const two = ascentCase(2); // A 26-9 over two maps, C 26-12 over two maps: gap above 5 points
  assert.equal(two.pick.n, 1);
  assert.equal(two.pick.hits, 1);
  assert.equal(two.hold.n, 1);
});

test("a partial veto in the target is not used for ban habits; a complete one is", () => {
  const complete = scenario();
  withPriors(complete);
  complete.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED);
  const rc = complete.run();
  // C has three counted vetoes before t and banned abyss in two of them (often); C bans abyss again in t.
  assert.ok(rc.by_stage["Stage 1"].ban_habit.often.n >= 1);
  assert.ok(rc.by_stage["Stage 1"].ban_habit.often.hits >= 1);

  const partial = scenario();
  withPriors(partial);
  // Only the first three actions are recorded: later bans are unknown, so this match is left out of measure 3.
  partial.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED, { veto: 3 });
  const rp = partial.run();
  const tOnly = (r) => {
    const all = r.by_stage["Stage 1"].ban_habit;
    return Object.values(all).reduce((acc, c) => acc + c.n, 0);
  };
  const priorsOnly = scenario();
  withPriors(priorsOnly);
  assert.equal(tOnly(rp), tOnly(priorsOnly.run()));
  assert.ok(tOnly(rc) > tOnly(rp));
  assert.equal(rp.scope.n_series_with_seven_veto_actions, 4);
});

test("an unknown pool counts as no recommendation", () => {
  const s = scenario();
  // No earlier complete veto in Stage 1: the pool is unknown when t is played.
  s.bo3("s1", 1, "A", "B", [], [["ascent", "A", 13, 9], ["haven", "A", 13, 11]], { veto: "none" });
  s.bo3("t", 6, "A", "C", TARGET_ORDER, TARGET_PLAYED);
  const r = s.run();
  const st = r.by_stage["Stage 1"];
  assert.equal(st.open.team_matches, 4);
  assert.equal(st.open.no_recommendation, 4);
  assert.equal(st.open.with_pool, 0);
  assert.equal(st.own_pick_by_group.no_recommendation.n, 2);
  assert.equal(st.own_pick_by_group.no_recommendation.hits, 2); // A won ascent, C won split
  for (const g of ["pick", "practice", "ban", "our_usual_bans", "hold"]) assert.equal(st.own_pick_by_group[g].n, 0);
  assert.equal(Object.values(st.ban_habit).reduce((acc, c) => acc + c.n, 0), 0);
});
