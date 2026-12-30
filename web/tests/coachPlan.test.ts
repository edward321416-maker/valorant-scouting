import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, copyToOther, editNotes, fresh, playable, simulate, startBook, type Plan, type Team } from "../src/path/coachPlan.ts";
import { canonical, frequentFive } from "../src/path/coachComposition.ts";
import { practiceOn } from "../src/path/coachPractice.ts";
import { hrefOf, readPlace, settle } from "../src/path/route.ts";
import { vetoCounts } from "../src/path/veto.ts";
import type { Five, Scrim } from "../src/path/scrims/model.ts";

const pool = ["bind", "lotus", "haven", "ascent", "icebox", "pearl", "split"];
const known = { status: "known", maps: pool };
const start: Five = ["omen", "jett", "sage", "sova", "viper"];
const alt: Five = ["raze", "jett", "sage", "sova", "viper"];

test("require the full, distinct, known pool and a separate denominator on each side", () => {
  assert.ok(playable(known, pool.slice().reverse()));
  for (const bad of [pool.slice(1), [...pool, "sunset"], [...pool.slice(1), "haven"], [...pool.slice(1), "breeze"]]) {
    assert.equal(playable(known, bad), false);
    assert.equal(playable({ ...known, maps: bad }, pool), false);
  }
  assert.equal(playable({ status: "unknown", maps: pool }, pool), false);
  const us = { vetoes_seen: 5, picked: 0, banned: 0 };
  const them = { vetoes_seen: 2, picked: 1, banned: 1 };
  const prep = { pool: known, maps: [{ map: "bind", veto_this_stage: { us, them } }] };
  assert.deepEqual(vetoCounts(prep, "bind", "us"), us);
  assert.deepEqual(vetoCounts(prep, "bind"), them);
  them.picked = 2;
  assert.equal(vetoCounts(prep, "bind"), null);
  us.vetoes_seen = 0;
  assert.equal(vetoCounts(prep, "bind", "us"), null);
});

function finish(first: Team) {
  let p: Plan = { ...fresh(), first };
  const play = (m: string) => advance(p, pool, { map: m });
  const side = () => advance(p, pool, { side: "Attack" });
  assert.equal(side(), p);
  assert.equal(play("bad"), p);
  for (const map of pool.slice(0, 6)) {
    p = play(map);
    assert.equal(play(map), p);
    if (simulate(p, pool).waiting >= 0) {
      assert.equal(play("split"), p);
      p = side();
      assert.equal(side(), p);
    }
  }
  return p;
}

test("both Bo3 openings, mandatory sides, decider, terminal state and undo", () => {
  for (const first of ["us", "them"] as const) {
    const p = finish(first);
    const v = simulate(p, pool);
    assert.ok(v.done);
    const second = first === "us" ? "them" : "us";
    assert.deepEqual(v.turns.map((x) => x.team), [first, second, first, second, first, second, first]);
    assert.deepEqual(v.sets.map((s) => s.map), ["haven", "ascent", "split"]);
    assert.deepEqual(v.sets.map((s) => s.chooser), [second, first, first]);
    assert.deepEqual(v.sets.map((s) => s.ours), first === "us" ? ["Defense", "Attack", "Attack"] : ["Attack", "Defense", "Defense"]);
    assert.equal(advance(p, pool, { map: "split" }), p);
    assert.equal(simulate({ ...p, moves: p.moves.slice(0, -1) }, pool).waiting, 2);
  }
});

test("branch is independent and stale map edits cannot follow a changed set", () => {
  const p = editNotes({ ...finish("us"), set: 2 }, pool, "split", { attack: "go", Main: start });
  const book = copyToOther({ ...startBook(), A: p });
  assert.equal(book.active, "B");
  assert.notEqual(book.A.notes, book.B.notes);
  const b = editNotes(book.B, pool, "split", { attack: "wait" });
  assert.equal(book.A.notes["2:split"].attack, "go");
  const changed = advance(advance({ ...b, moves: b.moves.slice(0, -2) }, pool, { map: "split" }), pool, { side: "Defense" });
  assert.equal(changed.notes["2:pearl"], undefined);
  assert.equal(editNotes(changed, pool, "split", { attack: "stale" }), changed);
});

test("a single most-used five ignores ordering, rejects ties, gaps and duplicates", () => {
  const game = (items: readonly string[]) => canonical(items);
  assert.equal(frequentFive([game(start), game(alt)]), "tie");
  assert.equal(frequentFive([game(start), game(["ghost"])]), null);
  assert.equal(frequentFive([game([...start.slice(1), "jett"])]), null);
  assert.equal(frequentFive([]), null);
  assert.deepEqual(frequentFive([game(start), game(start.slice().reverse()), game(alt)]), [...start].sort());
});

test("exact five, same map, includes draws in denominator, zero, missing and exclusions", () => {
  const row = (ours: number, five: Five, map: Scrim["map"] = "haven"): Scrim =>
    ({ map, five, ours, theirs: 12, opponent: "Synthetic", id: String(ours), date: "2030-01-01", changedAt: "" });
  const book = { scrims: [row(14, start), row(12, start), row(8, alt), row(9, start, "bind")], wanted: {} };
  assert.deepEqual(practiceOn(book, "haven", start.slice().reverse()), { games: 2, won: 1, lost: 0, drawn: 1, otherMap: 1, otherFive: 1, winRate: 50 });
  assert.equal(practiceOn(book, "haven", alt)?.winRate, 0);
  assert.equal(practiceOn(book, "lotus", alt)?.winRate, null);
  assert.equal(practiceOn(book, "unknown", start), null);
  assert.equal(practiceOn(book, "haven", start.slice(1)), null);
});

test("coach navigation remains scoped to match views, preserving only valid inspection targets", () => {
  const facts = { maps: pool, games: () => 0, habits: () => [], clips: () => [], sheet: false, players: [], after: [] };
  for (const coach of ["veto", "prep", "brief"] as const) {
    const href = hrefOf({ match: "81", coach });
    assert.equal(hrefOf(settle(readPlace(href), facts)), href);
  }
  const inspect = "?match=81&coach=veto&open=haven";
  assert.equal(hrefOf(settle(readPlace(inspect), facts)), inspect);
  assert.equal(hrefOf(settle(readPlace("?match=81&coach=veto&open=ghost"), facts)), "?match=81&coach=veto");
  for (const page of ["?team=81", "?scrims=maps", "?match=81&map=haven", "?match=81&view=sheet"]) {
    assert.equal(readPlace(page + "&coach=prep").coach, undefined);
  }
});
