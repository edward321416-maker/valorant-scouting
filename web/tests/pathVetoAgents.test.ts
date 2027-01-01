import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecordSummary } from "../src/path/summary.ts";
import { adaptSummary, agentsOf } from "../src/path/summaryRecord.ts";
import { agentLine, agentsRow } from "../src/path/agentsRow.ts";
import { agentGames, validAgents } from "../src/path/coachComposition.ts";

// Invented numbers and a made-up team name only.
const ctx = { maps: [{ map: "ascent" }, { map: "bind" }, { map: "haven" }, { map: "pearl" }, { map: "split" }] };
const u = (played: number, won: number) => ({ played, won });
const five = (played: number, won: number) => ({ jett: u(played, won), omen: u(played, won), sage: u(played, won), sova: u(played, won), viper: u(played, won) });
// Five games, two won (40%): ten agents, 25 uses and 10 wins between them.
const ten = { astra: u(2, 1), breach: u(2, 1), fade: u(2, 1), "kay/o": u(3, 1), omen: u(5, 2), raze: u(2, 1), sage: u(2, 0), sova: u(3, 2), viper: u(2, 0), yoru: u(2, 1) };
const raw = (them: Record<string, unknown>) => ({
  schema_version: 1, kind: "match_record_summary",
  us: { maps: { ascent: { games: 2, rate: 50 } } },
  them: { maps: them },
});
const summary = readRecordSummary(raw({
  ascent: { games: 3, rate: 67, composition: ["jett", "omen", "sage", "sova", "viper"], agents: five(3, 2) },
  // One game won of three; the agents differ in how they did: jett, sage and sova were in every game, fade won the one game it played.
  bind: { games: 3, rate: 33, composition: "tie", agents: { fade: u(1, 1), jett: u(3, 1), neon: u(1, 0), omen: u(1, 0), raze: u(2, 1), sage: u(3, 1), sova: u(3, 1), viper: u(1, 0) } },
  haven: { games: 0, rate: null },
  pearl: { games: 5, rate: 40, composition: "tie", agents: ten },
  split: { games: 1, rate: 100 },
}), "slot-1", ctx);

test("agents: most games first, then by name; every value is games played and games won", () => {
  const bind = agentsOf(summary.them, "bind");
  assert.deepEqual(bind, { state: "list", games: 3, agents: [
    { agent: "jett", played: 3, won: 1 }, { agent: "sage", played: 3, won: 1 }, { agent: "sova", played: 3, won: 1 },
    { agent: "raze", played: 2, won: 1 }, { agent: "fade", played: 1, won: 1 }, { agent: "neon", played: 1, won: 0 }, { agent: "omen", played: 1, won: 0 }, { agent: "viper", played: 1, won: 0 },
  ] });
});

test("agents: ten agents on one map keep their order, KAY/O is named like the site names it", () => {
  const use = agentsOf(summary.them, "pearl");
  assert.equal(use?.state === "list" && use.agents.length, 10);
  const row = agentsRow("Emberline", "pearl", use);
  assert.equal(row.kind, "list");
  if (row.kind !== "list") return;
  assert.deepEqual(row.items.map((i) => i.name), ["Omen", "KAY/O", "Sova", "Astra", "Breach", "Fade", "Raze", "Sage", "Viper", "Yoru"]);
  // Omen was in every game: its percent is the map's own 40%.
  assert.deepEqual(row.items.slice(0, 3).map((i) => i.rate + i.games), ["40% · 5 G", "33% · 3 G", "67% · 3 G"]);
});

test("agents: a tile reads 'N% · G G' with the percent apart from the games, 0% and 100% and one game included", () => {
  assert.deepEqual(agentLine("fade", 6, 5), { agent: "fade", name: "Fade", rate: "83%", games: " · 6 G", spoken: "won 5 of 6 games" });
  assert.deepEqual(agentLine("neon", 1, 0), { agent: "neon", name: "Neon", rate: "0%", games: " · 1 G", spoken: "won 0 of 1 game" });
  assert.deepEqual(agentLine("raze", 1, 1), { agent: "raze", name: "Raze", rate: "100%", games: " · 1 G", spoken: "won 1 of 1 game" });
  assert.equal(agentLine("omen", 3, 0).rate, "0%");
  assert.equal(agentLine("omen", 3, 3).rate, "100%");
});

