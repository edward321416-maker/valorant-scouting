import { practiceLineup, applyPractice } from "../src/path/coachPractice.ts";
import { advance, fresh } from "../src/path/coachPlan.ts";
import { playersFor, wantedLineup } from "../src/path/scrims/counts.ts";
import { verifiedScrimLink, decodeScrimLink } from "../src/path/scrims/link.ts";
import { buildScrimInput, scrimFormFromScrim } from "../src/path/scrims/form.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLink, encodeLink, makePayload } from "../src/prep/link.ts";
import { storeKey } from "../src/prep/store.ts";
import { EXAMPLE_SCRIMS, scrimsForDisplay } from "../src/path/scrims/example.ts";
import { FILE_FORMAT, FILE_VERSION, MAX_IMPORT_BYTES, makeScrimFile, parseScrimFile, type ReadResult } from "../src/path/scrims/file.ts";
import { browserScrimStore, createScrimStore, SCRIM_STORE_PREFIX, SCRIM_STORE_VERSION, watchScrims, type SaveResult } from "../src/path/scrims/store.ts";
import { validVideo, type Five, type Scrim, type ScrimInput } from "../src/path/scrims/model.ts";

const five: Five = ["omen", "cypher", "sova", "breach", "neon"];
const other: Five = ["omen", "cypher", "sova", "breach", "jett"];
const base: ScrimInput = { date: "2026-12-27", opponent: "Practice Cats", map: "haven", ours: 13, theirs: 11, five };
const time = "2026-12-28T00:00:00.000Z";
const earlier = "2026-12-27T23:59:59.999Z";
const later = "2026-12-29T00:00:00.000Z";

function success<T>(result: SaveResult<T>): T {
  assert.ok(result.saved, JSON.stringify(result));
  return result.value;
}

