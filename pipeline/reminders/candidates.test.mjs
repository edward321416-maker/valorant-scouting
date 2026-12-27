// Synthetic checks for the reminder candidate builder. Run: node --test pipeline/reminders/candidates.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FILTER, buildCandidates, candidateRows, knownGames, spot } from "./candidates.mjs";
import { lastLineupAndPool } from "./backtest_setups.mjs";

const DAY = 86_400_000;
const T0 = Date.parse("2025-06-01T12:00:00Z");
const iso = (day) => new Date(T0 + day * DAY).toISOString();
const K = "smoke|ABILITY_2|A Main|0";
const cast = (x, y) => [x, y];
// one player record for one game; `rounds` are the round numbers where the setup was seen
const pl = (player_id, team_id, rounds = [1, 2, 3, 4, 5], over = {}) => ({
  player_id, team_id, agent: "omen", side: "defense", elig: 10,
  combos: { [K]: rounds.length },
  detail: { [K]: { rounds, at: rounds.map(() => cast(1000, 2000)) } },
  ...over,
});
const game = (id, day, players, over = {}) => ({
  game_id: id, game_number: 1, map: "haven", started_at: iso(day),
  teams: { T: "Team T", U: "Team U", V: "Team V" }, players, ...over,
});
const ser = (id, day, players, over = {}) => ({ id, event: "Stage 2", vetoes: [], games: [game(`${id}-g1`, day, players)], ...over });
const ASOF = { schema: 1, target_series_id: "target", cutoff_utc: iso(10), cutoff_source: "first_game_started_at", scope: "x", included_series: 1, included_games: 1, fingerprint: "f" };
const common = {
  teamId: "T", asOf: ASOF,
  names: { p1: "Pee", p2: "Pea", p3: "Pie" },
  abilityName: (_agent, _slot, key) => `Name of ${key}`,
  toUV: (_map, x, y) => [x / 10_000, y / 10_000],
};
const run = (series, extra = {}) => buildCandidates({ ...common, series, ...extra });
// three earlier games for T's p1 + two other teams, so a league rate exists
const three = (rounds = [1, 2, 3, 4, 5, 6]) =>
  [0, 1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T", rounds), pl("u1", "U", [1]), pl("v1", "V", [1, 2])]));

test("the default filter is one small config object: 3 games, 40 %, 8 rounds", () => {
  assert.equal(DEFAULT_FILTER.minGames, 3);
  assert.equal(DEFAULT_FILTER.minRate, 0.4);
  assert.equal(DEFAULT_FILTER.minEligible, 8);
});

test("a candidate carries player, ability, area, window, counts and dates", () => {
  const out = run(three());
  assert.equal(out.candidates.length, 1);
  const c = out.candidates[0];
  assert.deepEqual(c.player, { id: "p1", name: "Pee" });
  assert.equal(c.agent, "omen");
  assert.equal(c.map, "haven");
  assert.equal(c.side, "defense");
  assert.deepEqual(c.ability, { key: "smoke", slot: "ABILITY_2", name: "Name of smoke" });
  assert.equal(c.area, "A Main");
  assert.deepEqual(c.window, { index: 0, label: "0-20 s after the barrier drops", from_s: 0, to_s: 20 });
  assert.equal(c.rounds_seen, 18);
  assert.equal(c.eligible_rounds, 30);
  assert.equal(c.rate, 0.6);
  assert.equal(c.games, 3);
  assert.equal(c.first_seen, iso(0));
  assert.equal(c.last_seen, iso(2));
});

test("evidence lists every earlier game with date, opponent, game number, round numbers and eligible rounds", () => {
  const series = [0, 1, 2].map((d) =>
    ser(`s${d}`, d, [pl("p1", "T", [3, 1, 2, 7]), pl("u1", "U", [1]), pl("v1", "V", [1])], {
      games: [game(`s${d}-g2`, d, [pl("p1", "T", [3, 1, 2, 7]), pl("u1", "U", [1]), pl("v1", "V", [1])], { game_number: 2, teams: { T: "Team T", U: `Opp ${d}` } })],
    }),
  );
  const ev = run(series).candidates[0].evidence;
  assert.deepEqual(ev.map((e) => e.date), [iso(0), iso(1), iso(2)]);
  assert.equal(ev[1].opponent, "Opp 1");
  assert.equal(ev[1].game_number, 2);
  assert.deepEqual(ev[1].rounds, [1, 2, 3, 7]); // sorted
  assert.equal(ev[1].eligible_rounds, 10);
  assert.equal(ev[1].game_id, "s1-g2");
  assert.equal(ev[1].series_id, "s1");
});

test("an evidence game the player played for another team names that team; games for the scouted team do not", () => {
  // p1 moved from U to T: the first game was for U.
  const series = [
    ser("s0", 0, [pl("p1", "U", [1, 2, 3, 4, 5, 6]), pl("v1", "V", [1])], { games: [game("s0-g1", 0, [pl("p1", "U", [1, 2, 3, 4, 5, 6]), pl("v1", "V", [1])], { teams: { U: "Team U", V: "Team V" } })] }),
    ...[1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6]), pl("u1", "U", [1]), pl("v1", "V", [1, 2])])),
  ];
  const ev = run(series).candidates[0].evidence;
  assert.deepEqual(ev[0].team, { id: "U", name: "Team U" });
  assert.equal("team" in ev[1], false);
  assert.equal("team" in ev[2], false);
});

