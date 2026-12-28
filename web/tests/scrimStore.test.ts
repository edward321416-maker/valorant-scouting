import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLink, encodeLink, makePayload } from "../src/prep/link.ts";
import { storeKey } from "../src/prep/store.ts";
import { EXAMPLE_SCRIMS, scrimsForDisplay } from "../src/path/scrims/example.ts";
import { FILE_FORMAT, FILE_VERSION, MAX_IMPORT_BYTES, makeScrimFile, parseScrimFile, type ReadResult } from "../src/path/scrims/file.ts";
import { browserScrimStore, createScrimStore, SCRIM_STORE_PREFIX, SCRIM_STORE_VERSION, watchScrims, type SaveResult } from "../src/path/scrims/store.ts";
import type { Five, Scrim, ScrimInput } from "../src/path/scrims/model.ts";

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
  assert.deepEqual(second.updateScrim(a.id, base, updated.changedAt), { saved: false, reason: "changed-elsewhere" });
  assert.ok(!readable(second.load()).scrims.some((s) => s.id === a.id));
  const restored = success(second.undoDelete(undo));
  assert.ok(restored.changedAt > undo.deletedAt);
  const currentUndo = success(first.deleteScrim(a.id));
  assert.deepEqual(second.undoDelete(undo), { saved: false, reason: "undo-expired" });
  success(second.undoDelete(currentUndo));
  assert.deepEqual(second.undoDelete(currentUndo), { saved: false, reason: "undo-expired" });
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
  assert.deepEqual(readable(parseScrimFile(readable(store.exportFile()).text)).scrims, [one]);
  assert.deepEqual(store.setWantedFive("lotus", five), { saved: false, reason: "newer" });
  assert.deepEqual(store.importFile(backup([record("new"), record("broken")])), { saved: false, reason: "broken" });
  assert.ok(!env.data.has(key("scrim", "new")));
  invalid.forEach((raw, key) => assert.equal(env.data.get(key), raw));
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
    ["{", "broken"], [backup([], {}, [], FILE_VERSION, "other-file"), "format"], [backup([], {}, [], FILE_VERSION + 1), "newer"],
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