function readable<T>(result: ReadResult<T, string>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

function setup() {
  const data = new Map<string, string>();
  let blocked = false;
  let attempts = 0;
  let failAt = Infinity;
  let id = 0;
  const storage = {
    get length() { return data.size; },
    key(index: number) { return [...data.keys()][index] ?? null; },
    getItem(key: string) {
      if (blocked) throw new Error("blocked");
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (++attempts === failAt) throw new Error("full");
      data.set(key, value);
    },
    removeItem(key: string) {
      if (++attempts === failAt) throw new Error("blocked");
      data.delete(key);
    },
  };
  const options = { storage, now: () => new Date(time), newId: () => "scrim-" + ++id };
  return {
    data, options, tab: () => createScrimStore(options), attempts: () => attempts,
    fail: (step: number) => { failAt = attempts + step; },
    blocked: (value: boolean) => { blocked = value; },
  };
}

const record = (id: string, changedAt = time, patch: Partial<Scrim> = {}): Scrim => ({ ...base, id, changedAt, ...patch });
const backup = (scrims: unknown = [], wanted: unknown = {}, deleted: unknown = [], version: unknown = FILE_VERSION, format: unknown = FILE_FORMAT) =>
  JSON.stringify({ format, version, scrims, wanted, deleted });
const key = (kind: string, id?: string) => SCRIM_STORE_PREFIX + kind + (id ? ":" + id : "");
const stored = (value: unknown, version = SCRIM_STORE_VERSION) => JSON.stringify({ version, value });

test("first successful scrim, wanted five, import or start empty ends the example", () => {
  for (const operation of [
    (store: ReturnType<typeof browserScrimStore>) => store.addScrim(base),
    (store: ReturnType<typeof browserScrimStore>) => store.setWantedFive("haven", other),
    (store: ReturnType<typeof browserScrimStore>) => store.importFile(backup()),
    (store: ReturnType<typeof browserScrimStore>) => store.startEmpty(),
  ]) {
    const env = setup();
    const store = env.tab();
    assert.equal(scrimsForDisplay(readable(store.load())).example, true);
    assert.deepEqual(readable(parseScrimFile(readable(store.exportFile()).text)), { scrims: [], wanted: {}, deleted: [] });
    assert.equal(env.data.size, 0);
    assert.ok(operation(store).saved);
    const loaded = readable(env.tab().load());
    assert.equal(scrimsForDisplay(loaded).example, false);
    if (loaded.scrims[0]) success(store.deleteScrim(loaded.scrims[0].id));
    assert.equal(scrimsForDisplay(readable(store.load())).example, false);
    assert.ok([...env.data.values()].every((value) => !value.includes("example-")));
  }
  assert.deepEqual(makeScrimFile({ ...EXAMPLE_SCRIMS, wanted: {}, deleted: [] }, new Date(time)), { ok: false, reason: "broken" });
});

test("tabs update distinct keys and a stale form cannot replace a newer edit or deletion", () => {
  const env = setup();
  const first = env.tab();
  const second = env.tab();
  const a = success(first.addScrim({ ...base, opponent: "  Cats  " }));
  const b = success(second.addScrim({ ...base, opponent: "Owls" }));
  assert.equal(a.opponent, "Cats");
  assert.deepEqual([...env.data.keys()], [key("scrim", a.id), key("scrim", b.id)]);
  assert.deepEqual(readable(first.load()).scrims, [a, b]);
  const updated = success(first.updateScrim(a.id, { ...base, opponent: "New Cats" }, a.changedAt));
  assert.ok(updated.changedAt > a.changedAt);
  assert.deepEqual(second.updateScrim(a.id, base, a.changedAt), { saved: false, reason: "changed-elsewhere" });
  assert.equal(readable(second.load()).scrims[0].opponent, "New Cats");
  const undo = success(first.deleteScrim(a.id));
  success(second.addScrim(base));
  assert.deepEqual(second.updateScrim(a.id, base, updated.changedAt), { saved: false, reason: "deleted-elsewhere" });
  assert.ok(!readable(second.load()).scrims.some((s) => s.id === a.id));
  const restored = success(second.undoDelete(undo));
  assert.ok(restored.changedAt > undo.deletedAt);
  const currentUndo = success(first.deleteScrim(a.id));
  assert.deepEqual(second.undoDelete(undo), { saved: false, reason: "undo-expired" });
  success(second.undoDelete(currentUndo));
  // D3: second undo after the scrim is stored again returns undo-expired while the scrim is present in storage.
  assert.deepEqual(second.undoDelete(currentUndo), { saved: false, reason: "undo-expired" });
  assert.ok(readable(second.load()).scrims.some((s) => s.id === a.id));
});

test("wanted fives have separate map keys and import only replaces older choices including clears", () => {
  const env = setup();
  const a = env.tab();
  const b = env.tab();
  success(a.setWantedFive("haven", five));
  const old = readable(a.exportFile()).text;
  success(b.setWantedFive("lotus", other));
  success(a.setWantedFive("haven", null));
  assert.deepEqual([...env.data.keys()], [key("wanted", "haven"), key("wanted", "lotus")]);
  assert.equal(success(b.importFile(old)).wantedChanged, 0);
  assert.deepEqual(readable(b.load()).wanted, { haven: null, lotus: other });
  assert.equal(success(a.importFile(backup([], { haven: { five: other, changedAt: later }, lotus: { five: null, changedAt: later } }))).wantedChanged, 2);
  assert.deepEqual(readable(b.load()).wanted, { haven: other, lotus: null });
  assert.deepEqual(b.setWantedFive("haven", [five[0], ...five.slice(0, 4)]), {
    saved: false, reason: "invalid", problem: { field: "five", message: "Choose five different agents." },
  });
  // D2: setWantedFive with `seen` compares by agents (order-insensitive) and flags changed-elsewhere only when stored differs from both seen and new.
  assert.deepEqual(a.setWantedFive("haven", five, null), { saved: false, reason: "changed-elsewhere" });
  assert.ok(a.setWantedFive("haven", five, [other[4], other[3], other[2], other[1], other[0]]).saved);
  assert.ok(b.setWantedFive("haven", five, null).saved); // stored already equals the five being saved
  // D9: importing a newer null/unchanged wanted five stores the newer time without inflating wantedChanged.
  const freshEnv = setup();
  const freshStore = freshEnv.tab();
  const imported = success(freshStore.importFile(backup([], {
    haven: { five, changedAt: time },
    split: { five: null, changedAt: time },
  })));
  assert.equal(imported.wantedChanged, 1);
  assert.ok(freshEnv.data.has(key("wanted", "split")));
  const reimported = success(freshStore.importFile(backup([], {
    haven: { five: [...five].reverse(), changedAt: later },
    split: { five: null, changedAt: later },
  })));
  assert.equal(reimported.wantedChanged, 0);
});

test("delete, undo and batch import restore earlier keys when a write fails", () => {
  const env = setup();
  const store = env.tab();
  env.fail(1);
  assert.deepEqual(store.addScrim(base), { saved: false, reason: "storage" });
  assert.equal(readable(store.load()).started, false);
  const item = success(store.addScrim(base));
  const beforeDelete = [...env.data];
  env.fail(2);
  assert.deepEqual(store.deleteScrim(item.id), { saved: false, reason: "storage" });
  assert.deepEqual([...env.data], beforeDelete);
  const token = success(store.deleteScrim(item.id));
  const beforeUndo = [...env.data];
  env.fail(2);
  assert.deepEqual(store.undoDelete(token), { saved: false, reason: "storage" });
  assert.deepEqual([...env.data], beforeUndo);
  success(store.undoDelete(token));
  const beforeImport = [...env.data];
  env.fail(3);
  assert.deepEqual(store.importFile(backup([record("new")], { haven: { five, changedAt: time } }, [
    { id: item.id, deletedAt: later },
  ])), { saved: false, reason: "storage" });
  assert.deepEqual([...env.data], beforeImport);
  // Also fail after a successful removal and verify the restored bytes.
  const another = success(store.addScrim(base));
  const batch = backup([], {}, [item, another].map(({ id }) => ({ id, deletedAt: later })));
  const beforeBatch = new Map(env.data);
  env.fail(4);
  assert.deepEqual(store.importFile(batch), { saved: false, reason: "storage" });
  assert.deepEqual(env.data, beforeBatch);
  env.blocked(true);
  assert.deepEqual(store.load(), { ok: false, reason: "unavailable" });
  assert.deepEqual(store.startEmpty(), { saved: false, reason: "unavailable" });
  env.blocked(false);
  assert.deepEqual(createScrimStore({ ...env.options, newId: () => { throw new Error(); } }).addScrim(base), { saved: false, reason: "id" });
});

test("unreadable records are counted by reason, preserved byte for byte and other records remain usable", () => {
  const env = setup();
  const store = env.tab();
  const invalid = new Map([
    [key("scrim", "broken"), "{"],
    [key("wanted", "lotus"), stored({ five, changedAt: time }, SCRIM_STORE_VERSION + 1)],
    [key("deleted", "bad"), stored({ id: "bad", deletedAt: "yesterday" })],
    [key("scrim", "mismatch"), stored(record("elsewhere"))],
  ]);
  invalid.forEach((raw, key) => env.data.set(key, raw));
  const one = success(store.addScrim(base));
  const loaded = readable(store.load());
  assert.deepEqual(loaded.unreadable, { broken: 3, newer: 1 });
  assert.deepEqual(loaded.scrims, [one]);
  const exported = readable(store.exportFile());
  assert.deepEqual(exported.unreadable, { broken: 3, newer: 1 });
  assert.deepEqual(readable(parseScrimFile(exported.text)).scrims, [one]);
  assert.deepEqual(store.setWantedFive("lotus", five), { saved: false, reason: "stored-unreadable" });
  assert.deepEqual(store.updateScrim("broken", base, time), { saved: false, reason: "stored-unreadable" });
  assert.deepEqual(store.deleteScrim("broken"), { saved: false, reason: "stored-unreadable" });
  assert.deepEqual(store.importFile(backup([record("new"), record("broken")])), { saved: false, reason: "stored-unreadable" });
  assert.deepEqual(store.importFile(backup([], { lotus: { five, changedAt: later } })), { saved: false, reason: "stored-unreadable" });
  assert.ok(!env.data.has(key("scrim", "new")));
  invalid.forEach((raw, key) => assert.equal(env.data.get(key), raw));
});

test("commit checks before writing, rollback keeps newer values and reports rollback-failed, and setWantedFive advances past a set-back clock", () => {
  // N2: another tab writes between read and commit's pre-write check.
  const n2 = setup();
  const n2Tab = n2.tab();
  const a = success(n2Tab.addScrim(base));
  const aKey = key("scrim", a.id);
  const otherTabRaw = stored({ ...a, opponent: "Other Tab", changedAt: later });
  let injected = false;
  const racingStore = createScrimStore({
    ...n2.options,
    storage: {
      get length() { return n2.options.storage.length; },
      key: (index) => n2.options.storage.key(index),
      getItem(k) {
        const value = n2.options.storage.getItem(k);
        if (!injected && k === aKey) {
          injected = true;
          n2.data.set(aKey, otherTabRaw);
        }
        return value;
      },
      setItem: (k, v) => n2.options.storage.setItem(k, v),
      removeItem: (k) => n2.options.storage.removeItem(k),
    },
  });
  assert.deepEqual(racingStore.updateScrim(a.id, { ...base, opponent: "Stale Tab" }, a.changedAt), { saved: false, reason: "changed-elsewhere" });
  assert.equal(n2.data.get(aKey), otherTabRaw);

  // N3: rollback does not put an old value back over another tab's newer value.
  const n3 = setup();
  const n3Tab = n3.tab();
  const b = success(n3Tab.addScrim(base));
  const bDeletedKey = key("deleted", b.id);
  const bScrimKey = key("scrim", b.id);
  const newerDeletionRaw = stored({ id: b.id, deletedAt: later });
  const rollbackRaceStore = createScrimStore({
    ...n3.options,
    storage: {
      get length() { return n3.options.storage.length; },
      key: (index) => n3.options.storage.key(index),
      getItem: (k) => n3.options.storage.getItem(k),
      setItem(k, v) {
        n3.options.storage.setItem(k, v);
        if (k === bDeletedKey) n3.data.set(bDeletedKey, newerDeletionRaw);
      },
      removeItem(k) {
        if (k === bScrimKey) throw new Error("full");
        n3.options.storage.removeItem(k);
      },
    },
  });
  assert.deepEqual(rollbackRaceStore.deleteScrim(b.id), { saved: false, reason: "storage" });
  assert.equal(n3.data.get(bDeletedKey), newerDeletionRaw);

  // N4: a failed rollback is reported as rollback-failed.
  const n4 = setup();
  const n4Tab = n4.tab();
  const c = success(n4Tab.addScrim(base));
  const failingRollbackStore = createScrimStore({
    ...n4.options,
    storage: {
      get length() { return n4.options.storage.length; },
      key: (index) => n4.options.storage.key(index),
      getItem: (k) => n4.options.storage.getItem(k),
      setItem: (k, v) => n4.options.storage.setItem(k, v),
      removeItem() { throw new Error("blocked"); },
    },
  });
  assert.deepEqual(failingRollbackStore.deleteScrim(c.id), { saved: false, reason: "rollback-failed" });

  // N10: a new wanted five gets at least the old time + 1 ms when the clock is set back.
  const n10 = setup();
  const n10Tab = n10.tab();
  success(n10Tab.setWantedFive("haven", five));
  const oldExport = readable(n10Tab.exportFile());
  assert.deepEqual(oldExport.unreadable, { broken: 0, newer: 0 });
  const setBackTab = createScrimStore({ ...n10.options, now: () => new Date(earlier) });
  success(setBackTab.setWantedFive("haven", other));
  const storedWanted = JSON.parse(n10.data.get(key("wanted", "haven"))!) as { value: { changedAt: string } };
  assert.ok(Date.parse(storedWanted.value.changedAt) >= Date.parse(time) + 1);
  assert.equal(success(setBackTab.importFile(oldExport.text)).wantedChanged, 0);
  assert.deepEqual(readable(setBackTab.load()).wanted.haven, other);
});

test("after interruption either valid pair counts the later value, with deletion winning ties", () => {
  const env = setup();
  const store = env.tab();
  env.data.set(key("scrim", "older"), stored(record("older")));
  env.data.set(key("deleted", "older"), stored({ id: "older", deletedAt: later }));
  env.data.set(key("scrim", "newer"), stored(record("newer", later)));
  env.data.set(key("deleted", "newer"), stored({ id: "newer", deletedAt: time }));
  env.data.set(key("scrim", "equal"), stored(record("equal")));
  env.data.set(key("deleted", "equal"), stored({ id: "equal", deletedAt: time }));
  assert.deepEqual(readable(store.load()).scrims.map(({ id }) => id), ["newer"]);
  const book = readable(parseScrimFile(readable(store.exportFile()).text));
  assert.deepEqual(book.scrims.map(({ id }) => id), ["newer"]);
  assert.deepEqual(book.deleted.map(({ id }) => id), ["older", "equal"]);
  assert.equal(success(store.importFile(backup([record("equal", later)]))).added, 1);
  assert.ok(!env.data.has(key("deleted", "equal")));
});

test("backups round trip and account for additions, changes, removals, stale rows and local deletions", () => {
  const env = setup();
  const a = env.tab();
  const [one, two, gone, remove] = Array.from({ length: 4 }, () => success(a.addScrim(base)));
  const undo = success(a.deleteScrim(gone.id));
  const incoming = backup([
    { ...one, changedAt: later, opponent: "New Cats" },
    { ...two, changedAt: earlier, opponent: "Old Cats" },
    { ...gone, changedAt: undo.deletedAt, opponent: "Stale Cats" },
    record("new"),
  ], { haven: { five: other, changedAt: later } }, [{ id: remove.id, deletedAt: later }]);
  assert.deepEqual(success(a.importFile(incoming)), { added: 1, changed: 1, removed: 1, leftAlone: 1, keptDeleted: 1, wantedChanged: 1 });
  assert.deepEqual(readable(a.load()).scrims.map((s) => [s.id, s.opponent]), [
    [one.id, "New Cats"], [two.id, base.opponent], ["new", base.opponent],
  ]);
  assert.equal(success(a.importFile(backup([{ ...two, opponent: "Equal time" }]))).leftAlone, 1);
  assert.equal(success(a.importFile(backup([], {}, [{ id: two.id, deletedAt: two.changedAt }]))).removed, 0);
  const file = readable(a.exportFile());
  const parsed = readable(parseScrimFile(file.text));
  assert.deepEqual(parsed.deleted.map(({ id }) => id), [gone.id, remove.id]);
  const fresh = setup().tab();
  assert.deepEqual(success(fresh.importFile(file.text)), { added: 3, changed: 0, removed: 0, leftAlone: 0, keptDeleted: 0, wantedChanged: 1 });
  assert.deepEqual(readable(fresh.load()), readable(a.load()));
  assert.equal(success(fresh.importFile(backup([remove]))).keptDeleted, 1);
});

test("invalid, foreign, newer, dirty and oversized imports cannot write even a valid prefix", () => {
  const env = setup();
  const store = env.tab();
  const exact = backup().padEnd(MAX_IMPORT_BYTES, " ");
  assert.ok(parseScrimFile(exact).ok);
  const valid = record("valid");
  const cases = [
    ["{", "format"], ["", "format"], ["\x89PNG\r\n", "format"], [backup([valid]).slice(0, 40), "broken"],
    [backup([], {}, [], FILE_VERSION, "other-file"), "format"], [backup([], {}, [], FILE_VERSION + 1), "newer"],
    [exact + " ", "too-large"], [backup().replace(FILE_FORMAT, "한".repeat(700_000)), "too-large"],
    [backup([valid, { ...record("invalid"), ours: 0, theirs: 0 }]), "broken"],
    [backup([valid, valid]), "broken"], [backup(EXAMPLE_SCRIMS.scrims), "broken"],
    [backup([valid], { haven: { five: [five[0], ...five.slice(0, 4)], changedAt: time } }), "broken"],
    [backup([valid], { "not-a-map": { five, changedAt: time } }), "broken"],
    [backup([valid], {}, [{ id: valid.id, deletedAt: later }]), "broken"],
    [backup([], {}, [{ id: "same", deletedAt: time }, { id: "same", deletedAt: later }]), "broken"],
    [backup([valid]).replace('{"format"', '{"extra":true,"format"'), "broken"],
    [backup([{ ...valid, extra: true }]), "broken"],
    [backup([{ ...valid, attack: { won: 2, lost: 1, extra: true } }]), "broken"],
    [backup([{ ...valid, opponent: "A  B" }]), "broken"],
    [backup([{ ...valid, opponent: "A\u202eB" }]), "broken"],
    [backup([{ ...valid, id: "a/b" }]), "broken"],
  ] as const;
  for (const [text, reason] of cases) assert.deepEqual(store.importFile(text), { saved: false, reason });
  assert.equal(env.attempts(), 0);
});

test("import clocks are checked for all change types, but existing values stay readable and editable", () => {
  const env = setup();
  const store = env.tab();
  const future = "2026-12-29T00:00:00.001Z";
  for (const text of [
    backup([record("future", future)]),
    backup([], {}, [{ id: "future", deletedAt: future }]),
    backup([], { haven: { five: null, changedAt: future } }),
  ]) assert.deepEqual(store.importFile(text), { saved: false, reason: "future-change" });
  assert.equal(env.attempts(), 0);
  success(store.importFile(backup([record("limit", later, { date: "2099-12-31" })])));
  const ancientClock = createScrimStore({ ...env.options, now: () => new Date("2025-01-01T00:00:00.000Z") });
  assert.equal(readable(ancientClock.load()).scrims[0].date, "2099-12-31");
  const end = "9999-12-31T23:59:59.999Z";
  env.data.set(key("scrim", "far"), stored(record("far", end)));
  const edited = success(store.updateScrim("far", base, end));
  assert.ok(Date.parse(edited.changedAt) > Date.parse(end));
  assert.equal(readable(store.load()).unreadable.broken, 0);
  const undo = success(store.deleteScrim("far"));
  success(store.undoDelete(undo));
});

test("the file name uses the local day shortly after midnight", () => {
  const env = setup();
  const local = new Date(time);
  // Model a UTC+9 local clock at 00:30 while UTC is still on the previous day.
  local.setTime(Date.parse("2026-12-27T15:30:00.000Z"));
  local.getFullYear = () => 2026;
  local.getMonth = () => 11;
  local.getDate = () => 28;
  assert.equal(readable(createScrimStore({ ...env.options, now: () => local }).exportFile()).name, "our-scrims-2026-12-28.json");
});

test("browserScrimStore itself uses localStorage and the player's saved link inputs stay unchanged", async () => {
  const env = setup();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const notesKey = storeKey("2843069", "NRG");
  const row = {
    id: "note", opponentTeamId: "NRG", forPlayer: "OXY", map: "haven", side: "attack" as const, text: "Watch A Main",
    drill: null, opponentPlayer: "mada", agent: "raze", ability: "Paint Shells", area: null, windowIndex: null, spot: null,
  };
  env.data.set(notesKey, JSON.stringify([row]));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: env.options.storage });
  try {
    const link = () => encodeLink(makePayload("OXY", "NRG", "Cloud9 vs NRG", "2026-12-28", JSON.parse(env.data.get(notesKey)!)));
    const before = await link();
    const store = browserScrimStore();
    success(store.addScrim({ ...base, date: "2020-01-01" }));
    success(store.setWantedFive("haven", five));
    assert.equal(readable(browserScrimStore().load()).scrims.length, 1);
    const after = await link();
    assert.ok(after.startsWith("#p=1."));
    assert.equal(after, before);
    const decoded = await decodeLink(after);
    assert.ok(decoded.ok);
    assert.deepEqual(decoded.payload.reminders, [row]);
    assert.deepEqual([...env.data.keys()].filter((k) => !k.startsWith(SCRIM_STORE_PREFIX)), [notesKey]);
    env.blocked(true);
    assert.deepEqual(browserScrimStore().load(), { ok: false, reason: "unavailable" });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("watch scrim changes once per burst, browser clear and history return, and cancel pending work", async () => {
  const target = new EventTarget();
  let changes = 0;
  const stop = watchScrims(() => changes++, target);
  const fire = (event: string, props: Record<string, unknown>) => target.dispatchEvent(Object.assign(new Event(event), props));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 65));
  fire("storage", { key: "unrelated" });
  fire("pageshow", { persisted: false });
  await settle();
  assert.equal(changes, 0);
  fire("storage", { key: key("scrim", "one") });
  fire("storage", { key: key("deleted", "one") });
  fire("storage", { key: key("wanted", "haven") });
  await settle();
  assert.equal(changes, 1);
  fire("storage", { key: null });
  await settle();
  fire("pageshow", { persisted: true });
  await settle();
  assert.equal(changes, 3);
  fire("storage", { key: key("scrim", "one") });
  stop();
  await settle();
  assert.equal(changes, 3);
});

