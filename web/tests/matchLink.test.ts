import { test } from "node:test";
import assert from "node:assert/strict";
import { hasOwnNotes, lineupNote, listLine, matchHref, matchOfTeam, prepHome, readMatchList, stageWords, teamLine } from "../src/matchLink.ts";
import { DEMO } from "../src/prep/route.ts";
import { saveSaved, storeKey } from "../src/prep/store.ts";

// Made-up entries in the shape of matches.json.
const E = (series: string, them: { id: string; name: string; maps?: number; last?: unknown }, over: Record<string, unknown> = {}) => ({
  series,
  us: { id: "1", name: "Alpha", maps: 12 },
  them: { maps: 3, last: null, ...them },
  cutoff_utc: "2025-08-29T23:21:10.842Z",
  league: "Test League",
  season: 2025,
  stage: "Stage 2",
  maps: ["lotus", "Bind"],
  habits: 7,
  ...over,
});
const LIST = [E(DEMO, { id: "2", name: "Bravo (1)" }), E("100", { id: "3", name: "Charlie", last: { date: "2025-04-19T01:49:44Z", stage: "Stage 1" } })];
const read = (v: unknown) => readMatchList("application/json", JSON.stringify(v));

test("the list keeps what the app uses, with clean names and lowercase maps", () => {
  const l = read(LIST)!;
  assert.equal(l.length, 2);
  assert.deepEqual(l[0].them, { id: "2", name: "Bravo", maps: 3, last: null });
  assert.deepEqual(l[0].maps, ["lotus", "bind"]);
  assert.equal(l[0].season, "2025");
  assert.equal(stageWords(l[0]), "Test League Stage 2 2025");
  assert.equal(listLine(l), "Choose one of the 2 teams Alpha met in Test League 2025, then a map: a ban and pick plan, their habits and the rounds behind them, and a note for each player.");
});

test("an HTML answer, junk, an empty list or broken entries give no list", () => {
  assert.equal(readMatchList("text/html", JSON.stringify(LIST)), null);
  assert.equal(readMatchList(null, "  <!doctype html>"), null);
  assert.equal(readMatchList("text/plain", "not found"), null);
  assert.equal(readMatchList("application/json", ""), null);
  assert.equal(read(null), null);
  assert.equal(read({}), null);
  assert.equal(read([]), null);
  assert.equal(read([{ series: "1" }]), null);
  // One broken entry is left out, the rest stay; a repeated series is kept once.
  assert.deepEqual(read([LIST[0], E("x", { id: "4", name: "D" }), E("200", { id: "", name: "E" }), E("300", { id: "5", name: "F" }, { cutoff_utc: "no" }), LIST[0]])!.map((m) => m.series), [DEMO]);
});

test("a new stage: the card says when the opponent last played, from pre-match data only", () => {
  const l = read(LIST)!;
  assert.equal(lineupNote(l[0]), null);
  assert.equal(lineupNote(l[1]), "First match of the stage. Charlie last played on Apr 18, so players may have changed."); // Pacific Time
  assert.equal(read([E("1", { id: "2", name: "B", last: { date: "2025-04-19T01:49:44Z", stage: "Stage 2" } })])![0].them.last?.stage, "Stage 2");
  assert.equal(lineupNote(read([E("1", { id: "2", name: "B", last: { date: "2025-04-19T01:49:44Z", stage: "Stage 2" } })])![0]), null);
  assert.equal(read([E("1", { id: "2", name: "B", last: { date: "never", stage: "Stage 1" } })])![0].them.last, null);
});

test("a team's page: an opponent leads to its own match, the scouting team to the list, others to nothing", () => {
  const l = read(LIST)!;
  assert.equal(matchOfTeam(l, "3")?.entry?.series, "100");
  assert.deepEqual(matchOfTeam(l, "1"), { side: "us", entry: null });
  assert.equal(matchOfTeam(l, "9"), null);
  assert.equal(matchOfTeam(null, "3"), null);
  assert.equal(teamLine(l[1].them), "Match prep uses only the 3 maps Charlie had finished before this match.");
  assert.equal(teamLine({ ...l[1].them, maps: 1 }), "Match prep uses only the 1 map Charlie had finished before this match.");
});

test("links: step 1, a match, a match on the map of the tab when it has that map", () => {
  const [demo, other] = read(LIST)!;
  assert.equal(prepHome(), "/prep.html");
  assert.equal(prepHome("/scout/"), "/scout/prep.html");
  assert.equal(matchHref(other), "/prep.html?match=100");
  assert.equal(matchHref(other, "Lotus"), "/prep.html?match=100&map=lotus");
  assert.equal(matchHref(other, "pearl"), "/prep.html?match=100");
  // Only the demo match has example notes, and only until the coach has notes of their own.
  assert.equal(matchHref(demo, null, "/scout/"), `/scout/prep.html?match=${DEMO}&example=1`);
  assert.equal(matchHref(demo, "bind", "/", true), `/prep.html?match=${DEMO}&map=bind`);
});

test("own notes are the ones match prep saves for that match: match, then opponent", () => {
  const [demo, other] = read(LIST)!;
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  assert.equal(hasOwnNotes(demo, storage), false);
  saveSaved(storage, storeKey("100", "3"), { notes: {}, copied: { Alice: "sig" } });
  assert.equal(hasOwnNotes(demo, storage), false); // another match's notes do not count
  assert.equal(hasOwnNotes(other, storage), true);
  saveSaved(storage, storeKey(DEMO, "2"), { notes: {}, copied: { Alice: "sig" } });
  assert.equal(hasOwnNotes(demo, storage), true);
  saveSaved(storage, storeKey(DEMO, "2"), { notes: {}, copied: {} }); // nothing left: the entry goes
  assert.equal(hasOwnNotes(demo, storage), false);
  assert.equal(hasOwnNotes(null, storage), false);
  assert.equal(hasOwnNotes(demo, null), false);
  assert.equal(hasOwnNotes(demo, { ...storage, getItem: () => { throw new Error("blocked"); } }), false);
});