test("agents: the percent rounds like the map card, halves up, and an agent in every game shows the card's percent", () => {
  assert.equal(agentLine("omen", 8, 5).rate, "63%"); // 62.5
  assert.equal(agentLine("omen", 3, 1).rate, "33%");
  assert.equal(agentLine("omen", 3, 2).rate, "67%");
  assert.equal(agentLine("omen", 8, 1).rate, "13%"); // 12.5
  // Every game of the map: the same percent as the rate in the file, for every rate this rounding gives.
  for (let games = 1; games <= 40; games++) for (let won = 0; won <= games; won++) {
    const rate = Math.floor((200 * won + games) / (2 * games));
    assert.equal(agentLine("omen", games, won).rate, rate + "%");
  }
  const row = agentsRow("Emberline", "ascent", agentsOf(summary.them, "ascent"));
  assert.ok(row.kind === "list" && row.items.every((i) => i.rate === "67%" && i.games === " · 3 G"));
});

test("agents: the second line of the row says 'Win rate with each agent'; the title names the team and the map", () => {
  const many = agentsRow("Emberline", "ascent", agentsOf(summary.them, "ascent"));
  assert.deepEqual(many.kind === "list" && [many.title, many.sub, many.items[0].spoken], ["Emberline on Ascent", "Win rate with each agent", "won 2 of 3 games"]);
  const one = readRecordSummary(raw({ bind: { games: 1, rate: 0, composition: ["jett", "omen", "sage", "sova", "viper"], agents: five(1, 0) } }), "k", ctx);
  const row = agentsRow("Emberline", "bind", agentsOf(one.them, "bind"));
  assert.deepEqual(row.kind === "list" && [row.title, row.sub, row.items[0].rate, row.items[0].games, row.items[0].spoken], ["Emberline on Bind", "Win rate with each agent", "0%", " · 1 G", "won 0 of 1 game"]);
});

test("agents: no map selected, no games, and no agents for a map with games each have their own sentence", () => {
  assert.deepEqual(agentsRow("Emberline", null, null), { kind: "message", text: "Select a map to see the agents Emberline used there." });
  assert.equal(agentsRow("Emberline", "haven", agentsOf(summary.them, "haven")).kind === "message" && (agentsRow("Emberline", "haven", agentsOf(summary.them, "haven")) as { text: string }).text, "No official Emberline games on Haven.");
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
  assert.deepEqual(row.kind === "list" && [row.title, row.sub], ["Emberline on Ascent", "Win rate with each agent"]);
});

test("agents: a result that is not true or false leaves no agents, like a missing five", () => {
  const five = ["jett", "omen", "sage", "sova", "viper"] as const;
  assert.deepEqual(agentGames([five], [true]), Object.fromEntries(five.map((a) => [a, { played: 1, won: 1 }])));
  for (const bad of [undefined, null, 1, 0, "true", "false"]) assert.equal(agentGames([five, five], [true, bad as unknown as boolean]), null, String(bad));
  assert.equal(agentGames([five, null], [true, false]), null);
  assert.equal(agentGames([five], []), null);
});

test("agents: W comes from the agents themselves; a huge games value is refused at once and 101 games with 51 wins pass", () => {
  const u = (played: number, won: number) => ({ played, won });
  const five = (played: number, won: number) => ({ jett: u(played, won), omen: u(played, won), sage: u(played, won), sova: u(played, won), viper: u(played, won) });
  // 101 games, 51 of them won: 51 / 101 rounds to 50 % and so does 50 / 101, so only the agents can say which W it is.
  assert.equal(validAgents(five(101, 51), 101, ["jett", "omen", "sage", "sova", "viper"], 50), true);
  assert.equal(validAgents(five(101, 50), 101, ["jett", "omen", "sage", "sova", "viper"], 50), true);
  assert.equal(validAgents(five(101, 52), 101, ["jett", "omen", "sage", "sova", "viper"], 50), false, "52 wins would be 51 %");
  const started = Date.now();
  assert.equal(validAgents(five(3, 2), 1e20, ["jett", "omen", "sage", "sova", "viper"], 67), false);
  assert.equal(validAgents(five(1e20, 1e20), 1e20, ["jett", "omen", "sage", "sova", "viper"], 100), false);
  assert.equal(validAgents(five(3, 2), Infinity, ["jett", "omen", "sage", "sova", "viper"], 67), false);
  assert.ok(Date.now() - started < 200, "no loop over the games");
  // the sum of won must be a multiple of five
  assert.equal(validAgents({ ...five(3, 2), jett: u(3, 1) }, 3, ["jett", "omen", "sage", "sova", "viper"], 67), false);
});
