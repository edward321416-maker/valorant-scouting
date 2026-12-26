import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEAM_COUNT, agentName, dayKey, initials, monthName, playersToWatch, shortTeam } from "../src/path/names.ts";

test("shortTeam removes trailing numbers and Esports in any case", () => {
  assert.equal(shortTeam("White Storks (1)"), "White Storks");
  assert.equal(shortTeam("Green Moths eSports"), "Green Moths");
  assert.equal(shortTeam("Blue Herons ESPORTS"), "Blue Herons");
  assert.equal(shortTeam("Gold Toads Esports (2)"), "Gold Toads");
  assert.equal(shortTeam("Red Foxes"), "Red Foxes");
});

test("initials takes up to three first letters of the short name in upper case", () => {
  assert.equal(initials("White Storks (1)"), "WS");
  assert.equal(initials("Green Moths eSports"), "GM");
  assert.equal(initials("North South East West"), "NSE");
  assert.equal(initials("Owls"), "O");
});

test("agentName formats KAY/O and capitalizes other agent keys", () => {
  assert.equal(agentName("kay/o"), "KAY/O");
  assert.equal(agentName("KAY/O"), "KAY/O");
  assert.equal(agentName("sova"), "Sova");
  assert.equal(agentName("killjoy"), "Killjoy");
});

test("playersToWatch uses singular and plural", () => {
  assert.equal(playersToWatch(1), "1 player to watch");
  assert.equal(playersToWatch(3), "3 players to watch");
  assert.equal(playersToWatch(0), "0 players to watch");
});

test("dayKey and monthName use Pacific Time", () => {
  assert.equal(dayKey("2031-08-29T21:00:00.000Z"), "2031-08-29");
  // 02:00 UTC on May 1 is still April 30 in Pacific Time.
  assert.equal(dayKey("2031-05-01T02:00:00.000Z"), "2031-04-30");
  assert.equal(monthName("2031-04-27T21:00:00.000Z"), "April");
  assert.equal(monthName("2031-05-01T02:00:00.000Z"), "April");
});

test("TEAM_COUNT matches the number of teams in web/public/data/index.json", () => {
  const index = JSON.parse(readFileSync(new URL("../public/data/index.json", import.meta.url), "utf8")) as { teams: unknown[] };
  assert.equal(TEAM_COUNT, index.teams.length);
});
