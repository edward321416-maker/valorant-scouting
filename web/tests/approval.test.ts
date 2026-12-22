import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, drillOrNull, edit, isIsoUtc, isLive, newDraft, playerView, reject, reopen } from "../src/reminders/approval.ts";
import type { CoachNote, NoteEvidence } from "../src/reminders/approval.ts";

const NOW = "2026-01-01T00:00:00Z";
const evidence: NoteEvidence = {
  teamId: "T1", map: "lotus", playerName: "Fix", ability: "Guided Salvo", playerId: "p1", agent: "tejo", slot: "ABILITY_2", side: "defense", totalCasts: 40, roundsWithCast: 10,
  eligibleRounds: 12, setupRoundsMatching: 6, setupArea: "A Link", setupWindowIndex: 0, spot: { u: 0.4, v: 0.6 },
};
const draft = (o: Partial<CoachNote> = {}): CoachNote => ({
  ...newDraft({
    id: "n1", opponentTeamId: "T1", map: "lotus", side: "defense", playerName: "Fix", ability: "Guided Salvo", evidence,
    evidenceSummary: "6 of 12 eligible rounds", coachText: "COACH ONLY secret", scrimDrill: "drill", reminderText: "Expect Salvo early",
    forPlayer: "OXY",
  }),
  ...o,
});
const ctx = { opponentTeamId: "T1", forPlayer: "OXY" };
const approved = () => approve(draft(), "Coach Kim", NOW);

test("drafts and rejected notes never reach players", () => {
  assert.deepEqual(playerView([draft(), reject(draft())], ctx), []);
});

test("approved notes reach players through a strict allowlist", () => {
  const [r] = playerView([approved()], ctx);
  assert.deepEqual(Object.keys(r).sort(), [
    "ability", "agent", "area", "drill", "forPlayer", "id", "map", "opponentPlayer", "opponentTeamId", "side", "spot", "text", "windowIndex",
  ]);
  assert.ok(!JSON.stringify(r).includes("COACH ONLY"));
  assert.ok(!JSON.stringify(r).includes("eligible"));
  assert.ok(!JSON.stringify(r).includes("p1")); // no player id, slot or counts
  assert.deepEqual(
    { who: r.opponentPlayer, agent: r.agent, ability: r.ability, area: r.area, w: r.windowIndex, spot: r.spot, to: r.forPlayer },
    { who: "Fix", agent: "tejo", ability: "Guided Salvo", area: "A Link", w: 0, spot: { u: 0.4, v: 0.6 }, to: "OXY" },
  );
});

test("player view needs an explicit opponent and never mixes teams", () => {
  assert.throws(() => playerView([approved()], { opponentTeamId: " ", forPlayer: "OXY" }));
  assert.throws(() => playerView([approved()], { opponentTeamId: "T1", forPlayer: " " }));
  assert.throws(() => playerView([approved()], undefined as unknown as { opponentTeamId: string; forPlayer: string }));
  const other = approve(draft({ id: "n2", opponentTeamId: "T2", evidence: { ...evidence, teamId: "T2" } }), "Coach Kim", NOW);
  assert.deepEqual(playerView([approved(), other], ctx).map((r) => r.id), ["n1"]);
  assert.deepEqual(playerView([approved(), other], { opponentTeamId: "T3", forPlayer: "OXY" }), []);
});

test("approval needs a reviewer, text and a real UTC timestamp", () => {
  assert.throws(() => approve(draft(), "", NOW));
  assert.throws(() => approve(draft(), "   ", NOW));
  assert.throws(() => approve(draft({ reminderText: "  " }), "Coach", NOW));
  assert.throws(() => approve(draft({ opponentTeamId: "" }), "Coach", NOW));
  for (const bad of ["", "yesterday", "2026-02-30T00:00:00Z", "2026-01-01T25:00:00Z", "2026-01-01", "2026-01-01T00:00:00+09:00", "2026-01-01 00:00:00Z"]) {
    assert.throws(() => approve(draft(), "Coach", bad));
  }
  assert.ok(isIsoUtc("2026-12-22T09:40:15.123Z"));
});

