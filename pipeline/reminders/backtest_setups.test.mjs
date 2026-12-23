// Small synthetic checks for the backtest engine. Run: node --test pipeline/reminders/backtest_setups.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateGame, backtest, bootstrap, fullGrid, END_BUFFER_MS } from "./backtest_setups.mjs";

const DAY = 86_400_000;
const T0 = Date.parse("2025-06-01T12:00:00Z");
const K = "smoke|ABILITY_2|A Main|0"; // one setup key
const pl = (player_id, team_id, over = {}) => ({ player_id, team_id, agent: "omen", side: "defense", elig: 12, combos: { [K]: 6 }, ...over });
const ser = (id, day, players, over = {}) => ({
  id, event: "Stage 2", startMs: T0 + day * DAY, endMs: T0 + day * DAY + END_BUFFER_MS, vetoes: [],
  games: [{ game_id: `${id}-g1`, map: "haven", started_at: new Date(T0 + day * DAY).toISOString(), players }], ...over,
});
const forTarget = (list, id) => backtest(list).cands.filter((c) => c.series === id);

test("a future match never counts, and neither does one that is still running at the cutoff", () => {
  const list = [
    ser("old0", 0, [pl("p1", "T"), pl("q1", "U"), pl("q2", "V")]),
    ser("old", 1, [pl("p1", "T"), pl("q1", "U"), pl("q2", "V")]),
    ser("target", 10, [pl("p1", "T")]),
    ser("future", 20, [pl("p1", "T", { combos: { "x|ABILITY_1|B Main|1": 9 } })]),
    ser("running", 10, [pl("p1", "T", { combos: { "y|ABILITY_1|B Main|1": 9 } })], { startMs: T0 + 9 * DAY, endMs: T0 + 10 * DAY + 3_600_000 }),
  ];
  const keys = new Set(forTarget(list, "target").map((c) => c.combo));
  assert.deepEqual([...keys], [K]);
});

test("a departed player is excluded: only the players of the team's last match are candidates", () => {
  const list = [
    ser("a", 1, [pl("p1", "T"), pl("p2", "T")]),
    ser("a2", 2, [pl("p1", "T"), pl("p2", "T")]),
    ser("b0", 4, [pl("p1", "T"), pl("p3", "T")]),
    ser("b", 5, [pl("p1", "T"), pl("p3", "T")]), // p2 left
    ser("target", 10, [pl("p1", "T"), pl("p3", "T"), pl("p2", "T")]),
  ];
  const players = new Set(forTarget(list, "target").filter((c) => c.team === "T").map((c) => c.player));
  assert.deepEqual([...players].sort(), ["p1", "p3"]);
});

test("the league rate excludes the player's own team, and needs 2+ other players", () => {
  const mk = (id, day, ps) => ser(id, day, ps);
  const full = [pl("p1", "T", { combos: { [K]: 10 } }), pl("p2", "T", { combos: { [K]: 12 } }), pl("u1", "U", { combos: { [K]: 3 } }), pl("v1", "V", { combos: { [K]: 1 } })];
  const base = [mk("a0", 0, full), mk("a", 1, full)];
  const withOthers = forTarget([...base, ser("target", 10, [pl("p1", "T")])], "target").find((c) => c.player === "p1");
  assert.equal(withOthers.league.players, 2); // u1 and v1 only: the teammate p2 and p1 itself are excluded
  assert.equal(withOthers.league.rate, (6 + 2) / (24 + 24)); // two games each
  const three = [pl("p1", "T", { combos: { [K]: 10 } }), pl("p2", "T", { combos: { [K]: 12 } }), pl("u1", "U", { combos: { [K]: 3 } })];
  const lonely = [mk("a0", 0, three), mk("a", 1, three), ser("target", 10, [pl("p1", "T")])];
  assert.equal(forTarget(lonely, "target").find((c) => c.player === "p1").league, null); // one other player: no comparison
});