test("scrim details survive edits, backups and view-only sharing", async () => {
  const env = setup(), a = env.tab(), b = env.tab();
  const row = success(a.addScrim({ ...base, memo: "<plain>\ntext", video: "https://example.test/watch" }));
  const reloaded = readable(env.tab().load()).scrims[0];
  assert.equal(reloaded.memo, "<plain>\ntext");
  assert.equal(reloaded.video, "https://example.test/watch");
  const form = buildScrimInput(scrimFormFromScrim(row), new Date(time));
  assert.ok(form.ok);
  const input = form.value;
  assert.equal(input.memo, row.memo);
  assert.equal(input.video, row.video);
  success(a.updateScrim(row.id, { ...input, video: "http://example.test" }, row.changedAt));
  assert.deepEqual(b.updateScrim(row.id, base, row.changedAt), { saved: false, reason: "changed-elsewhere" });
  success(a.setLineup("haven", "Sub", { five: other, players: { jett: "Q" }, status: "testing" }, null));
  const seen = readable(b.load()).choices!.haven!.changedAt;
  const main = { five, status: "planning", players: { neon: "A", omen: "B" } } as const;
  success(a.setLineup("haven", "Main", main, seen));
  assert.deepEqual(b.setLineup("haven", "Main", main, seen), { saved: false, reason: "changed-elsewhere" });
  const loaded = readable(a.load());
  const sub = wantedLineup(loaded, "haven", "Sub");
  assert.deepEqual(playersFor([...other].reverse(), sub), { jett: "Q" });
  assert.equal(playersFor(five, sub), null);
  assert.equal(playersFor(other.slice(1), sub), null);
  assert.deepEqual(wantedLineup(loaded, "haven", "Main"), main);
  const copy = setup().tab();
  success(copy.importFile(readable(a.exportFile()).text));
  assert.deepEqual(readable(copy.load()), loaded);
  const made = "2026-12-28";
  const shared = await verifiedScrimLink(loaded, made);
  assert.ok(shared.ok);
  const publicBook = { wanted: loaded.wanted, scrims: loaded.scrims.map(({ memo, video, ...rest }) => rest) };
  const clean = await verifiedScrimLink(publicBook, made);
  assert.ok(clean.ok);
  assert.ok(shared.hash !== clean.hash);
  const decoded = await decodeScrimLink(shared.hash);
  assert.ok(decoded.ok);
  assert.deepEqual(wantedLineup(decoded.payload.book, "haven", "Main"), main);
  assert.deepEqual(wantedLineup(decoded.payload.book, "haven", "Sub"), sub);
  assert.equal(decoded.payload.book.scrims[0].memo, row.memo);
  assert.equal(decoded.payload.book.scrims[0].video, "http://example.test");
  success(a.setLineup("haven", "Main", { ...main, five: other, status: "ready" }, loaded.choices!.haven!.changedAt));
  assert.deepEqual(readable(a.load()).choices!.haven!.players, { omen: "B" });
  success(a.setWantedFive("haven", five, other));
  assert.deepEqual(readable(a.load()).choices!.haven!.players, { omen: "B" });
  assert.deepEqual(readable(a.load()).choices!.haven!.sub, sub);
});