test("player projection re-checks approval fields on notes that were built or altered by hand", () => {
  const a = approved();
  assert.deepEqual(playerView([{ ...a, approvedBy: " " }], ctx), []);
  assert.deepEqual(playerView([{ ...a, approvedBy: null }], ctx), []);
  assert.deepEqual(playerView([{ ...a, approvedAt: "not a date" }], ctx), []);
  assert.deepEqual(playerView([{ ...a, approvedAt: null }], ctx), []);
  assert.deepEqual(playerView([{ ...a, reminderText: "  " }], ctx), []);
  assert.deepEqual(playerView([{ ...a, approvedFingerprint: null }], ctx), []);
});

test("content changed without edit() makes the approval stale", () => {
  const a = approved();
  for (const tampered of [
    { ...a, reminderText: "Different words" },
    { ...a, scrimDrill: "other drill" },
    { ...a, coachText: "changed private note" },
    { ...a, evidenceSummary: "9 of 9" },
    { ...a, evidence: { ...evidence, eligibleRounds: 99 } },
    { ...a, map: "bind" },
  ]) {
    assert.deepEqual(playerView([tampered], ctx), []);
  }
});

test("edit() revokes approval for every field the coach approved", () => {
  const a = approved();
  const changes: Parameters<typeof edit>[1][] = [
    { reminderText: "Different words" },
    { scrimDrill: "new drill" },
    { scrimDrill: null },
    { coachText: "new private note" },
    { evidenceSummary: "7 of 12" },
    { evidence: { ...evidence, roundsWithCast: 11 } },
    { evidence: null },
  ];
  for (const c of changes) {
    const e = edit(a, c);
    assert.equal(e.status, "draft");
    assert.equal(e.approvedBy, null);
    assert.equal(e.approvedAt, null);
    assert.equal(e.approvedFingerprint, null);
    assert.deepEqual(playerView([e], ctx), []);
  }
});

test("edit() with no patch, an undefined patch or undefined values changes nothing and does not crash", () => {
  const a = approved();
  assert.equal(edit(a), a);
  assert.equal(edit(a, undefined), a);
  assert.equal(edit(a, null), a);
  assert.equal(edit(a, {}), a);
  assert.equal(edit(a, { reminderText: undefined, scrimDrill: undefined }), a);
  assert.equal(edit(a, { reminderText: a.reminderText }), a);
  assert.equal(playerView([edit(a, { scrimDrill: undefined })], ctx).length, 1);
});

test("edit() refuses fields that are not editable and values of the wrong type", () => {
  const a = approved();
  assert.throws(() => edit(a, { status: "approved" } as unknown as Parameters<typeof edit>[1]));
  assert.throws(() => edit(a, { approvedBy: "me" } as unknown as Parameters<typeof edit>[1]));
  assert.throws(() => edit(a, { reminderText: 5 } as unknown as Parameters<typeof edit>[1]));
  assert.throws(() => edit(a, "text" as unknown as Parameters<typeof edit>[1]));
});

test("a re-approval after edit binds to the new content", () => {
  const e = edit(approved(), { reminderText: "New wording" });
  const again = approve(e, "Coach Kim", "2026-01-02T00:00:00Z");
  assert.equal(playerView([again], ctx)[0].text, "New wording");
});

type Input = Parameters<typeof newDraft>[0];
const input = (o: Partial<Input> = {}): Input => ({
  id: "n1", opponentTeamId: "T1", map: "lotus", side: "defense", playerName: "Fix", ability: "Guided Salvo", evidence,
  evidenceSummary: "s", coachText: "c", scrimDrill: null, reminderText: "r", forPlayer: "OXY", ...o,
});
type Patch = NonNullable<Parameters<typeof edit>[1]>;
const bad = <T,>(v: unknown) => v as T; // deliberately wrong shapes, to prove they are rejected at run time

test("newDraft rejects empty IDs, map, player and unknown sides", () => {
  for (const o of [{ id: "" }, { id: "  " }, { opponentTeamId: "" }, { map: " " }, { playerName: "" }, { side: bad<Input["side"]>("both") }, { side: bad<Input["side"]>("") }]) {
    assert.throws(() => newDraft(input(o)));
  }
});

