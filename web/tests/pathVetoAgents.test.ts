import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecordSummary } from "../src/path/summary.ts";
import { adaptSummary, agentsOf } from "../src/path/summaryRecord.ts";
import { agentsRow } from "../src/path/agentsRow.ts";

// Invented numbers and a made-up team name only.
const ctx = { maps: [{ map: "ascent" }, { map: "bind" }, { map: "haven" }, { map: "pearl" }, { map: "split" }] };
const ten = { astra: 2, breach: 2, fade: 2, "kay/o": 3, omen: 5, raze: 2, sage: 2, sova: 3, viper: 2, yoru: 2 };
const raw = (them: Record<string, unknown>) => ({
  schema_version: 1, kind: "match_record_summary",
  us: { maps: { ascent: { games: 2, rate: 50 } } },
  them: { maps: them },
});
const summary = readRecordSummary(raw({
  ascent: { games: 3, rate: 67, composition: ["jett", "omen", "sage", "sova", "viper"], agents: { sova: 3, omen: 3, jett: 3, sage: 3, viper: 3 } },
  bind: { games: 3, rate: 33, composition: "tie", agents: { jett: 3, omen: 1, raze: 2, sage: 3, sova: 3, viper: 1, fade: 1, neon: 1 } },
  haven: { games: 0, rate: null },
  pearl: { games: 5, rate: 40, composition: "tie", agents: ten },
  split: { games: 1, rate: 100 },
}), "slot-1", ctx);

test("agents: most games first, then by name; every value is the count of games", () => {
  const bind = agentsOf(summary.them, "bind");
  assert.deepEqual(bind, { state: "list", games: 3, agents: [
    { agent: "jett", games: 3 }, { agent: "sage", games: 3 }, { agent: "sova", games: 3 },
    { agent: "raze", games: 2 }, { agent: "fade", games: 1 }, { agent: "neon", games: 1 }, { agent: "omen", games: 1 }, { agent: "viper", games: 1 },
  ] });
});

test("agents: ten agents on one map keep their order, KAY/O is named like the site names it", () => {
  const use = agentsOf(summary.them, "pearl");
  assert.equal(use?.state === "list" && use.agents.length, 10);
  const row = agentsRow("Emberline", "pearl", use);
  assert.equal(row.kind, "list");
  if (row.kind !== "list") return;
  assert.deepEqual(row.items.map((i) => i.name), ["Omen", "KAY/O", "Sova", "Astra", "Breach", "Fade", "Raze", "Sage", "Viper", "Yoru"]);
  assert.deepEqual(row.items.slice(0, 3).map((i) => i.count), ["5 of 5", "3 of 5", "3 of 5"]);
});

test("agents: one game says '1 game', several say 'N games'; the title names the team and the map", () => {
  const one = readRecordSummary(raw({ bind: { games: 1, rate: 0, composition: ["jett", "omen", "sage", "sova", "viper"], agents: { jett: 1, omen: 1, sage: 1, sova: 1, viper: 1 } } }), "k", ctx);
  const row = agentsRow("Emberline", "bind", agentsOf(one.them, "bind"));
  assert.deepEqual(row.kind === "list" && [row.title, row.sub, row.items[0].count], ["Emberline on Bind", "Agents in 1 game", "1 of 1"]);
  const many = agentsRow("Emberline", "ascent", agentsOf(summary.them, "ascent"));
  assert.deepEqual(many.kind === "list" && [many.title, many.sub, many.items[0].count], ["Emberline on Ascent", "Agents in 3 games", "3 of 3"]);
});

test("agents: no map selected, no games, and no agents for a map with games each have their own sentence", () => {
  assert.deepEqual(agentsRow("Emberline", null, null), { kind: "message", text: "Select a map to see Emberline's agents there." });
  assert.equal(agentsRow("Emberline", "haven", agentsOf(summary.them, "haven")).kind === "message" && (agentsRow("Emberline", "haven", agentsOf(summary.them, "haven")) as { text: string }).text, "Emberline has no official games on Haven.");
  const missing = agentsRow("Emberline", "split", agentsOf(summary.them, "split"));
  assert.deepEqual(missing, { kind: "message", text: "Agents unavailable for this map.", hidden: "Emberline on Split. " });
  const none = agentsRow("Emberline", "haven", agentsOf(summary.them, "haven"));
  assert.equal(none.kind === "message" && none.hidden, undefined, "only the unavailable sentence needs the hidden team and map");
});

test("agents: a map the file does not list is 'unavailable', and a summary with no agents at all gives no row", () => {
  assert.deepEqual(agentsOf(summary.them, "lotus"), { state: "unavailable" });
  const old = readRecordSummary(raw({ ascent: { games: 3, rate: 67 }, haven: { games: 0, rate: null } }), "k", ctx);
  assert.equal(agentsOf(old.them, "ascent"), null);
  assert.equal(agentsOf(old.them, "haven"), null);
  assert.equal(adaptSummary(old).opponentAgents("ascent"), null);
  assert.deepEqual(adaptSummary(summary).opponentAgents("haven"), { state: "none" });
});

test("agents: the list rows carry no hidden copy of themselves; the live text is the title and the line below it", () => {
  const row = agentsRow("Emberline", "ascent", agentsOf(summary.them, "ascent"));
  assert.equal(Object.hasOwn(row, "say"), false);
  assert.deepEqual(row.kind === "list" && [row.title, row.sub], ["Emberline on Ascent", "Agents in 3 games"]);
});
