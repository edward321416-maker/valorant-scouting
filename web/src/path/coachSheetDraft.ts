// Answer sheets saved in this browser, next to the old drafts (coachDraft.ts). One entry per match, opponent, cutoff and
// map pool. An old draft is read only while there is no new entry, and is never written or deleted.
import type { StorageLike } from "../prep/store.ts";
import { exact, fixtureKey, object, readDraft, validFixture, validNotes, type Fixture } from "./coachDraft.ts";
import { copyToOther, formatOf, noteKey, simulate } from "./coachPlan.ts";
import {
  ORDER_IDS, configureSheets, isBlank, orderSettings, planOf, resetSheet, shapeOf, sheetFromPlan, situationKey, startSheets,
  theirTurnsBefore, type Settings, type Shape, type Sheet, type SheetBook,
} from "./coachSheet.ts";

export const SHEET_LIMIT = 500_000;

/** The same list as fixtureKey, under a new name. */
export const sheetKey = (f: Fixture) => "coach-sheets:v1:" + fixtureKey(f).slice("coach-plan:v1:".length);
export const writeSheets = (book: SheetBook, f: Fixture) => JSON.stringify({ version: 1, fixture: sheetKey(f), book });

const inPool = (pool: readonly string[], m: unknown): m is string => typeof m === "string" && pool.includes(m);

/** The maps of a "turn:situation" key, or null when the writer would not write that key for this team. */
function situationAt(key: string, shape: Shape, team: "us" | "them", pool: readonly string[]) {
  const match = /^([0-5]):(.*)$/.exec(key);
  if (!match) return null;
  const turn = Number(match[1]), maps = match[2] ? match[2].split(",") : [];
  return shape.turns[turn].team === team && maps.length === theirTurnsBefore(shape, turn) && maps.every((m) => inPool(pool, m)) &&
    new Set(maps).size === maps.length && situationKey(shape, turn, maps) === key ? maps : null;
}

function validOrder(v: unknown, shape: Shape, pool: readonly string[]) {
  if (!exact(v, "answers rows sides") || !object(v.answers) || !object(v.rows) || !object(v.sides)) return false;
  return Object.entries(v.answers).every(([key, map]) => {
    const theirs = situationAt(key, shape, "us", pool);
    return !!theirs && inPool(pool, map) && !theirs.includes(map);
  }) && Object.entries(v.rows).every(([key, list]) => {
    const theirs = situationAt(key, shape, "them", pool);
    return !!theirs && Array.isArray(list) && list.length > 0 && new Set(list).size === list.length &&
      list.every((m) => inPool(pool, m) && !theirs.includes(m));
  }) && Object.entries(v.sides).every(([key, side]) => {
    const set = Number(key[0]), map = key.slice(2);
    return !!shape.sets[set] && inPool(pool, map) && key === noteKey(set, map) && (side === "Attack" || side === "Defense");
  });
}

function validSheet(v: unknown, pool: readonly string[]): v is Sheet {
  if (!object(v) || (v.first !== "us" && v.first !== "them")) return false;
  const fields = v.format === undefined ? "first notes orders set" :
    v.format === "bo3" || v.format === "bo5" ? "first format notes orders set" :
      v.format === "upper-bo5" && (v.upper === "us" || v.upper === "them") ? "first format notes orders set upper" : null;
  const orders = v.orders;
  if (!fields || !exact(v, fields) || !exact(orders, [...ORDER_IDS].sort().join(" ")) ||
      !ORDER_IDS.every((id) => validOrder(orders[id], shapeOf(orderSettings(id)), pool)) || !validNotes(v.notes, pool, false)) return false;
  const sheet = v as unknown as Sheet, set = v.set;
  // A later set is open only on a complete line: that is the only place the pages can choose one.
  return typeof set === "number" && Number.isInteger(set) && set >= 0 && set < (formatOf(sheet as Settings) === "bo3" ? 3 : 5) &&
    (set === 0 || simulate(planOf(sheet, pool), pool).done);
}

function parse(raw: string, f: Fixture): SheetBook | null {
  if (!validFixture(f)) return null;
  try {
    const data: unknown = JSON.parse(raw);
    // Only the writer's own text: no other spacing and no field twice.
    if (JSON.stringify(data) !== raw || !exact(data, "book fixture version") || data.version !== 1 || data.fixture !== sheetKey(f)) return null;
    const b = data.book;
    if (!exact(b, "A B active") || (b.active !== "A" && b.active !== "B") || !validSheet(b.A, f.pool) || !validSheet(b.B, f.pool)) return null;
    return { active: b.active, A: b.A, B: b.B };
  } catch {
    return null;
  }
}
export const readSheets = (raw: string, f: Fixture) => raw.length > SHEET_LIMIT ? null : parse(raw, f);

