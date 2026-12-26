import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, edit, isLive, newDraft } from "../src/reminders/approval.ts";
import type { CoachNote } from "../src/reminders/approval.ts";
import { MAX_SIG_CHARS, STORE_VERSION, browserStorage, canWrite, clearSaved, loadSaved, readNote, saveSaved, storeKey, watchSaved, type StorageLike } from "../src/prep/store.ts";

const NOW = "2026-01-01T00:00:00Z";
const KEY = storeKey("2843069", "T1");
const note = (id: string, forPlayer = "OXY", map = "lotus"): CoachNote =>
  newDraft({
    id, opponentTeamId: "T1", map, side: "attack", playerName: "mada", ability: "Paint Shells",
    evidence: {
      teamId: "T1", map, playerName: "mada", ability: "Paint Shells", playerId: "p-9", agent: "raze", slot: "GRENADE", side: "attack",
      totalCasts: null, roundsWithCast: null, eligibleRounds: 20, setupRoundsMatching: 9, setupArea: "A Main", setupWindowIndex: 4,
      spot: { u: 0.25, v: 0.75 },
    },
    evidenceSummary: "9 of 20", coachText: "", scrimDrill: null, reminderText: "Watch A Main", forPlayer,
  });
const ok = (id: string, p = "OXY", m = "lotus") => approve(note(id, p, m), "Coach", NOW);

class Mem implements StorageLike {
  m = new Map<string, string>();
  full = false;
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.full) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

test("the key names the version, the match and the opponent", () => {
  assert.equal(KEY, `c9prep.notes.v${STORE_VERSION}:2843069:T1`);
});

test("saved notes come back, approvals still live", () => {
  const s = new Mem();
  const notes = { a: ok("a"), b: note("b") };
  assert.ok(saveSaved(s, KEY, { notes, copied: { OXY: "sig" } }));
  const l = loadSaved(s, KEY, "T1");
  assert.deepEqual(l.notes, notes);
  assert.deepEqual(l.copied, { OXY: "sig" });
  assert.equal(l.unreadable, 0);
  assert.equal(l.broken, false);
  assert.ok(isLive(l.notes.a));
});

test("an approval whose fingerprint does not match comes back as not approved", () => {
  const s = new Mem();
  const a = { ...ok("a"), reminderText: "changed by hand" };
  saveSaved(s, KEY, { notes: { a }, copied: {} });
  const l = loadSaved(s, KEY, "T1");
  assert.equal(l.notes.a.status, "draft");
  assert.equal(l.notes.a.approvedFingerprint, null);
  assert.equal(l.unreadable, 0);
});

test("broken notes are left out and counted", () => {
  const s = new Mem();
  const good = ok("a");
  const bad: unknown[] = [
    null, 5, "x", [], { ...good, id: "" }, { ...good, extra: 1 }, { ...good, status: "published" }, { ...good, side: "both" },
    { ...good, opponentTeamId: "T2", evidence: { ...good.evidence!, teamId: "T2" } }, { ...good, evidence: { ...good.evidence!, spot: { u: 3, v: 0 } } },
    { ...good, approvedAt: "yesterday" }, good, // a second note with the same id
  ];
  s.setItem(KEY, JSON.stringify({ version: STORE_VERSION, notes: [good, ...bad], copied: { OXY: 7, Xeppaa: "ok" } }));
  const l = loadSaved(s, KEY, "T1");
  assert.deepEqual(Object.keys(l.notes), ["a"]);
  assert.equal(l.unreadable, bad.length);
  assert.deepEqual(l.copied, { Xeppaa: "ok" });
});

test("broken saved data as a whole is reported, not thrown", () => {
  for (const raw of ["{not json", "null", "[]", JSON.stringify({ version: 99, notes: [] }), JSON.stringify({ version: STORE_VERSION })]) {
    const s = new Mem();
    s.setItem(KEY, raw);
    const l = loadSaved(s, KEY, "T1");
    assert.deepEqual(l.notes, {});
    assert.equal(l.broken, true, raw);
  }
});