const BAD_EVIDENCE: [string, Partial<NoteEvidence>][] = [
  ["NaN count", { totalCasts: NaN }],
  ["Infinity count", { eligibleRounds: Infinity }],
  ["negative count", { roundsWithCast: -1 }],
  ["fractional count", { totalCasts: 1.5 }],
  ["unsafe integer", { totalCasts: Number.MAX_SAFE_INTEGER + 2 }],
  ["blank player", { playerId: " " }],
  ["unknown side", { side: bad<NoteEvidence["side"]>("both") }],
  ["window out of range", { setupWindowIndex: 5 }],
  ["negative window", { setupWindowIndex: -1 }],
  ["spot outside the minimap", { spot: { u: 1.2, v: 0.5 } }],
  ["spot with NaN", { spot: { u: NaN, v: 0.5 } }],
  ["spot that is not an object", { spot: bad<NoteEvidence["spot"]>([0.1, 0.2]) }],
  ["fractional window", { setupWindowIndex: 1.5 }],
  ["blank area", { setupArea: " " }],
  ["setup above cast rounds", { setupRoundsMatching: 11 }],
  ["cast rounds above eligible", { roundsWithCast: 13 }],
  ["cast rounds above casts", { totalCasts: 5 }],
  ["setup with zero eligible rounds", { eligibleRounds: 0, roundsWithCast: 0, setupRoundsMatching: 0 }],
];
for (const [label, over] of BAD_EVIDENCE) {
  test(`malformed evidence is rejected everywhere: ${label}`, () => {
    const e = { ...evidence, ...over };
    assert.throws(() => newDraft(input({ evidence: e })));
    assert.throws(() => edit(approved(), { evidence: e }));
    assert.deepEqual(playerView([{ ...approved(), evidence: e }], ctx), []);
  });
}

test("evidence that is not an object (array, string, number) is rejected", () => {
  for (const v of [[], [1], "x", 5, true]) assert.throws(() => edit(approved(), { evidence: bad<Patch["evidence"]>(v) }));
});

test("patches and text fields reject arrays and non-text values", () => {
  assert.throws(() => edit(approved(), bad<Patch>([])));
  assert.throws(() => edit(approved(), bad<Patch>([1, 2])));
  for (const k of ["coachText", "reminderText", "evidenceSummary", "scrimDrill"]) {
    assert.throws(() => edit(approved(), bad<Patch>({ [k]: ["x"] })));
    assert.throws(() => edit(approved(), bad<Patch>({ [k]: { a: 1 } })));
    assert.throws(() => edit(approved(), bad<Patch>({ [k]: NaN })));
  }
});

test("NaN or Infinity evidence is not 'equal' to null: it is an error, not a silent no-op", () => {
  assert.throws(() => edit(approved(), { evidence: { ...evidence, totalCasts: NaN } }));
  assert.equal(edit(approved(), { evidence: null }).status, "draft");
});

test("a rejected note cannot be silently approved; reopening is explicit", () => {
  const r = reject(draft());
  assert.throws(() => approve(r, "Coach", NOW));
  const d = reopen(r);
  assert.equal(d.status, "draft");
  assert.equal(approve(d, "Coach", NOW).status, "approved");
});

test("an approved note cannot be re-approved or have its approval reused after metadata changes", () => {
  const a = approved();
  assert.throws(() => approve(a, "Other coach", "2026-02-01T00:00:00Z"));
  const retargeted = { ...a, opponentTeamId: "T2", map: "bind", side: "attack" as const }; // metadata edited by spread
  assert.throws(() => approve(retargeted, "Other coach", NOW));
  assert.deepEqual(playerView([retargeted], { opponentTeamId: "T2", forPlayer: "OXY" }), []);
  assert.deepEqual(playerView([retargeted], ctx), []);
  const reopened = reopen(retargeted);
  assert.equal(reopened.approvedBy, null);
  assert.throws(() => approve(reopened, "Coach", NOW)); // its evidence still describes T1, lotus, defense
  assert.equal(approve({ ...reopened, evidence: null }, "Coach", NOW).opponentTeamId, "T2");
});

