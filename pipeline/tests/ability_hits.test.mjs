import assert from "node:assert/strict";
import { test } from "node:test";
import { abilityFacts, isAbility } from "../ability_hits.mjs";

const cast = (ab) => ({ k: "cast", a: "p", ab });
const dmg = (src, d = 10, v = "e") => ({ k: "damage", a: "p", v, src, dmg: d });

test("many ticks of one cast are one hit cast, a cast without damage is none", () => {
  const x = abilityFacts([cast("snake-bite"), dmg("snake-bite"), dmg("snake-bite"), cast("snake-bite")]).get("p|snake-bite");
  assert.deepEqual(x, { casts: 2, hit_casts: 1, hits: 2, dmg: 20, kills: 0 });
});
test("guns, knife, spike and falls are not abilities", () => {
  assert.deepEqual(["vandal", "knife", "bomb", "fall", "unknown", undefined, "shock-bolt"].map(isAbility), [false, false, false, false, false, false, true]);
});
test("a kill without a gun goes to the last ability that hurt the victim", () => {
  const f = abilityFacts([cast("paint-shells"), dmg("vandal", 50), dmg("paint-shells", 50), { k: "kill", a: "p", v: "e", gun: false }]);
  assert.equal(f.get("p|paint-shells").kills, 1);
  const g = abilityFacts([dmg("paint-shells"), dmg("vandal"), { k: "kill", a: "p", v: "e", gun: true }]);
  assert.equal(g.get("p|paint-shells").kills, 0);
});
test("damage without a cast event still counts as damage, not as a hit cast", () => {
  assert.deepEqual(abilityFacts([dmg("tour-de-force", 150)]).get("p|tour-de-force"), { casts: 0, hit_casts: 0, hits: 1, dmg: 150, kills: 0 });
});