test("another player with fewer than 8 eligible rounds does not count in the league rate", () => {
  const three = [pl("p1", "T"), pl("u1", "U"), pl("v1", "V", { elig: 3 })];
  const list = [ser("a0", 0, three), ser("a", 1, three), ser("target", 10, [pl("p1", "T")])];
  assert.equal(forTarget(list, "target").find((c) => c.player === "p1").league, null);
});

test("a chance needs 8 eligible rounds in the new match; old data below the candidate floor is not a candidate", () => {
  const old = [pl("p1", "T"), pl("p2", "T", { elig: 3, combos: { [K]: 3 } })];
  const list = [
    ser("a0", 0, old),
    ser("a", 1, old),
    ser("target", 10, [pl("p1", "T", { elig: 7, combos: {} }), pl("p2", "T")]),
  ];
  const c = forTarget(list, "target");
  assert.equal(c.find((x) => x.player === "p1").chance, null); // 7 < 8 eligible rounds
  assert.equal(c.find((x) => x.player === "p2"), undefined); // 6 eligible rounds in total: not a candidate
});

test("the pool is the maps played or vetoed in the same stage before the cutoff; other stages do not count", () => {
  const list = [
    { ...ser("s1", 1, [pl("p1", "T")]), event: "Stage 1" },
    ser("s2", 2, [pl("p1", "T", { combos: { [K]: 6 } })], { vetoes: ["split"] }),
    ser("s3", 3, [pl("p1", "T", { combos: { [K]: 6 } })]),
    ser("target", 10, [pl("p1", "T")]),
  ];
  assert.ok(forTarget(list, "target").length > 0);
  const onlyOldStage = [{ ...ser("s0", 0, [pl("p1", "T")]), event: "Stage 1" }, { ...ser("s1", 1, [pl("p1", "T")]), event: "Stage 1" }, ser("target", 10, [pl("p1", "T")])];
  assert.equal(forTarget(onlyOldStage, "target").length, 0); // haven was only played in stage 1: not in the pool
});

test("the cell counts, resamples whole series and keeps the order lo <= hi", () => {
  const list = [
    ser("a0", 0, [pl("p1", "T"), pl("u1", "U"), pl("v1", "V")]),
    ser("a", 1, [pl("p1", "T"), pl("u1", "U"), pl("v1", "V")]),
    ser("b", 5, [pl("p1", "T"), pl("u1", "U"), pl("v1", "V")]),
    ser("c", 10, [pl("p1", "T", { combos: { [K]: 4 } }), pl("u1", "U"), pl("v1", "V")]),
    ser("d", 15, [pl("p1", "T", { combos: {} }), pl("u1", "U"), pl("v1", "V")]),
  ];
  const { pairs, cands } = backtest(list);
  const cell = fullGrid(pairs, cands).find((x) => x.rate === 0.3 && x.games === 2 && x.elig === 8);
  assert.ok(cell.chances >= 2);
  assert.ok(cell.seen_again >= 0 && cell.seen_again <= 1);
  assert.ok(cell.seen_again_ci.lo <= cell.seen_again_ci.hi);
  const same = (rows) => rows.length;
  assert.deepEqual(bootstrap([{ series: "x" }], same), { lo: null, hi: null }); // one series: no resampling
});

test("aggregateGame counts a setup once per round, however many casts, and skips unknown sides", () => {
  const rounds = [
    { g: "g", n: 1, sides: { T: "attacker", U: "defender" }, w: "T" },
    { g: "g", n: 2, sides: { T: "attacker", U: "defender" }, w: "T" },
    { g: "g", n: 3, sides: { T: "spectator", U: "defender" }, w: "T" }, // unknown side for T: no round for T
  ];
  const casts = [
    ["g", 1, "p1", " Smoke ", "ABILITY_2", 0, 0, 5],
    ["g", 1, "p1", "smoke", "ABILITY_2", 0, 0, 6], // same round, same setup
    ["g", 2, "p1", "smoke", "ABILITY_2", 0, 0, 7],
    ["g", 3, "p1", "smoke", "ABILITY_2", 0, 0, 7],
    ["g", 2, "p1", "smoke", "ABILITY_2", 0, 0, 120], // after 100 s: in no window
  ];
  const roster = [{ team_id: "T", player_id: "p1", character_name: "Omen" }, { team_id: "U", player_id: "u1", character_name: "Jett" }];
  const out = aggregateGame({ game_id: "g" }, rounds, casts, roster, [{ name: "A Main", x: 0, y: 0 }]);
  const p1 = out.find((x) => x.player_id === "p1");
  assert.equal(p1.side, "attack");
  assert.equal(p1.elig, 2);
  assert.deepEqual(p1.combos, { "smoke|ABILITY_2|A Main|0": 2 });
  assert.equal(out.find((x) => x.player_id === "u1" && x.side === "defense").elig, 3);
});

