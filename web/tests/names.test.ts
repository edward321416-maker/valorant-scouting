import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanNames, otherTeamWords, teamName } from "../src/prep/names.ts";

const ev = (opponent: string, team?: { id: string; name: string | null }) => ({ opponent, ...(team ? { team } : {}) });

test("team names lose the data's number once, everywhere the page shows them", () => {
  assert.equal(teamName("MIBR (1)"), "MIBR");
  assert.equal(teamName("100 Thieves"), "100 Thieves");
  const d = cleanNames({
    prep: { teams: { us: { name: "Cloud9" }, them: { name: "MIBR (1)" } } },
    cands: { candidates: [{ evidence: [ev("LOUD (1)", { id: "9", name: "FURIA (2)" })] }], near_misses: [{ evidence: [ev("KRÜ Esports (1)")] }] },
  });
  assert.equal(d.prep.teams.them.name, "MIBR");
  assert.deepEqual(d.cands.candidates[0].evidence[0], { opponent: "LOUD", team: { id: "9", name: "FURIA" } });
  assert.equal(d.cands.near_misses[0].evidence[0].opponent, "KRÜ Esports");
  assert.equal("team" in d.cands.near_misses[0].evidence[0], false);
});

test("games for another team are said in words; none, nothing", () => {
  const furia = { id: "99", name: "FURIA" };
  assert.equal(otherTeamWords({ evidence: [ev("A", furia), ev("B", furia), ev("C", furia), ev("D")] }), "3 of these 4 games were with FURIA.");
  assert.equal(otherTeamWords({ evidence: [ev("A", furia)] }), "1 of these 1 game was with FURIA.");
  assert.equal(otherTeamWords({ evidence: [ev("A", furia), ev("B", { id: "1", name: "LOUD" }), ev("C")] }), "Of these 3 games, 1 with FURIA and 1 with LOUD.");
  assert.equal(otherTeamWords({ evidence: [ev("A"), ev("B")] }), null);
});