test("legacy imports, strict private fields and failed edits leave saved choices intact", () => {
  const env = setup(), store = env.tab();
  success(store.importFile(backup([record("old")], { haven: { five, changedAt: time } }, [], 1)));
  assert.deepEqual(wantedLineup(readable(store.load()), "haven", "Main"), { five });
  const original = new Map(env.data);
  for (const video of ["https://user:pass@evil.test/", "https://:@evil.test/", "https://example.test@evil.test",
    "https://evil.test%2F@good.test/", "https://@example.test", "javascript:alert(1)", "data:text/plain,a", "ftp://example.test", "/watch", "//foo", "https:/foo",
    "https://", "http:foo", "https://x/" + "a".repeat(2040), 3]) {
    assert.equal(store.addScrim({ ...base, video }).saved, false);
    assert.equal(store.importFile(backup([record("old", later, { video: String(video) })])).saved, false);
  }
  assert.equal(store.addScrim({ ...base, memo: "x".repeat(1001) }).saved, false);
  for (const patch of [{ players: { neon: "x".repeat(41) } }, { players: { jett: "A" } }, { status: "bad" },
    { five: null, players: {} }, { sub: { five, extra: true } }, { sub: null }]) {
    assert.equal(store.importFile(backup([], { haven: { five, changedAt: later, ...patch } })).saved, false);
  }
  env.fail(1);
  assert.deepEqual(store.setLineup("haven", "Sub", { five: other }, time), { saved: false, reason: "storage" });
  env.blocked(true);
  assert.deepEqual(store.setLineup("haven", "Sub", { five: other }, time), { saved: false, reason: "unavailable" });
  assert.deepEqual(env.data, original);
});