test("a draft carrying leftover approval fields cannot be approved by accident", () => {
  assert.throws(() => approve({ ...approved(), status: "draft" }, "Coach", NOW));
});

test("non-text fields on a hand-built note never pass the fingerprint check (NaN would stringify like null)", () => {
  const a = approved();
  for (const t of [{ ...a, scrimDrill: bad<string | null>(NaN) }, { ...a, scrimDrill: bad<string | null>(undefined) }, { ...a, coachText: bad<string>(["x"]) }, { ...a, reminderText: bad<string>(5) }]) {
    assert.deepEqual(playerView([t], ctx), []);
  }
  const noDrill = approve(draft({ scrimDrill: null }), "Coach", NOW);
  assert.equal(playerView([noDrill], ctx).length, 1);
  assert.deepEqual(playerView([{ ...noDrill, scrimDrill: bad<string | null>(NaN) }], ctx), []);
});

test("edit() on a rejected note never reopens it; only reopen() does", () => {
  const r = reject(draft());
  assert.throws(() => edit(r, { reminderText: "new words" }));
  assert.equal(edit(r, { reminderText: r.reminderText }), r); // no-op stays a no-op
  assert.equal(edit(r), r);
  assert.equal(r.status, "rejected");
  assert.equal(edit(reopen(r), { reminderText: "new words" }).status, "draft");
});

test("the reviewer and the approval time are part of the fingerprint", () => {
  const a = approved();
  assert.deepEqual(playerView([{ ...a, approvedBy: "Someone else" }], ctx), []);
  assert.deepEqual(playerView([{ ...a, approvedAt: "2026-02-02T00:00:00Z" }], ctx), []);
  assert.equal(playerView([a], ctx).length, 1);
});

test("a note's team, map, player, side and ability must equal those of its evidence", () => {
  const mismatches: Partial<NoteEvidence>[] = [{ teamId: "T2" }, { map: "bind" }, { playerName: "Other" }, { side: "attack" }, { ability: "Other Ability" }];
  for (const m of mismatches) {
    const e = { ...evidence, ...m };
    assert.throws(() => newDraft(input({ evidence: e })));
    assert.throws(() => edit(draft(), { evidence: e }));
    assert.throws(() => approve({ ...draft(), evidence: e }, "Coach", NOW));
    assert.deepEqual(playerView([{ ...approved(), evidence: e }], ctx), []);
  }
  assert.equal(approve(newDraft(input({ evidence: null })), "Coach", NOW).status, "approved"); // no evidence, nothing to compare
});

test("an empty ability is rejected", () => {
  assert.throws(() => newDraft(input({ ability: " " })));
});

test("edit() of a rejected note refuses a status key even when its value is undefined", () => {
  const r = reject(draft());
  assert.throws(() => edit(r, bad<Patch>({ status: undefined })));
  assert.throws(() => edit(approved(), bad<Patch>({ status: undefined })));
});

// ---------------------------------------------------------------- the Cloud9 player a note is for

const forOxy = (o: Partial<Input> = {}) => newDraft(input({ reminderText: "Expect Salvo", ...o }));

test("approval needs the Cloud9 player the note is for", () => {
  assert.throws(() => approve(forOxy({ forPlayer: "" }), "Coach", NOW), /Cloud9 player/);
  assert.throws(() => approve(forOxy({ forPlayer: "  " }), "Coach", NOW), /Cloud9 player/);
  assert.equal(newDraft(input({ forPlayer: "" })).forPlayer, ""); // a draft may not have one yet
  assert.equal(approve(forOxy(), "Coach", NOW).forPlayer, "OXY");
});

test("the Cloud9 player is part of the fingerprint: changing it by spread makes the approval stale", () => {
  const a = approved();
  assert.deepEqual(playerView([{ ...a, forPlayer: "mitch" }], { opponentTeamId: "T1", forPlayer: "mitch" }), []);
  assert.deepEqual(playerView([{ ...a, forPlayer: "mitch" }], ctx), []);
});