test("the spot uses the caster positions of this setup only, labelled as where the player stood", () => {
  const mk = (d) => {
    const p = pl("p1", "T", [1, 2]);
    p.combos["other|ABILITY_1|B Main|1"] = 2;
    p.detail[K].at = [cast(1000, 2000), cast(3000, 4000)];
    p.detail["other|ABILITY_1|B Main|1"] = { rounds: [4, 5], at: [cast(9000, 9000), cast(9000, 9000)] };
    return ser(`s${d}`, d, [p, pl("u1", "U", [1]), pl("v1", "V", [1])]);
  };
  const s = run([mk(0), mk(1), mk(2)], { filter: { ...DEFAULT_FILTER, minRate: 0.1 } }).candidates.find((c) => c.ability.key === "smoke").spot;
  assert.deepEqual(s.points, [[0.1, 0.2], [0.1, 0.2], [0.1, 0.2], [0.3, 0.4], [0.3, 0.4], [0.3, 0.4]]);
  assert.deepEqual([s.u, s.v, s.near], [0.1, 0.2, 3]);
  assert.match(s.meaning, /where the player stood/i);
  assert.match(s.meaning, /not where the ability landed/i);
});

test("no transform for the map: the spot is null, not 0", () => {
  assert.equal(run(three(), { toUV: () => null }).candidates[0].spot, null);
});

test("spot pins a cast with the most neighbours within 200 game units and the smallest sum of distances", () => {
  const positions = [[2101, 2000], [9000, 9000], [2001, 2000], [1901, 2000], [-1, 0]];
  const toUV = (map, x, y) => x < 0 ? null : common.toUV(map, x, y);
  const { u, v, near, points } = spot([{ map: "haven", positions }], toUV);
  assert.deepEqual([u, v, near], [0.2001, 0.2, 3]);
  assert.deepEqual(points, [[0.19, 0.2], [0.2, 0.2], [0.21, 0.2], [0.9, 0.9]]);
});

test("an exact spot tie uses evidence order, and points are sorted by both coordinates", () => {
  const ev = [
    { map: "haven", positions: [[5000, 5104], [5000, 5000]] },
    { map: "haven", positions: [[1000, 1104], [1000, 1000]] },
  ];
  const { u, v, near, points } = spot(ev, common.toUV);
  assert.deepEqual([u, v, near], [0.5, 0.5104, 2]);
  assert.deepEqual(points, [[0.1, 0.1], [0.1, 0.11], [0.5, 0.5], [0.5, 0.51]]);
});

test("the league rate leaves out the player's own team, and is null with fewer than 2 other players", () => {
  const c = run(three()).candidates[0];
  assert.equal(c.league.players, 2);
  assert.equal(c.league.rate, (3 * 1 + 3 * 2) / (3 * 10 + 3 * 10)); // u1 and v1 only
  const lonely = [0, 1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6]), pl("p2", "T", [1, 2, 3, 4, 5, 6]), pl("u1", "U", [1])]));
  assert.equal(run(lonely).candidates[0].league, null);
});

