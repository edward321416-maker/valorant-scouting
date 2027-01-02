// Answer sheets saved in this browser, next to the old drafts (coachDraft.ts). One entry per match, opponent, cutoff and
// map pool. An old draft is read only while there is no new entry, and is never written or deleted.
import type { StorageLike } from "../prep/store.ts";
import { exact, fixtureKey, object, readDraft, validFixture, validNotes, type Fixture } from "./coachDraft.ts";
import { copyToOther, formatOf, noteKey, simulate, withSettings } from "./coachPlan.ts";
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
  /** The open plan has a step to take back. */
  canUndo: boolean;
}
export const UNDO_LIMIT = 100;
/** One press: the orders before it, the earlier value of each setting it changed, and what it did to the other plan. */
interface Step {
  orders: Sheet["orders"];
  settings?: Partial<Settings>;
  peer?: { from: Settings; to: Settings["format"] };
}
const noSteps = (): Record<"A" | "B", Step[]> => ({ A: [], B: [] });
const settingsOf = ({ first, format, upper }: Sheet): Settings => ({ first, format, upper });
/** Only the settings that differ, as they were before: what the other plan changes is not a press here. */
const changed = (before: Sheet, after: Sheet) => Object.fromEntries(
  (["first", "format", "upper"] as const).filter((k) => before[k] !== after[k]).map((k) => [k, before[k]])) as Partial<Settings>;
/** The sheet with earlier settings put back. A format that was not there is gone again; the upper team follows it. */
function restore(sheet: Sheet, earlier: Partial<Settings>): Sheet {
  const next = withSettings(sheet, earlier);
  if ("format" in earlier && !earlier.format) delete next.format;
  return { ...next, set: 0 };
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
  // Steps live here, not in a page: they outlast going to another page and back, not a reload.
  let steps = noSteps();
  let state: Snapshot = { book: startSheets(), status: "Draft unavailable", revision: 0, canUndo: false };
  function publish(book: SheetBook, status: string, revision = state.revision) {
    state = { book, status, revision, canUndo: steps[book.active].length > 0 };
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
      steps = noSteps(); // another tab's plans: our steps no longer fit them
      publish(book ?? startSheets(), status, state.revision + 1);
    } catch {
      publish(state.book, unsaved);
    }
  }
  refresh();
  /** `log` changes the steps, only for a book that is taken. */
  function save(book: SheetBook, log?: () => void) {
    const revision = state.revision;
    const raw = writeSheets(book, f);
    if (!parse(raw, f)) return;
    log?.();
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
  function remember(key: "A" | "B", step: Step) {
    steps[key] = [...steps[key], step].slice(-UNDO_LIMIT);
  }
  return {
    key, oldKey, refresh, snapshot: () => state,
    /** Everything that is no press: the open plan, Set prep and Brief edits, examples taken out. */
    save: (book: SheetBook) => save(book),
    /** One press on Map veto, undone as one: answers, rows and sides of the open plan. */
    press(change: (sheet: Sheet) => Sheet) {
      const { book } = state, before = book[book.active], after = change(before);
      if (after !== before) save({ ...book, [book.active]: { ...after, set: 0 } }, () => remember(book.active, { orders: before.orders }));
    },
    /** Team A, format or upper team: one press; the other plan follows a format while it is empty. `finish` adds what the
     *  page saves with the press on the open plan: the suggested rows of its line (coachSheetView.ts). */
    configure(patch: Partial<Settings>, finish?: (sheet: Sheet) => Sheet) {
      const { book } = state, next = configureSheets(book, patch);
      if (next === book) return;
      const open = book.active, peer = open === "A" ? "B" : "A";
      if (finish && next[open] !== book[open]) next[open] = finish(next[open]);
      const followed = next[peer] === book[peer] ? undefined : { from: settingsOf(book[peer]), to: next[peer].format };
      save(next, () => remember(open, { orders: book[open].orders, settings: changed(book[open], next[open]), peer: followed }));
    },
    undo() {
      const { book } = state, open = book.active, peer = open === "A" ? "B" : "A";
      const step = steps[open].at(-1);
      if (!step) return;
      const mine = { ...book[open], orders: step.orders, set: 0 };
      const next = { ...book, [open]: step.settings ? restore(mine, step.settings) : mine };
      // The other plan goes back only while it is still empty and still has the format it was given.
      if (step.peer && isBlank(book[peer]) && book[peer].format === step.peer.to)
        next[peer] = restore(book[peer], { format: step.peer.from.format, upper: step.peer.from.upper });
      save(next, () => { steps[open] = steps[open].slice(0, -1); });
    },
    reset() {
      const { book } = state, open = book.active;
      save({ ...book, [open]: resetSheet(book[open]) }, () => { steps[open] = []; });
    },
    /** Copy to the other plan and open it. */
    copy() {
      const next = copyToOther(state.book);
      save(next, () => { steps[next.active] = []; });
    },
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