test("edit() of the Cloud9 player takes the approval back", () => {
  const e = edit(approved(), { forPlayer: "mitch" });
  assert.equal(e.status, "draft");
  assert.equal(e.forPlayer, "mitch");
  assert.deepEqual(playerView([e], { opponentTeamId: "T1", forPlayer: "mitch" }), []);
  assert.throws(() => edit(approved(), bad<Patch>({ forPlayer: 5 })));
});

test("playerView returns only the notes for that Cloud9 player", () => {
  const a = approved();
  const b = approve(newDraft(input({ id: "n2", forPlayer: "mitch" })), "Coach", NOW);
  assert.deepEqual(playerView([a, b], ctx).map((r) => r.id), ["n1"]);
  assert.deepEqual(playerView([a, b], { opponentTeamId: "T1", forPlayer: "mitch" }).map((r) => r.id), ["n2"]);
  assert.deepEqual(playerView([a, b], { opponentTeamId: "T1", forPlayer: "neT" }), []);
});

test("the window before the round (index 4) is a valid window and reaches the player", () => {
  const ev = { ...evidence, setupWindowIndex: 4 };
  const a = approve(newDraft(input({ evidence: ev })), "Coach", NOW);
  assert.equal(playerView([a], ctx)[0].windowIndex, 4);
});

test("a note without evidence reaches the player with unknown details, never invented ones", () => {
  const a = approve(newDraft(input({ evidence: null })), "Coach", NOW);
  const [r] = playerView([a], ctx);
  assert.deepEqual([r.agent, r.area, r.windowIndex, r.spot], [null, null, null, null]);
  assert.equal(r.opponentPlayer, "Fix");
});

test("at most three approved reminders per Cloud9 player and map: a fourth is refused with a plain message", () => {
  const notes: CoachNote[] = [];
  for (const id of ["a", "b", "c"]) notes.push(approve(newDraft(input({ id })), "Coach", NOW, notes));
  assert.throws(() => approve(newDraft(input({ id: "d" })), "Coach", NOW, notes), /OXY already has 3 approved reminders on Lotus/);
  // another map, another player, or another opponent team is a different list
  assert.equal(approve(newDraft(input({ id: "e", map: "bind", evidence: { ...evidence, map: "bind" } })), "Coach", NOW, notes).status, "approved");
  assert.equal(approve(newDraft(input({ id: "f", forPlayer: "mitch" })), "Coach", NOW, notes).status, "approved");
  // withdrawing one frees a place; drafts and stale approvals do not count
  const freed = [reopen(notes[0]), notes[1], { ...notes[2], reminderText: "changed by hand" }];
  assert.equal(approve(newDraft(input({ id: "d" })), "Coach", NOW, freed).status, "approved");
  // re-approving the same note never counts itself
  assert.equal(approve(reopen(notes[0]), "Coach", NOW, notes).status, "approved");
});

test("an edited or removed drill takes the approval back", () => {
  const a = approved();
  assert.equal(playerView([a], ctx)[0].drill, "drill");
  for (const patch of [{ scrimDrill: "Run B five times" }, { scrimDrill: null }, { scrimDrill: "   " }]) {
    const e = edit(a, patch);
    assert.equal(e.status, "draft", JSON.stringify(patch));
    assert.equal(isLive(e), false);
    assert.deepEqual(playerView([e], ctx), []);
  }
  assert.equal(edit(a, { scrimDrill: "drill" }), a); // the same drill changes nothing
});

test("an empty drill becomes null, never empty text", () => {
  for (const blank of ["", "  ", "\n"]) {
    assert.equal(drillOrNull(blank), null);
    assert.equal(draft({}).scrimDrill, "drill");
    assert.equal(newDraft({ ...draft(), scrimDrill: blank } as Parameters<typeof newDraft>[0]).scrimDrill, null);
    assert.equal(edit(draft(), { scrimDrill: blank }).scrimDrill, null);
  }
  const noDrill = approve(newDraft({ ...draft(), scrimDrill: "" } as Parameters<typeof newDraft>[0]), "Coach", NOW);
  assert.equal(playerView([noDrill], ctx)[0].drill, null);
});