test("2 games, or a rate under 40 %, fail the filter but a single miss is listed in near_misses with the reason", () => {
  const twoGames = three().slice(0, 2);
  const a = run(twoGames);
  assert.equal(a.candidates.length, 0);
  assert.deepEqual(a.near_misses.map((n) => n.fails), [["games"]]);
  const lowRate = run(three([1, 2, 3])); // 9 / 30 = 30 %
  assert.equal(lowRate.candidates.length, 0);
  assert.deepEqual(lowRate.near_misses.map((n) => n.fails), [["rate"]]);
  const both = run(three([1, 2, 3]).slice(0, 2)); // 2 games and 30 %: two misses, not a near miss
  assert.equal(both.near_misses.length, 0);
});

test("fewer than 8 eligible rounds is never a candidate or a near miss", () => {
  const small = [0, 1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T", [1, 2], { elig: 2 }), pl("u1", "U", [1]), pl("v1", "V", [1])]));
  const out = run(small);
  assert.equal(out.candidates.length + out.near_misses.length, 0);
});

test("a departed player, and a map outside the pool, are not candidates", () => {
  const series = [
    ...three(),
    // T's last match was played without p1: p2 is the lineup now (p3 plays another map)
    ser("last", 5, [pl("p2", "T", [1]), pl("u1", "U", [1])], { games: [game("last-g1", 5, [pl("p2", "T", [1]), pl("u1", "U", [1])], { map: "split" })] }),
  ];
  const out = run(series);
  assert.equal(out.candidates.length, 0); // p1 left; p2 has no repeated setup
  assert.deepEqual(out.context.last_lineup, ["p2"]);
  const old = [0, 1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T"), pl("u1", "U", [1]), pl("v1", "V", [1])], { games: [game(`s${d}-g1`, d, [pl("p1", "T"), pl("u1", "U", [1]), pl("v1", "V", [1])], { map: d === 0 ? "bind" : "haven" })] }));
  // haven is played in the pool; bind too (same stage, before the cutoff): all in the pool. A different stage is not.
  const other = old.map((s) => ({ ...s, event: "Stage 1" }));
  other.push(ser("recent", 4, [pl("p1", "T", [])], { event: "Stage 2", games: [game("recent-g", 4, [pl("p1", "T", [])], { map: "ascent" })] }));
  assert.equal(run(other).candidates.length, 0); // haven and bind only appear in Stage 1: out of the pool
});

test("a game that starts at or after the cutoff never counts", () => {
  const series = [...three(), ser("future", 10, [pl("p1", "T", [1, 2, 3, 4, 5, 6, 7, 8]), pl("u1", "U")])];
  const c = run(series).candidates[0];
  assert.equal(c.games, 3);
  assert.equal(c.last_seen, iso(2));
});

test("candidates are sorted by rate, then by games; the file has as_of and the filter at the top", () => {
  const extra = (d, rounds) => ser(`x${d}`, d, [pl("p1", "T", rounds, { agent: "viper" }), pl("u1", "U", [1], { agent: "viper" }), pl("v1", "V", [1], { agent: "viper" })]);
  const series = [...three([1, 2, 3, 4, 5]), extra(0, [1, 2, 3, 4, 5, 6]), extra(1, [1, 2, 3, 4, 5, 6]), extra(2, [1, 2, 3, 4, 5, 6]), extra(3, [1, 2, 3, 4, 5, 6])];
  const out = run(series);
  assert.deepEqual(out.candidates.map((c) => [c.agent, c.rate, c.games]), [["viper", 0.6, 4], ["omen", 0.5, 3]]);
  assert.deepEqual(out.as_of, ASOF);
  assert.deepEqual(out.filter, DEFAULT_FILTER);
  assert.equal(out.team_id, "T");
  assert.equal(out.kind, "reminder_candidates");
});

test("no outcome field anywhere in the candidate file", () => {
  assert.doesNotMatch(JSON.stringify(run(three())), /outcome/i);
});

test("a missing as_of is refused: a candidate file must say which cutoff it was built for", () => {
  assert.throws(() => buildCandidates({ ...common, series: three(), asOf: null }), /as.?of/i);
});

// ---- others and kind ---------------------------------------------------------------------------------------------
import { OTHERS, kindOf } from "./candidates.mjs";

// one game's other players: `count` players of other teams with 10 eligible rounds, `used` of them with the setup in 5 rounds (50 %), the rest in 1 (10 %)
const crowd = (count, used, over = {}) =>
  Array.from({ length: count }, (_, i) => pl(`o${i}`, i % 2 ? "U" : "V", [1, 2, 3, 4, 5].slice(0, i < used ? 5 : 1), over));
const withCrowd = (count, used) => [0, 1, 2].map((d) => ser(`s${d}`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6]), ...crowd(count, used)]));