/** Nothing worth an entry: an empty plan of Team A us and Bo3. */
const bare = (sheet: Sheet) => isBlank(sheet) && sheet.first === "us" && formatOf(sheet) === "bo3";

interface Snapshot {
  book: SheetBook;
  status: string;
  revision: number;
}
/** What storage held. The old entry counts only while there is no new one. */
interface Stored {
  own: string | null;
  old: string | null;
}
const unsaved = "Not saved · In memory only";

// No effect writes. Each explicit edit compares what was read under a per-fixture lock, the one of the old code, so an old
// tab and a new one cannot write at once. A storage event always reads current storage, never event.newValue.
export function createSheetDraft(f: Fixture, storage: StorageLike | null, locks?: LockManager) {
  const key = sheetKey(f), oldKey = fixtureKey(f);
  const listeners = new Set<() => void>();
  let seen: Stored | undefined;
  let readable = false;
  let state: Snapshot = { book: startSheets(), status: "Draft unavailable", revision: 0 };
  function publish(book: SheetBook, status: string, revision = state.revision) {
    state = { book, status, revision };
    listeners.forEach((notify) => notify());
  }
  function stored(from: StorageLike): Stored {
    const own = from.getItem(key);
    return { own, old: own === null ? from.getItem(oldKey) : null };
  }
  function load({ own, old }: Stored): SheetBook | null {
    if (own !== null) return readSheets(own, f);
    if (old === null) return startSheets();
    const draft = readDraft(old, f);
    return draft && { active: draft.active, A: sheetFromPlan(draft.A, f.pool), B: sheetFromPlan(draft.B, f.pool) };
  }
  function refresh() {
    if (!validFixture(f)) return;
    try {
      if (!storage) throw new Error();
      const now = stored(storage);
      if (seen && now.own === seen.own && now.old === seen.old) return;
      const book = load(now);
      const cleared = now.own === null && now.old === null;
      const lostEdit = state.status === "Saving…" || state.status === unsaved;
      const remote = cleared ? "Another tab cleared the draft" : "Another tab changed the draft";
      const status = !book ? "Invalid draft · Not saved" :
        seen && lostEdit ? remote + " · Edit not saved" :
        seen && cleared ? remote :
        now.own === null ? "Autosave · This browser" : "Saved · This browser";
      seen = now;
      readable = !!book;
      publish(book ?? startSheets(), status, state.revision + 1);
    } catch {
      publish(state.book, unsaved);
    }
  }
  refresh();
  function save(book: SheetBook) {
    const revision = state.revision;
    const raw = writeSheets(book, f);
    if (!parse(raw, f)) return;
    if (raw.length > SHEET_LIMIT) return publish(book, unsaved);
    publish(book, "Saving…");
    function failed() {
      if (state.book === book) publish(book, unsaved);
    }
    function write() {
      if (state.book !== book || revision !== state.revision) return;
      try {
        if (!storage || !seen || !readable) return failed();
        const now = stored(storage);
        if (now.own !== seen.own || now.old !== seen.old) return refresh();
        // With an old draft there an empty entry stays, or the old plan would come back.
        if (bare(book.A) && bare(book.B) && storage.getItem(oldKey) === null) {
          storage.removeItem(key);
          seen = { own: null, old: null };
        } else {
          storage.setItem(key, raw);
          seen = { own: raw, old: null };
        }
        publish(book, seen.own === null ? "Autosave · This browser" : "Saved · This browser");
      } catch {
        failed();
      }
    }
    if (locks) void locks.request(oldKey, write).catch(failed);
    else write();
  }
  /** The open plan with another sheet; every change of the veto goes back to the first set. */
  const put = (sheet: Sheet) => save({ ...state.book, [state.book.active]: sheet });
  return {
    key, oldKey, save, refresh, snapshot: () => state,
    /** One press on Map veto: answers, rows and sides of the open plan. */
    press(change: (sheet: Sheet) => Sheet) {
      const before = state.book[state.book.active], after = change(before);
      if (after !== before) put({ ...after, set: 0 });
    },
    configure(patch: Partial<Settings>) {
      const next = configureSheets(state.book, patch);
      if (next !== state.book) save(next);
    },
    reset() { put(resetSheet(state.book[state.book.active])); },
    copy() { save(copyToOther(state.book)); },
    /** A storage event of either key; null means all of storage was cleared. */
    heard(changed: string | null) {
      if (changed === null || changed === key || changed === oldKey) refresh();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}