test("two tabs can return to examples without resetting, mixing or writing practice data", () => {
  const env = setup(), a = env.tab(), b = env.tab();
  success(a.startEmpty());
  success(a.addScrim(base));
  success(a.setWantedFive("haven", five));
  const before = readable(a.exportFile()).text;
  const own = () => practiceLineup(readable(b.load()), "haven", "Main")!;
  assert.equal(own().record.games, 1);
  assert.equal(own().example, false);
  env.fail(1);
  assert.deepEqual(a.show("example"), { saved: false, reason: "storage" });
  assert.equal(own().example, false);
  success(a.show("example"));
  const saved = new Map(env.data), attempts = env.attempts();
  const sample = own();
  assert.ok(sample.example);
  assert.equal(sample.record.games, 6);
  assert.equal(scrimsForDisplay(readable(b.load())).book, EXAMPLE_SCRIMS);
  const maps = ["bind", "lotus", "haven", "ascent", "icebox", "pearl", "split"];
  let plan = fresh();
  for (const map of maps.slice(0, 6)) {
    plan = advance(plan, maps, { map });
    plan = advance(plan, maps, { side: "Attack" });
  }
  const filled = applyPractice(plan, maps, sample);
  assert.ok(filled.notes["0:haven"].example?.Main);
  assert.deepEqual(env.data, saved);
  assert.equal(env.attempts(), attempts);
  assert.equal(readable(a.exportFile()).text, before);
  success(b.show("ours"));
  assert.equal(applyPractice(filled, maps, own()).notes["0:haven"].example, undefined);
  assert.equal(own().record.games, 1);
  assert.equal(readable(a.exportFile()).text, before);
  env.blocked(true);
  assert.deepEqual(a.show("example"), { saved: false, reason: "unavailable" });
});