// ---- others, kind and the window x kind table -------------------------------------------------------------------
import { windowKindTable } from "./backtest_setups.mjs";

const SETUP_K = "smoke|ABILITY_2|A Main|4";
const crowdOf = (count, used) => Array.from({ length: count }, (_, i) => pl(`o${i}`, i % 2 ? "U" : "V", { combos: { [SETUP_K]: i < used ? 6 : 1 } }));

test("each candidate carries its window, the as-of share of other teams' players and the kind", () => {
  const mk = (id, day) => ser(id, day, [pl("p1", "T", { combos: { [SETUP_K]: 6 } }), ...crowdOf(8, 2)]);
  const list = [mk("a0", 0), mk("a1", 1), mk("a2", 2), ser("target", 10, [pl("p1", "T", { combos: { [SETUP_K]: 6 } })])];
  const c = backtest(list).cands.find((x) => x.series === "target" && x.player === "p1");
  assert.equal(c.w, 4);
  assert.deepEqual(c.others, { games: 24, used: 6 }); // 3 earlier games x 8 players; 2 of 8 used the setup in 50 % of rounds
  assert.equal(c.kind, "mixed");
});

test("others at the as-of time never include the match itself or a later match", () => {
  const mk = (id, day) => ser(id, day, [pl("p1", "T", { combos: { [SETUP_K]: 6 } }), ...crowdOf(8, 8)]);
  const list = [mk("a0", 0), mk("a1", 1), mk("a2", 2), ser("target", 10, [pl("p1", "T", { combos: { [SETUP_K]: 6 } }), ...crowdOf(8, 0)]), mk("future", 20)];
  const c = backtest(list).cands.find((x) => x.series === "target" && x.player === "p1");
  assert.deepEqual(c.others, { games: 24, used: 24 });
});

test("table: per window and kind, the player's share against the other players' share, with distinct setups", () => {
  const row = (series, w, kind, others, rate, over = {}) => ({ series, team: "T", player: "p1", agent: "omen", map: "haven", side: "defense", combo: `k|S|A|${w}`, w, kind, others, oldRate: 0.5, oldGames: 3, oldElig: 10, chance: { elig: 10, n: rate * 10, rate }, ...over });
  const rows = [
    row("s1", 4, "own", { games: 20, used: 2 }, 0.5),
    row("s2", 4, "own", { games: 20, used: 2 }, 0.1, { player: "p2" }),
    row("s3", 4, "common", { games: 20, used: 18 }, 0.5),
    row("s4", 0, "common", { games: 20, used: 20 }, 0.5),
    row("s5", 4, "own", { games: 20, used: 2 }, 0.5, { chance: null }), // no chance: ignored
  ];
  const t = windowKindTable(rows, { rate: 0.4, games: 3, elig: 8 });
  const own = t.setup.own;
  assert.equal(own.chances, 2);
  assert.equal(own.player_share_25, 0.5);
  assert.equal(own.others_share, 4 / 40);
  assert.equal(own.gap, 0.5 - 0.1);
  assert.equal(own.distinct_setups, 2);
  assert.equal(t.setup.common.chances, 1);
  assert.equal(t.setup.all.chances, 3);
  assert.equal(t.first20.common.chances, 1);
  assert.equal(t.first20.own.chances, 0);
  assert.equal(t.first20.own.player_share_25, null);
});
