import { test } from "node:test";
import assert from "node:assert/strict";
import { createDraft, readDraft, fixtureKey } from "../src/path/coachDraft.ts";
import { blankNotes, fresh, startBook, copyToOther, type Book } from "../src/path/coachPlan.ts";

const f = { series: "42", us: "10", them: "11", cutoff: 100, pool: ["ascent", "bind", "haven", "lotus", "pearl", "icebox", "split"] };
function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { values.set(key, raw); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
const draft: Book = { ...startBook(), A: {
  ...fresh(), first: "them", moves: [{ map: "bind" }, { map: "pearl" }, { map: "haven" }, { side: "Defense" }],
  notes: { "0:haven": { ...blankNotes(), attack: "Test", Sub: ["omen", null, "raze", null, null] } },
} };
test("draft restore binds every fixture field, preserves side and partial swaps, no unknown keys", () => {
  const store = memory();
  const a = createDraft(f, store);
  a.save(draft);
  const raw = store.getItem(a.key)!;
  assert.deepEqual(createDraft({ ...f, pool: [...f.pool].reverse() }, store).snapshot().book, draft);
  for (const delta of [{ us: "12" }, { them: "12" }, { cutoff: 99 }, { cutoff: null }, { series: "43" },
    { pool: [] }, { pool: ["breeze", ...f.pool.slice(1)] }]) {
    assert.equal(readDraft(raw, { ...f, ...delta }), null);
  }
  const { book, ...meta } = JSON.parse(raw);
  for (const bad of [{ version: 2 }, { summary: {} }, { book: { ...book, active: "C" } },
    { book: { ...book, A: { ...book.A, practice: [] } } }]) {
    assert.equal(readDraft(JSON.stringify({ ...meta, book, ...bad }), f), null);
  }
  for (const patch of [{ first: "bad" }, { moves: [{ map: "bind" }, { map: "bind" }] },
    { moves: [{ map: "breeze" }] }, { moves: [{ side: "Attack" }] }, { moves: [{ map: "bind", side: "Attack" }] },
    { moves: [...book.A.moves, { side: "Attack" }] }, { set: 1 }, { notes: { "0:unknown": blankNotes() } },
    ...[{ attack: "a".repeat(43) }, { opponent: ["omen", "omen", null, null, null] }, { Sub: [] },
      { Main: ["fake", null, null, null, null] }, { count: 5 }].map((x) => ({ notes: { "0:bind": { ...blankNotes(), ...x } } }))]) {
    const broken = { ...book, A: { ...book.A, ...patch } };
    assert.equal(readDraft(JSON.stringify({ ...meta, book: broken }), f), null);
    a.save(broken);
    assert.equal(store.getItem(a.key), raw);
  }
  store.setItem(a.key, "{");
  const invalid = createDraft(f, store);
  invalid.save(draft);
  assert.equal(store.getItem(a.key), "{");
  assert.ok(invalid.snapshot().status.includes("Not saved"));
});
test("copy, scoped reset, stale tab edits cannot undo deletion", () => {
  const store = memory();
  const a = createDraft(f, store);
  a.save(copyToOther(draft));
  const stale = createDraft(f, store);
  a.save({ ...draft, active: "B" });
  stale.save(copyToOther(draft));
  assert.equal(stale.snapshot().status, "Another tab changed the draft · Edit not saved");
  assert.deepEqual(stale.snapshot().book.B, fresh());
  assert.deepEqual(stale.snapshot().book.A, draft.A);
  a.save(startBook());
  stale.save(copyToOther(draft));
  assert.equal(stale.snapshot().status, "Another tab cleared the draft · Edit not saved");
  assert.equal(store.getItem(fixtureKey(f)), null);
  assert.deepEqual(stale.snapshot().book, startBook());
});
test("storage event before lock reports the lost edit, passive clear differs from own reset", () => {
  const store = memory();
  const owner = createDraft(f, store);
  owner.save(draft);
  let release = () => {};
  const locks = { request: async (_: string, write: () => void) => { release = write; } } as unknown as LockManager;
  const tab = createDraft(f, store, locks);
  const observer = createDraft(f, store);
  tab.save(copyToOther(draft));
  owner.save(startBook());
  tab.refresh();
  release();
  observer.refresh();
  assert.equal(tab.snapshot().status, "Another tab cleared the draft · Edit not saved");
  assert.equal(observer.snapshot().status, "Another tab cleared the draft");
  assert.equal(owner.snapshot().status, "Autosave · This browser");
  assert.equal(store.getItem(owner.key), null);
  tab.save(draft);
  release();
  assert.equal(tab.snapshot().status, "Saved · This browser");
  store.setItem(owner.key, "invalid");
  tab.refresh();
  assert.equal(tab.snapshot().status, "Invalid draft · Not saved");
});
test("quota and blocked storage keep the edit in memory only", () => {
  const fail = () => { throw new Error(); };
  for (const s of [null, { ...memory(), getItem: fail }, { ...memory(), setItem: fail }]) {
    const tab = createDraft(f, s);
    tab.save(draft);
    tab.refresh();
    assert.deepEqual(tab.snapshot().book, draft);
    assert.ok(tab.snapshot().status.includes("Not saved"));
  }
});