test("only extended rows and backups need version two, including imports and returning to plain data", () => {
  const env = setup(), store = env.tab();
  const version = (key: string) => JSON.parse(env.data.get(key)!).version;
  const file = () => readable(store.exportFile()).text;
  success(store.startEmpty());
  const plain = success(store.addScrim(base));
  const main = key("wanted", "haven");
  success(store.setWantedFive("haven", five));
  assert.equal(version(key("started")), 1);
  assert.equal(version(key("scrim", plain.id)), 1);
  assert.equal(version(main), 1);
  assert.equal(JSON.parse(file()).version, 1);
  for (const patch of [{ memo: "test" }, { video: "HTTPS://example.test/watch@2" }]) {
    const added = success(store.addScrim({ ...base, ...patch }));
    assert.equal(version(key("scrim", added.id)), 2);
    assert.equal(JSON.parse(file()).version, 2);
    success(store.deleteScrim(added.id));
    assert.equal(version(key("deleted", added.id)), 1);
    assert.equal(JSON.parse(file()).version, 1);
  }
  for (const patch of [{ status: "ready" } as const, { players: { omen: "A" } }]) {
    success(store.setLineup("haven", "Main", { five, ...patch }, readable(store.load()).choices!.haven!.changedAt));
    assert.equal(version(main), 2);
    assert.equal(JSON.parse(file()).version, 2);
  }
  success(store.setWantedFive("haven", null));
  assert.equal(version(main), 1);
  success(store.setLineup("haven", "Sub", { five }, readable(store.load()).choices!.haven!.changedAt));
  assert.equal(version(main), 2);
  assert.equal(JSON.parse(file()).version, 2);
  const copy = setup();
  success(copy.tab().importFile(file()));
  assert.deepEqual(readable(copy.tab().load()), readable(store.load()));
  assert.equal(JSON.parse(copy.data.get(main)!).version, 2);
  assert.equal(JSON.parse(copy.data.get(key("scrim", plain.id))!).version, 1);
});

