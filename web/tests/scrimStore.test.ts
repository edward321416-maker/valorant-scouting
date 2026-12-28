
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLink, encodeLink, makePayload } from "../src/prep/link.ts";
import { storeKey, type StorageLike } from "../src/prep/store.ts";
import { EXAMPLE_SCRIMS, scrimsForDisplay } from "../src/path/scrims/example.ts";
import { FILE_FORMAT, FILE_VERSION, MAX_IMPORT_BYTES, makeScrimFile, parseScrimFile, type ReadResult } from "../src/path/scrims/file.ts";
import { createScrimStore, SCRIM_STORE_KEY, SCRIM_STORE_VERSION, watchScrims, type SaveResult } from "../src/path/scrims/store.ts";
import type { Five, Scrim, ScrimInput } from "../src/path/scrims/model.ts";

const five: Five = ["omen", "cypher", "sova", "breach", "neon"];
const other: Five = ["omen", "cypher", "sova", "breach", "jett"];
const base: ScrimInput = { date: "2026-12-27", opponent: "Private Practice Cats", map: "haven", ours: 13, theirs: 11, five };
const time = "2026-12-28T00:00:00.000Z";

function success<T>(result: SaveResult<T>): T {
  assert.ok(result.saved);
  return result.value;
}

function readable<T>(result: ReadResult<T, string>): T {
  assert.ok(result.ok);
  return result.value;
}

function setup() {
  const data = new Map<string, string>();
  let full = false;
  let blocked = false;
  let writes = 0;
  let id = 0;
  let queue = Promise.resolve();
  let requests = 0;
  let inLock = false;
  const storage: StorageLike = {
    getItem(key) {
      if (blocked) throw new Error("blocked");
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      assert.ok(inLock, "a write must happen inside the shared lock");
      if (full) throw new Error("full");
      writes++;
      data.set(key, value);
    },
    removeItem(key) { data.delete(key); },
  };
  const exclusive = <T>(op: () => T) => {
    requests++;
    const next = queue.then(() => {
      inLock = true;
      try { return op(); } finally { inLock = false; }
    });
    queue = next.then(() => undefined, () => undefined);
    return next;
  };
  const options = { storage, exclusive, now: () => new Date(time), newId: () => "scrim-" + ++id };
  return {
    data, options, tab: () => createScrimStore(options), writes: () => writes, requests: () => requests,
    full: (value: boolean) => { full = value; }, blocked: (value: boolean) => { blocked = value; },
  };
}

const record = (id: string, changedAt = time, patch: Partial<Scrim> = {}): Scrim => ({ ...base, id, changedAt, ...patch });
const backup = (scrims: unknown, wanted: unknown = {}, version: unknown = FILE_VERSION, format: unknown = FILE_FORMAT) =>
  JSON.stringify({ format, version, scrims, wanted });

test("show the example without ever persisting or exporting it, and remember a deliberate empty book", async () => {
  const env = setup();
  const store = env.tab();
  assert.deepEqual(scrimsForDisplay(readable(store.load())), { example: true, book: EXAMPLE_SCRIMS });
  const emptyFile = readable(store.exportFile());
  assert.deepEqual(readable(parseScrimFile(emptyFile.text)), { scrims: [], wanted: {} });
  assert.deepEqual(makeScrimFile(EXAMPLE_SCRIMS, new Date(time)), { ok: false, reason: "broken" });
  assert.equal(env.writes(), 0);
  success(await store.setWantedFive("haven", five));
  assert.equal(scrimsForDisplay(readable(store.load())).example, true);
  assert.deepEqual(readable(parseScrimFile(readable(store.exportFile()).text)).wanted, { haven: five });
  success(await store.startEmpty());
  const shown = scrimsForDisplay(readable(env.tab().load()));
  assert.equal(shown.example, false);
  assert.deepEqual(shown.book.scrims, []);
  assert.deepEqual(shown.book.wanted, { haven: five });
  assert.ok(!env.data.get(SCRIM_STORE_KEY)?.includes("example-"));
});

test("first own entry replaces the example and last deletion does not bring it back", async () => {
  const env = setup();
  const store = env.tab();
  const added = success(await store.addScrim({ ...base, opponent: "  Cats  " }));
  assert.equal(added.opponent, "Cats");
  assert.equal(added.changedAt, time);
  assert.equal(scrimsForDisplay(readable(store.load())).example, false);
  success(await store.deleteScrim(added.id));
  assert.deepEqual(scrimsForDisplay(readable(store.load())), { example: false, book: { scrims: [], wanted: {}, started: true } });
});

