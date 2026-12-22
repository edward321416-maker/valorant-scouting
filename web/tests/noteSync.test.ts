import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, edit, isLive, playerView, type CoachNote } from "../src/reminders/approval.ts";
import { EXAMPLE_MARK, approveHabit, draftFor, habitId, reconcile, type HabitLike } from "../src/prep/noteSync.ts";

const NOW = "2026-01-01T00:00:00Z";
const LATER = "2026-01-02T00:00:00Z";
const habit = (over: Partial<HabitLike> = {}): HabitLike => ({
  player: { id: "p-9", name: "mada" }, agent: "raze", map: "lotus", side: "attack",
  ability: { key: "paint-shells", slot: "GRENADE", name: "Paint Shells" }, area: "A Main", window: { index: 4 },
  rounds_seen: 9, eligible_rounds: 20, games: 4, spot: { u: 0.25, v: 0.75 }, ...over,
});
const approved = (h: HabitLike, forPlayer = "OXY", text = "Watch A Main") =>
  approve(draftFor(h, "T1", { text, forPlayer, drill: "Run A Main five times" }), "Coach", NOW);

test("habitId names player, map, side, ability, area and window", () => {
  assert.equal(habitId(habit()), "p-9|lotus|attack|paint-shells|A Main|4");
});

test("a saved approval for the same habit with the same numbers is kept", () => {
  const h = habit();
  const n = approved(h);
  const r = reconcile({ [n.id]: n }, [h], "T1");
  assert.deepEqual(r.changed, []);
  assert.deepEqual(Object.keys(r.gone), []);
  assert.equal(r.book[n.id], n);
  assert.ok(isLive(r.book[n.id]));
});

for (const [what, over] of [
  ["rounds", { rounds_seen: 10 }],
  ["eligible rounds", { eligible_rounds: 21 }],
  ["spot", { spot: { u: 0.3, v: 0.75 } }],
  ["no spot any more", { spot: null }],
  ["the opponent player's name", { player: { id: "p-9", name: "mada2" } }],
] as [string, Partial<HabitLike>][]) {
  test(`changed ${what}: the coach's words stay, the approval goes`, () => {
    const n = approved(habit());
    const now = habit(over);
    assert.equal(habitId(now), n.id);
    const r = reconcile({ [n.id]: { ...n, coachText: "private" } }, [now], "T1");
    assert.deepEqual(r.changed, [n.id]);
    const k = r.book[n.id];
    assert.equal(k.status, "draft");
    assert.ok(!isLive(k));
    assert.equal(k.reminderText, "Watch A Main");
    assert.equal(k.scrimDrill, "Run A Main five times");
    assert.equal(k.forPlayer, "OXY");
    assert.equal(k.coachText, "private");
    // The draft now carries the current numbers, so approving it again approves what the coach sees.
    assert.equal(k.evidence!.setupRoundsMatching, now.rounds_seen);
    assert.equal(k.evidence!.eligibleRounds, now.eligible_rounds);
    assert.deepEqual(k.evidence!.spot, now.spot);
    assert.deepEqual(playerView(Object.values(r.book), { opponentTeamId: "T1", forPlayer: "OXY" }), []);
  });
}

test("a draft whose numbers changed is refreshed quietly: nothing was approved", () => {
  const d = draftFor(habit(), "T1", { text: "Watch", forPlayer: "OXY", drill: null });
  const r = reconcile({ [d.id]: d }, [habit({ rounds_seen: 11 })], "T1");
  assert.deepEqual(r.changed, []);
  assert.equal(r.book[d.id].evidence!.setupRoundsMatching, 11);
  assert.equal(r.book[d.id].reminderText, "Watch");
});

test("a saved note about a habit that is gone is never sent, but kept apart so it can be removed", () => {
  const n = approved(habit());
  const other = habit({ area: "B Main" });
  const r = reconcile({ [n.id]: n }, [other], "T1");
  assert.deepEqual(Object.keys(r.book), []);
  assert.deepEqual(Object.keys(r.gone), [n.id]);
  assert.equal(r.gone[n.id], n);
  assert.deepEqual(playerView(Object.values(r.book), { opponentTeamId: "T1", forPlayer: "OXY" }), []);
});

test("approving starts from the current habit, not from the saved evidence", () => {
  const old = approved(habit());
  // A saved draft with old numbers and a spot that is no longer right.
  const book = { [old.id]: edit(old, { coachText: "private" }) };
  const h = habit({ rounds_seen: 12, eligible_rounds: 24, spot: { u: 0.5, v: 0.5 } });
  const n = approveHabit(book, h, "T1", { text: "New line", player: "OXY", drill: null }, "Coach", LATER);
  assert.ok(isLive(n));
  assert.equal(n.evidence!.setupRoundsMatching, 12);
  assert.equal(n.evidence!.eligibleRounds, 24);
  assert.deepEqual(n.evidence!.spot, { u: 0.5, v: 0.5 });
  assert.equal(n.evidenceSummary, "12 of 24 rounds, 4 games · A Main");
  assert.equal(n.coachText, "private"); // the coach's own private words are carried over
  assert.equal(n.reminderText, "New line");
  assert.equal(n.scrimDrill, null);
  const [r] = playerView([n], { opponentTeamId: "T1", forPlayer: "OXY" });
  assert.deepEqual(r.spot, { u: 0.5, v: 0.5 });
});

test("approving a tampered note with another map or ability under this id uses the habit's own", () => {
  const h = habit();
  const forged: CoachNote = { ...approved(h), map: "haven", evidence: { ...approved(h).evidence!, map: "haven" } };
  const n = approveHabit({ [h.player.id]: forged, [habitId(h)]: forged }, h, "T1", { text: "Line", player: "OXY", drill: null }, "Coach", LATER);
  assert.equal(n.map, "lotus");
  assert.equal(n.evidence!.map, "lotus");
});

test("example text stays marked only while the words are the example's", () => {
  const h = habit();
  const ex = approve(draftFor(h, "T1", { text: "Ex line", forPlayer: "OXY", drill: null, coachText: EXAMPLE_MARK }), "Coach", NOW);
  const same = approveHabit({ [ex.id]: ex }, h, "T1", { text: "Ex line", player: "Xeppaa", drill: null }, "Coach", LATER);
  assert.equal(same.coachText, EXAMPLE_MARK);
  const reworded = approveHabit({ [ex.id]: ex }, h, "T1", { text: "My own line", player: "OXY", drill: null }, "Coach", LATER);
  assert.equal(reworded.coachText, "");
});

test("approving still honours the limit of three per player and map", () => {
  const book: Record<string, CoachNote> = {};
  for (const area of ["A", "B", "C"]) {
    const n = approved(habit({ area }));
    book[n.id] = n;
  }
  assert.throws(() => approveHabit(book, habit({ area: "D" }), "T1", { text: "x", player: "OXY", drill: null }, "Coach", LATER), /already has 3/);
});