test("more than three approvals for one player and map keep only three", () => {
  const s = new Mem();
  s.setItem(KEY, JSON.stringify({ version: STORE_VERSION, notes: ["a", "b", "c", "d"].map((i) => ok(i)), copied: {} }));
  const l = loadSaved(s, KEY, "T1");
  assert.equal(Object.values(l.notes).filter(isLive).length, 3);
  assert.equal(l.notes.d.status, "draft");
});

test("no storage, or storage that refuses, never throws", () => {
  assert.deepEqual(loadSaved(null, KEY, "T1"), { notes: {}, copied: {}, changed: [], moved: [], unreadable: 0, broken: false });
  assert.equal(saveSaved(null, KEY, { notes: {}, copied: {} }), false);
  assert.equal(clearSaved(null, KEY), false);
  const full = new Mem();
  full.full = true;
  assert.equal(saveSaved(full, KEY, { notes: { a: ok("a") }, copied: {} }), false);
  const throwing: StorageLike = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("SecurityError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  assert.equal(loadSaved(throwing, KEY, "T1").broken, false);
  assert.equal(saveSaved(throwing, KEY, { notes: {}, copied: {} }), false);
  assert.equal(clearSaved(throwing, KEY), false);
});

test("clear removes only this match's notes", () => {
  const s = new Mem();
  saveSaved(s, KEY, { notes: { a: ok("a") }, copied: {} });
  s.setItem("other", "keep");
  assert.ok(clearSaved(s, KEY));
  assert.equal(s.getItem(KEY), null);
  assert.equal(s.getItem("other"), "keep");
});

test("readNote copies, so later edits never touch the stored object", () => {
  const a = edit(ok("a"), { coachText: "x" });
  const r = readNote(JSON.parse(JSON.stringify(a)), "T1")!;
  assert.equal(r.status, "draft");
  assert.notEqual(r.evidence, a.evidence);
});

test("full storage still shows the saved notes; only writing is refused", () => {
  const s = new Mem();
  saveSaved(s, KEY, { notes: { a: ok("a") }, copied: { OXY: "sig" } });
  s.full = true;
  const g = globalThis as { localStorage?: StorageLike };
  const before = g.localStorage;
  g.localStorage = s;
  try {
    const found = browserStorage();
    assert.equal(found, s);
    assert.equal(canWrite(found), false);
    const l = loadSaved(found, KEY, "T1");
    assert.ok(isLive(l.notes.a));
    assert.equal(l.copied.OXY, "sig");
    assert.equal(clearSaved(found, KEY), true);
    s.full = false;
    assert.equal(canWrite(found), true);
    assert.equal(s.getItem("c9prep.probe"), null);
  } finally {
    g.localStorage = before;
  }
});

test("saving nothing removes the entry instead of writing an empty one", () => {
  const s = new Mem();
  saveSaved(s, KEY, { notes: { a: ok("a") }, copied: {} });
  assert.equal(saveSaved(s, KEY, { notes: {}, copied: {} }), true);
  assert.equal(s.getItem(KEY), null);
  s.full = true;
  assert.equal(saveSaved(s, KEY, { notes: {}, copied: {} }), true); // removing works even when storage is full
});

test("a copy signature as long as a valid link allows survives a reload", () => {
  const s = new Mem();
  const sig = "x".repeat(MAX_SIG_CHARS);
  saveSaved(s, KEY, { notes: { a: ok("a") }, copied: { OXY: sig } });
  assert.equal(loadSaved(s, KEY, "T1").copied.OXY, sig);
});

test("a page hears when another tab saves, and when the browser brings it back as it was", () => {
  const on = new EventTarget();
  let heard = 0;
  const stop = watchSaved(KEY, () => heard++, on);
  const tell = (type: string, what: object) => on.dispatchEvent(Object.assign(new Event(type), what));
  tell("storage", { key: KEY });
  assert.equal(heard, 1);
  tell("storage", { key: `${KEY}0` }); // another match
  assert.equal(heard, 1);
  tell("storage", { key: null }); // everything cleared
  assert.equal(heard, 2);
  tell("pageshow", { persisted: false }); // just opened
  assert.equal(heard, 2);
  tell("pageshow", { persisted: true });
  assert.equal(heard, 3);
  stop();
  tell("storage", { key: KEY });
  tell("pageshow", { persisted: true });
  assert.equal(heard, 3);
});