test("two stale tabs keep both edits, and edits cannot revive a deleted row", async () => {
  const env = setup();
  const first = env.tab();
  const second = env.tab();
  assert.deepEqual(readable(first.load()), readable(second.load()));
  const [a, b] = (await Promise.all([
    first.addScrim({ ...base, opponent: "Cats" }),
    second.addScrim({ ...base, opponent: "Owls" }),
  ])).map(success);
  assert.equal(env.requests(), 2);
  const [removed, edited] = await Promise.all([first.deleteScrim(a.id), second.updateScrim(b.id, { ...base, ours: 12 })]);
  const undo = success(removed);
  const changed = success(edited);
  assert.ok(changed.changedAt > b.changedAt);
  assert.deepEqual(await second.updateScrim(a.id, base), { saved: false, reason: "missing" });
  assert.deepEqual(readable(first.load()).scrims, [changed]);
  const restored = success(await second.undoDelete(undo));
  assert.ok(restored.changedAt > undo.deletedAt);
  assert.deepEqual(readable(first.load()).scrims, [changed, { ...a, changedAt: restored.changedAt }]);
  const currentUndo = success(await first.deleteScrim(a.id));
  assert.deepEqual(await second.undoDelete(undo), { saved: false, reason: "undo-expired" });
  success(await second.undoDelete(currentUndo));
  assert.deepEqual(await second.undoDelete(currentUndo), { saved: false, reason: "undo-expired" });
});

test("two tabs keep wanted changes and clearing affects only the named map", async () => {
  const env = setup();
  const a = env.tab();
  const b = env.tab();
  (await Promise.all([a.setWantedFive("haven", five), b.setWantedFive("lotus", other)])).forEach(success);
  assert.deepEqual(readable(b.load()).wanted, { haven: five, lotus: other });
  success(await a.setWantedFive("haven", null));
  assert.deepEqual(readable(b.load()).wanted, { haven: null, lotus: other });
  assert.deepEqual(await b.setWantedFive("haven", [...five.slice(0, 4), five[0]]), {
    saved: false, reason: "invalid", problem: { field: "five", message: "Choose five different agents." },
  });
});

test("write failures leave the saved bytes alone and an older view remains readable", async () => {
  const env = setup();
  const store = env.tab();
  env.full(true);
  assert.deepEqual(await store.addScrim(base), { saved: false, reason: "storage" });
  assert.equal(scrimsForDisplay(readable(store.load())).example, true);
  assert.equal(env.data.size, 0);
  env.full(false);
  const a = success(await store.addScrim(base));
  const raw = env.data.get(SCRIM_STORE_KEY);
  env.full(true);
  for (const attempt of [
    store.updateScrim(a.id, { ...base, theirs: 12 }), store.deleteScrim(a.id), store.setWantedFive("haven", five),
    store.importFile(backup([record("new")])),
  ]) {
    assert.deepEqual(await attempt, { saved: false, reason: "storage" });
    assert.equal(env.data.get(SCRIM_STORE_KEY), raw);
  }
  assert.deepEqual(readable(store.load()).scrims, [a]);
  env.blocked(true);
  assert.deepEqual(store.load(), { ok: false, reason: "storage" });
  assert.deepEqual(await store.startEmpty(), { saved: false, reason: "storage" });
  assert.deepEqual(await createScrimStore({ ...env.options, exclusive: null }).startEmpty(), { saved: false, reason: "lock" });
});

test("the whole stored book must be readable before it can be changed or exported", async () => {
  const env = setup();
  const store = env.tab();
  for (const [raw, reason] of [
    ["{", "broken"],
    [JSON.stringify({ version: SCRIM_STORE_VERSION + 1 }), "newer"],
    [JSON.stringify({ version: SCRIM_STORE_VERSION, started: true, scrims: [record("ok"), record("bad", time, { ours: -1 })], wanted: {}, deleted: [] }), "broken"],
    [JSON.stringify({ version: SCRIM_STORE_VERSION, started: true, scrims: [], wanted: {}, deleted: [{ id: "a", deletedAt: "yesterday" }] }), "broken"],
  ] as const) {
    env.data.set(SCRIM_STORE_KEY, raw);
    assert.deepEqual(store.load(), { ok: false, reason });
    assert.deepEqual(store.exportFile(), { ok: false, reason });
    assert.deepEqual(await store.addScrim(base), { saved: false, reason });
    assert.deepEqual(await store.importFile(backup([record("new")])), { saved: false, reason });
    assert.equal(env.data.get(SCRIM_STORE_KEY), raw);
  }
  assert.equal(env.writes(), 0);
});