test("others constants sit next to the filter, and kind follows them", () => {
  assert.deepEqual(OTHERS, { minElig: 8, usedShare: 0.25, mixedFrom: 0.25, commonFrom: 0.5, minGames: 10 });
  assert.equal(kindOf(0.2, 40), "own");
  assert.equal(kindOf(0.25, 40), "mixed");
  assert.equal(kindOf(0.49, 40), "mixed");
  assert.equal(kindOf(0.5, 40), "common");
  assert.equal(kindOf(0.9, 9), "unknown"); // fewer than 10 games
  assert.equal(kindOf(null, 0), "unknown");
});

test("others: games of other teams' players on the same agent, map and side with 8+ rounds, and how many used the setup in 25 %+ of rounds", () => {
  const c = run(withCrowd(8, 2)).candidates[0]; // 3 games x 8 other players = 24 games, 2 of 8 use it
  assert.deepEqual(c.others, { games: 24, used: 6, share: 0.25, min_rounds: 8, used_from_share: 0.25 });
  assert.equal(c.kind, "mixed");
});

test("others leave out the player's own team, the player, other agents, other sides, and games under 8 eligible rounds", () => {
  const series = withCrowd(8, 8).map((s) => {
    s.games[0].players.push(pl("t2", "T", [1, 2, 3, 4, 5])); // a teammate
    s.games[0].players.push(pl("x1", "U", [1, 2, 3, 4, 5], { agent: "viper" })); // other agent
    s.games[0].players.push(pl("x2", "U", [1, 2, 3, 4, 5], { side: "attack" })); // other side
    s.games[0].players.push(pl("x3", "U", [1, 2, 3, 4, 5], { elig: 7 })); // under 8 rounds
    return s;
  });
  const c = run(series).candidates[0];
  assert.equal(c.others.games, 24);
  assert.equal(c.kind, "common");
});

test("kind: own below 25 %, common from 50 %, unknown under 10 games", () => {
  assert.equal(run(withCrowd(8, 0)).candidates[0].kind, "own");
  assert.equal(run(withCrowd(8, 4)).candidates[0].kind, "common");
  const few = run(withCrowd(3, 3)).candidates[0]; // 9 games
  assert.equal(few.kind, "unknown");
  assert.equal(few.others.games, 9);
});

test("order: own, mixed, unknown, common; by rate within each kind; nothing is removed", () => {
  const mk = (agent, rounds, crowdSize, used) => [0, 1, 2].map((d) => ser(`${agent}${d}`, d, [pl("p1", "T", rounds, { agent }), ...crowd(crowdSize, used, { agent })]));
  const series = [...mk("omen", [1, 2, 3, 4, 5, 6], 8, 8), ...mk("viper", [1, 2, 3, 4, 5], 8, 0), ...mk("sova", [1, 2, 3, 4], 8, 2), ...mk("jett", [1, 2, 3, 4, 5, 6, 7], 3, 3), ...mk("kayo", [1, 2, 3, 4, 5, 6, 7, 8], 8, 8)];
  // p1 plays one agent per series group; the last lineup contains p1
  const out = run(series).candidates.filter((c) => c.player.id === "p1");
  assert.deepEqual(out.map((c) => [c.agent, c.kind]), [["viper", "own"], ["sova", "mixed"], ["jett", "unknown"], ["kayo", "common"], ["omen", "common"]]);
});

