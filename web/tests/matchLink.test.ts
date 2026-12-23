import { test } from "node:test";
import assert from "node:assert/strict";
import { hasOwnNotes, prepHref, readMatchLink, sideOf, teamLine } from "../src/matchLink.ts";
import { saveSaved, storeKey } from "../src/prep/store.ts";

// Made-up match data in the shape of match_prep.json (only the fields the card reads).
const PREP = {
  as_of: { cutoff_utc: "2025-08-29T23:21:10.842Z", scope: { leagues: ["Test League"], season: 2025 } },
  teams: {
    us: { team_id: "1", name: "Alpha", total_maps_before_cutoff: 12 },
    them: { team_id: "2", name: "Bravo", total_maps_before_cutoff: 1 },
  },
  pool: { status: "known", stage: "Stage 9", maps: ["lotus", "bind"] },
  maps: [{ map: "lotus" }, { map: "bind" }],
};
const json = (v: unknown) => readMatchLink("application/json", JSON.stringify(v));

test("the card's words come from the match data", () => {
  const l = json(PREP)!;
  assert.equal(l.heading, "Alpha vs Bravo");
  assert.equal(l.line, "Test League Stage 9, Aug 29, 2025. A map plan, Bravo's habits with the rounds on video, and a note for each player.");
  assert.equal(l.day, "Aug 29"); // the match day in Pacific Time
  assert.deepEqual(l.maps, ["lotus", "bind"]);
  assert.deepEqual(json({ ...PREP, maps: [{ map: " Lotus" }, { map: "" }, null] })!.maps, ["lotus"]);
  const other = json({ ...PREP, teams: { us: { ...PREP.teams.us, name: "Charlie" }, them: PREP.teams.them } })!;
  assert.equal(other.heading, "Charlie vs Bravo");
});

test("the day is Pacific Time, not UTC", () => {
  const l = json({ ...PREP, as_of: { ...PREP.as_of, cutoff_utc: "2025-08-30T02:00:00Z" } })!;
  assert.equal(l.day, "Aug 29");
});

test("only the two teams of the match get the card on their page", () => {
  const l = json(PREP)!;
  assert.equal(sideOf(l, "1")?.name, "Alpha");
  assert.equal(sideOf(l, "2")?.name, "Bravo");
  assert.equal(sideOf(l, "3"), null);
  assert.equal(sideOf(l, null), null);
  assert.equal(teamLine(sideOf(l, "1")!), "Match prep uses only the 12 maps Alpha had finished before this match.");
  assert.equal(teamLine(sideOf(l, "2")!), "Match prep uses only the 1 map Bravo had finished before this match.");
  // A number id in the data still matches the team app's string id.
  assert.equal(sideOf(json({ ...PREP, teams: { ...PREP.teams, us: { ...PREP.teams.us, team_id: 1 } } })!, "1")?.name, "Alpha");
});

test("links open match prep with the example notes, on the map only when the match has it", () => {
  const l = json(PREP)!;
  assert.equal(prepHref(l), "/prep.html?example=1");
  assert.equal(prepHref(l, "lotus"), "/prep.html?example=1&map=lotus");
  assert.equal(prepHref(l, "Lotus"), "/prep.html?example=1&map=lotus");
  assert.equal(prepHref(l, "pearl"), "/prep.html?example=1");
  assert.equal(prepHref(l, null, "/scout/"), "/scout/prep.html?example=1");
});

test("once this browser has the coach's own notes for the match, the links open on them", () => {
  const l = json({ ...PREP, as_of: { ...PREP.as_of, target_series_id: "77" } })!;
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  assert.equal(hasOwnNotes(l, storage), false);
  // Another match's notes do not count. The key is the one match prep saves under: match, then opponent.
  kept.set(storeKey("78", "2"), "{}");
  assert.equal(hasOwnNotes(l, storage), false);
  saveSaved(storage, storeKey("77", "2"), { notes: {}, copied: { Alice: "sig" } });
  assert.equal(hasOwnNotes(l, storage), true);
  saveSaved(storage, storeKey("77", "2"), { notes: {}, copied: {} }); // nothing left: the entry goes
  assert.equal(hasOwnNotes(l, storage), false);
  assert.equal(hasOwnNotes(null, storage), false);
  assert.equal(hasOwnNotes(l, null), false);
  assert.equal(hasOwnNotes(l, { ...storage, getItem: () => { throw new Error("blocked"); } }), false);
  assert.equal(json(PREP)!.notesKey, storeKey("match", "2")); // no match id in the data: the same fallback as match prep
  assert.equal(prepHref(l, null, "/", true), "/prep.html");
  assert.equal(prepHref(l, "Lotus", "/", true), "/prep.html?map=lotus");
  assert.equal(prepHref(l, "pearl", "/", true), "/prep.html");
});

test("no match data, an error page or the app's own HTML gives nothing", () => {
  assert.equal(readMatchLink("text/html", "<!doctype html><html></html>"), null);
  assert.equal(readMatchLink(null, "  <!doctype html>"), null);
  assert.equal(readMatchLink("text/html; charset=utf-8", JSON.stringify(PREP)), null);
  assert.equal(readMatchLink("text/plain", "not found"), null);
  assert.equal(readMatchLink("application/json", ""), null);
  assert.equal(readMatchLink("application/json", "null"), null);
  assert.equal(readMatchLink("application/json", "[]"), null);
  assert.equal(json({ ...PREP, teams: { us: PREP.teams.us } }), null);
  assert.equal(json({ ...PREP, teams: { ...PREP.teams, them: { ...PREP.teams.them, name: "" } } }), null);
  assert.equal(json({ ...PREP, as_of: { cutoff_utc: "not a date" } }), null);
});