test("backup round trip is versioned and merges by ID and the later change time", async () => {
  const env = setup();
  const a = env.tab();
  const one = success(await a.addScrim(base));
  const two = success(await a.addScrim({ ...base, map: "lotus" }));
  const gone = success(await a.addScrim(base));
  success(await a.setWantedFive("haven", five));
  success(await a.setWantedFive("lotus", five));
  const deleted = success(await a.deleteScrim(gone.id));
  const incoming = backup([
    { ...one, changedAt: "2026-12-29T00:00:00.000Z", opponent: "New Cats" },
    { ...two, changedAt: "2026-12-27T00:00:00.000Z", opponent: "Old Cats" },
    { ...gone, changedAt: deleted.deletedAt, opponent: "Stale Cats" },
    record("a-new-scrim"),
  ], { haven: null, pearl: other });
  const result = success(await env.tab().importFile(incoming));
  assert.deepEqual(result, { added: 1, changed: 1, leftAlone: 2 });
  assert.deepEqual(readable(a.load()).scrims.map((s) => [s.id, s.opponent]), [
    [one.id, "New Cats"], [two.id, base.opponent], ["a-new-scrim", base.opponent],
  ]);
  assert.deepEqual(readable(a.load()).wanted, { haven: null, lotus: five, pearl: other });
  assert.equal(success(await a.importFile(backup([{ ...two, opponent: "Conflicting same time" }]))).leftAlone, 1);
  const file = readable(makeScrimFile(readable(a.load()), new Date(2026, 11, 28, 12)));
  assert.equal(file.name, "our-scrims-2026-12-28.json");
  assert.deepEqual(JSON.parse(file.text).format, FILE_FORMAT);
  assert.deepEqual(JSON.parse(file.text).version, FILE_VERSION);
  assert.ok(!file.text.includes(gone.id));
  const fresh = setup().tab();
  assert.deepEqual(success(await fresh.importFile(file.text)), { added: 3, changed: 0, leftAlone: 0 });
  assert.deepEqual(readable(fresh.load()), readable(a.load()));
});

test("invalid, foreign, newer and oversized imports do not acquire the lock or write a prefix", async () => {
  const env = setup();
  const store = env.tab();
  success(await store.addScrim(base));
  const old = env.data.get(SCRIM_STORE_KEY);
  const almost = backup([]);
  const exact = almost + " ".repeat(MAX_IMPORT_BYTES - almost.length);
  assert.ok(parseScrimFile(exact).ok);
  const cases = [
    ["{", "broken"], [backup([], {}, FILE_VERSION, "other-file"), "format"], [backup([], {}, FILE_VERSION + 1), "newer"],
    [exact + " ", "too-large"], [backup([]).replace(FILE_FORMAT, "한".repeat(700_000)), "too-large"],
    [backup([record("valid"), { ...record("invalid"), ours: 0, theirs: 0 }]), "broken"],
    [backup([record("one"), record("one")]), "broken"], [backup(EXAMPLE_SCRIMS.scrims), "broken"],
    [backup([record("valid")], { haven: [five[0], ...five.slice(0, 4)] }), "broken"],
    [backup([record("valid")], { "not-a-map": null }), "broken"],
  ] as const;
  for (const [text, reason] of cases) {
    assert.deepEqual(await store.importFile(text), { saved: false, reason });
    assert.equal(env.data.get(SCRIM_STORE_KEY), old);
  }
  assert.equal(env.writes(), 1);
  assert.equal(env.requests(), 1);
});

test("scrim storage cannot change a player's link or existing preparation keys", async () => {
  const env = setup();
  const notesKey = storeKey("2843069", "NRG");
  env.data.set(notesKey, "unchanged prep notes");
  const link = () => encodeLink(makePayload("OXY", "NRG", "Cloud9 vs NRG", "2026-12-28", [{
    id: "note", opponentTeamId: "NRG", forPlayer: "OXY", map: "haven", side: "attack", text: "Watch A Main",
    drill: null, opponentPlayer: "mada", agent: "raze", ability: "Paint Shells", area: null, windowIndex: null, spot: null,
  }]));
  const before = await link();
  success(await env.tab().addScrim(base));
  success(await env.tab().setWantedFive("haven", five));
  const after = await link();
  assert.ok(after.startsWith("#p=1."));
  assert.equal(after, before);
  const decoded = await decodeLink(after);
  assert.ok(decoded.ok);
  assert.equal(decoded.payload.reminders.length, 1);
  assert.ok(!JSON.stringify(decoded).includes(base.opponent));
  assert.deepEqual([...env.data.keys()], [notesKey, SCRIM_STORE_KEY]);
  assert.equal(env.data.get(notesKey), "unchanged prep notes");
});

test("watch the scrim key, browser clear and return from browser history", () => {
  const target = new EventTarget();
  let changes = 0;
  const stop = watchScrims(() => changes++, target);
  const fire = (event: string, props: Record<string, unknown>) => target.dispatchEvent(Object.assign(new Event(event), props));
  fire("storage", { key: "unrelated" });
  fire("storage", { key: SCRIM_STORE_KEY });
  fire("storage", { key: null });
  fire("pageshow", { persisted: false });
  fire("pageshow", { persisted: true });
  assert.equal(changes, 3);
  stop();
  fire("storage", { key: SCRIM_STORE_KEY });
  assert.equal(changes, 3);
});