test("trimming is form only and uppercase HTTPS works", () => {
  const url = "HTTPS://example.test/@account?v=watch";
  const pasted = "  " + url + "\n";
  assert.equal(validVideo(pasted), false);
  assert.ok(validVideo(url));
  const form = buildScrimInput({ ...scrimFormFromScrim(record("one")), video: pasted }, new Date(time));
  assert.ok(form.ok);
  assert.equal(form.value.video, url);
});

test("changing the wanted agents clears inherited readiness, reordering keeps it", () => {
  const store = setup().tab();
  const current = () => readable(store.load()).choices!.haven!;
  success(store.setLineup("haven", "Main", { five, status: "ready" }, null));
  success(store.setWantedFive("haven", [...five].reverse()));
  assert.equal(current().status, "ready");
  success(store.setWantedFive("haven", other));
  assert.equal(current().status, undefined);
  success(store.setLineup("haven", "Main", { five, status: "testing" }, current().changedAt));
  assert.equal(current().status, "testing");
});

test("every own write exits examples, and failure changing the source rolls back the data", () => {
  const env = setup(), store = env.tab();
  function write<T>(action: () => SaveResult<T>) {
    success(store.show("example"));
    const result = success(action());
    assert.equal(scrimsForDisplay(readable(env.tab().load())).example, false);
    return result;
  }
  write(() => store.startEmpty());
  write(() => store.startEmpty());
  const row = write(() => store.addScrim(base));
  write(() => store.updateScrim(row.id, { ...base, memo: "note" }, row.changedAt));
  const undo = write(() => store.deleteScrim(row.id));
  write(() => store.undoDelete(undo));
  write(() => store.setWantedFive("haven", five));
  write(() => store.setLineup("bind", "Sub", { five }, null));
  write(() => store.importFile(backup([record("new")])));
  write(() => store.importFile(backup()));
  success(store.show("example"));
  const before = new Map(env.data);
  env.fail(2);
  assert.deepEqual(store.addScrim(base), { saved: false, reason: "storage" });
  assert.deepEqual(env.data, before);
});

test("a memo is normalized on save, import and direct packing from an older store", async () => {
  const memo = "a\r\nb\rc\td\u0000\u000b\u001b\u007f\u0085";
  const expected = "a\nb\nc d";
  const store = setup().tab();
  assert.equal(success(store.addScrim({ ...base, memo })).memo, expected);
  const old = record("older", later, { memo });
  success(store.importFile(backup([old])));
  assert.equal(readable(store.load()).scrims.find(s => s.id === old.id)?.memo, expected);
  const link = await verifiedScrimLink({ scrims: [old], wanted: {} }, "2026-12-28");
  assert.ok(link.ok);
  const back = await decodeScrimLink(link.hash);
  assert.ok(back.ok);
  assert.equal(back.payload.book.scrims[0].memo, expected);
});