test("the setup window has its own label; the timed windows keep theirs", () => {
  const key = "smoke|ABILITY_2|A Main|4";
  const mk = (d) => ser(`s${d}`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6], { combos: { [key]: 6 }, detail: { [key]: { rounds: [1, 2, 3, 4, 5, 6], at: [] } } }), ...crowd(3, 0)]);
  const w = run([mk(0), mk(1), mk(2)]).candidates[0].window;
  assert.equal(w.index, 4);
  assert.equal(w.from_s, null);
  assert.equal(w.to_s, 0);
  assert.match(w.label, /before the barrier/);
  assert.equal(run(three()).candidates[0].window.label, "0-20 s after the barrier drops");
});

test("knownGames + candidateRows for two teams matches two buildCandidates calls, including a transferred player", () => {
  // p1 played s0 for U, then s1 and s2 for T; p2 played all three for U.
  // For T: p1's s0 evidence names team U; s1 and s2 do not.
  // For U: p2 has no transfer; if we also query U with lineup including p1, s1 and s2 name team T and s0 does not.
  const series = [
    ser("s0", 0, [pl("p1", "U", [1, 2, 3, 4, 5, 6]), pl("p2", "U", [1, 2, 3, 4, 5]), pl("v1", "V", [1])], {
      games: [game("s0-g1", 0, [pl("p1", "U", [1, 2, 3, 4, 5, 6]), pl("p2", "U", [1, 2, 3, 4, 5]), pl("v1", "V", [1])], { teams: { U: "Team U", V: "Team V" } })],
    }),
    ...[1, 2].map((d) =>
      ser(`s${d}`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6]), pl("p2", "U", [1, 2, 3, 4, 5]), pl("v1", "V", [1, 2])], {
        games: [game(`s${d}-g1`, d, [pl("p1", "T", [1, 2, 3, 4, 5, 6]), pl("p2", "U", [1, 2, 3, 4, 5]), pl("v1", "V", [1, 2])], { teams: { T: "Team T", U: "Team U" } })],
      }),
    ),
  ];
  const known = knownGames(series, Date.parse(ASOF.cutoff_utc));
  for (const tid of ["T", "U"]) {
    const direct = buildCandidates({ ...common, teamId: tid, series });
    const ctx = lastLineupAndPool(known.history, tid, known.stage);
    const shared = candidateRows(known, { ...common, teamId: tid, lineup: ctx.lineup, pool: ctx.pool });
    assert.deepEqual(shared.candidates, direct.candidates);
    assert.deepEqual(shared.near_misses, direct.near_misses);
  }
  // Check transfer team tagging from both sides using the same `known`.
  const forT = candidateRows(known, { ...common, teamId: "T", lineup: ["p1"], pool: new Set(["haven"]) });
  const evT = forT.candidates[0].evidence;
  assert.deepEqual(evT[0].team, { id: "U", name: "Team U" });
  assert.equal("team" in evT[1], false);
  assert.equal("team" in evT[2], false);

  const forU = candidateRows(known, { ...common, teamId: "U", lineup: ["p1"], pool: new Set(["haven"]) });
  const evU = forU.candidates[0].evidence;
  assert.equal("team" in evU[0], false);
  assert.deepEqual(evU[1].team, { id: "T", name: "Team T" });
  assert.deepEqual(evU[2].team, { id: "T", name: "Team T" });
});

test("knownGames with cutoff null keeps the newest game (including games at or after a cutoff)", () => {
  const series = [...three(), ser("future", 10, [pl("p1", "T", [1, 2, 3, 4, 5, 6, 7, 8]), pl("u1", "U", [1]), pl("v1", "V", [1])])];
  const known = knownGames(series, null);
  assert.ok(known);
  const ctx = lastLineupAndPool(known.history, "T", known.stage);
  const { candidates } = candidateRows(known, { ...common, teamId: "T", lineup: ctx.lineup, pool: ctx.pool });
  assert.equal(candidates[0].games, 4);
  assert.equal(candidates[0].last_seen, iso(10));
});
