// Filtering and ordering of path habits (pipeline/path/habits.mjs). Invented data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_GAP, gapOf, pathHabits, standsOut } from "./habits.mjs";
import { habitKey } from "../reminders/scenes.mjs";

const cand = ({
  id = "1",
  name = "ann",
  agent = "viper",
  map = "lotus",
  side = "attack",
  ability = "snake-bite",
  area = "A Lobby",
  win = 0,
  rate = 0.6,
  leagueRate = 0.2,
  eligible = 20,
  kind = "own",
} = {}) => ({
  player: { id, name },
  agent,
  map,
  side,
  ability: { key: ability, slot: "C", name: ability },
  area,
  window: { index: win },
  rate,
  eligible_rounds: eligible,
  league: leagueRate === undefined ? null : { rate: leagueRate },
  kind,
});

test("standsOut: own and mixed yes, common no, unknown needs missing league rate or gap >= 0.2", () => {
  assert.equal(MIN_GAP, 0.2);
  assert.equal(standsOut(cand({ kind: "own", rate: 0.3, leagueRate: 0.5 })), true);
  assert.equal(standsOut(cand({ kind: "mixed", rate: 0.3, leagueRate: 0.5 })), true);
  assert.equal(standsOut(cand({ kind: "common", rate: 0.9, leagueRate: 0.1 })), false);

  // Floating-point exact boundary: 0.5 - 0.3 is 0.2 (0.20000000000000001) and 0.3 - 0.1 is 0.19999999999999998
  assert.equal(standsOut(cand({ kind: "unknown", rate: 0.3, leagueRate: 0.1 })), true);
  assert.equal(standsOut(cand({ kind: "unknown", rate: 0.5, leagueRate: 0.3 })), true);
  assert.equal(standsOut(cand({ kind: "unknown", rate: 0.29, leagueRate: 0.1 })), false);
  assert.equal(standsOut({ ...cand({ kind: "unknown", rate: 0.15 }), league: null }), true);
  assert.equal(standsOut(cand({ kind: "unknown", rate: 0.15, leagueRate: null })), true);
  assert.equal(gapOf({ ...cand({ rate: 0.45 }), league: null }), 0.45);
});

test("pathHabits: filters by map, standsOut, player and agent (case-insensitive), keeps one per player", () => {
  const five = [
    { id: "1", name: "ann", agent: "viper" },
    { id: "2", name: "bea", agent: "omen" },
  ];
  const rows = [
    cand({ id: "1", agent: "VIPER", map: "Lotus", ability: "poison-cloud", rate: 0.5, leagueRate: 0.1 }),
    cand({ id: "1", agent: "viper", map: "lotus", ability: "snake-bite", rate: 0.7, leagueRate: 0.1 }), // higher gap for player 1
    cand({ id: "1", agent: "killjoy", map: "lotus", ability: "alarmbot", rate: 0.9, leagueRate: 0.0 }), // wrong agent
    cand({ id: "2", agent: "omen", map: "lotus", ability: "paranoia", rate: 0.6, leagueRate: 0.2, kind: "common" }), // common -> dropped
    cand({ id: "2", agent: "omen", map: "bind", ability: "dark-cover", rate: 0.8, leagueRate: 0.1 }), // other map
    cand({ id: "3", agent: "raze", map: "lotus", ability: "paint-shells", rate: 0.9, leagueRate: 0.0 }), // not in five
  ];

  const picked = pathHabits(rows, "lotus", five);
  assert.deepEqual(picked.map(habitKey), ["1|lotus|attack|snake-bite|A Lobby|0"]);
});

test("pathHabits ordering: gap desc, rate desc, eligible_rounds desc, habitKey asc (with 9-decimal rounding)", () => {
  const five = [
    { id: "1", name: "ann", agent: "viper" },
    { id: "2", name: "bea", agent: "omen" },
    { id: "3", name: "cal", agent: "raze" },
    { id: "4", name: "dan", agent: "fade" },
    { id: "5", name: "eli", agent: "cypher" },
  ];
  // p1 vs p2: same gap (0.4), p1 has higher rate (0.7 vs 0.6)
  // p2 vs p3: same gap (0.4) and same rate (0.6, within 1e-10), p2 has higher eligible_rounds (30 vs 20)
  // p3 vs p4: same gap, rate, eligible_rounds; habitKey "3|..." < "4|..."
  // p5: highest gap (0.5)
  const rows = [
    cand({ id: "4", agent: "fade", ability: "haunt", rate: 0.6, leagueRate: 0.2, eligible: 20 }),
    cand({ id: "3", agent: "raze", ability: "boom-bot", rate: 0.6 + 1e-11, leagueRate: 0.2, eligible: 20 }),
    cand({ id: "2", agent: "omen", ability: "paranoia", rate: 0.6, leagueRate: 0.2, eligible: 30 }),
    cand({ id: "1", agent: "viper", ability: "snake-bite", rate: 0.7, leagueRate: 0.3, eligible: 10 }),
    cand({ id: "5", agent: "cypher", ability: "trapwire", rate: 0.5, leagueRate: 0.0, eligible: 8 }),
  ];

  const picked = pathHabits(rows, "lotus", five);
  assert.deepEqual(
    picked.map((h) => h.player.id),
    ["5", "1", "2", "3", "4"],
  );
});
