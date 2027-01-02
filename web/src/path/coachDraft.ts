import type { StorageLike } from "../prep/store.ts";
import { advance, fresh, playable, startBook, type Book, type Plan } from "./coachPlan.ts";
import { SCRIM_AGENTS } from "./scrims/agents.ts";

export interface Fixture {
  series: string;
  us: string;
  them: string;
  cutoff: number | null;
  pool: readonly string[];
}

// Share the key and the lock with v1 tabs. Only use v1 for books they understand.
const extended = (plan: Plan) => plan.format !== undefined || Object.values(plan.notes ?? {}).some(n => n?.example);
const agents = new Set<string>(SCRIM_AGENTS.map((a) => a.key));
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const exact = (v: unknown, keys: string): v is Record<string, unknown> =>
  object(v) && Object.keys(v).sort().join(" ") === keys && !Object.keys(v).some((k) => k.includes(" "));

function slots(v: unknown) {
  if (!Array.isArray(v) || v.length !== 5) return false;
  const filled = v.filter((a) => a !== null);
  return filled.every((a) => agents.has(a)) && new Set(filled).size === filled.length;
}

function validPlan(v: unknown, pool: readonly string[], legacy: boolean): v is Plan {
  if (!object(v) || (v.first !== "us" && v.first !== "them")) return false;
  let plan: Plan = { ...fresh(), first: v.first };
  if (v.format === undefined && exact(v, "first moves notes set")) {
    // Default Bo3, including the untouched peer in a new book.
  } else if (!legacy && (v.format === "bo3" || v.format === "bo5") && exact(v, "first format moves notes set")) {
    plan.format = v.format;
  } else if (!legacy && exact(v, "first format moves notes set upper") && v.format === "upper-bo5" &&
      (v.upper === "us" || v.upper === "them")) {
    plan.format = v.format;
    plan.upper = v.upper;
  } else return false;
  const sets = !plan.format || plan.format === "bo3" ? 3 : 5;
  if (!Array.isArray(v.moves) || v.moves.length > 6 + sets ||
      typeof v.set !== "number" || !Number.isInteger(v.set) || v.set < 0 || v.set >= sets ||
      (v.set && v.moves.length !== 6 + sets)) return false;
  for (const move of v.moves) {
    const input = exact(move, "map") && typeof move.map === "string" ? { map: move.map } :
      exact(move, "side") && (move.side === "Attack" || move.side === "Defense") ? { side: move.side } as const : null;
    if (!input) return false;
    const next = advance(plan, pool, input);
    if (next === plan) return false;
    plan = next;
  }
  return validNotes(v.notes, pool, legacy);
}

/** Agents and calls per set and map, as the old drafts and the answer sheets both keep them. */
export function validNotes(v: unknown, pool: readonly string[], legacy: boolean): v is Plan["notes"] {
  if (!object(v)) return false;
  // Undo can leave a previous set/map's notes for a later re-pick.
  for (const [key, n] of Object.entries(v)) {
    // After undoing every move a coach may switch back to Bo3, retaining Bo5 notes.
    if (!/^[0-4]:/.test(key) || (legacy && Number(key[0]) > 2) || !pool.includes(key.slice(2))) return false;
    if (!object(n)) return false;
    const { example, ...fields } = n;
    if (example !== undefined) {
      if (legacy || !object(example) || !Object.keys(example).length) return false;
      for (const [tier, flag] of Object.entries(example)) {
        if ((tier !== "Main" && tier !== "Sub") || flag !== true || !Array.isArray(n[tier]) || n[tier].includes(null)) return false;
      }
    }
    if (!exact(fields, "Main Sub attack defense tier") &&
        !(exact(fields, "Main Sub attack defense opponent tier") && slots(n.opponent))) return false;
    if (!slots(n.Main) || !slots(n.Sub) || (n.tier !== "Main" && n.tier !== "Sub") ||
      ![n.attack, n.defense].every((s) => typeof s === "string" && s.length <= 42 && !/[\r\n]/.test(s))) return false;
  }
  return true;
}

export function validFixture(f: Fixture) {
  return [f.series, f.us, f.them].every((s) => typeof s === "string" && s.trim() !== "") &&
    f.us !== f.them && Number.isSafeInteger(f.cutoff) && playable({ status: "known", maps: f.pool }, f.pool);
}

export function fixtureKey(f: Fixture) {
  return "coach-plan:v1:" + JSON.stringify([f.series, f.us, f.them, f.cutoff, [...f.pool].sort()]);
}

export function readDraft(raw: string, f: Fixture): Book | null {
  if (!validFixture(f) || raw.length > 128000) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!exact(data, "book fixture version") || (data.version !== 1 && data.version !== 2) || data.fixture !== fixtureKey(f)) return null;
    const b = data.book;
    if (!exact(b, "A B active") || (b.active !== "A" && b.active !== "B") ||
      !validPlan(b.A, f.pool, data.version === 1) || !validPlan(b.B, f.pool, data.version === 1) ||
      (data.version === 2 && !extended(b.A) && !extended(b.B))) return null;
    return { active: b.active, A: b.A, B: b.B };
  } catch {
    return null;
  }
}

interface Snapshot {
  book: Book;
  status: string;
  revision: number;
}
const unsaved = "Not saved · In memory only";
const empty = (p: Plan) => p.first === "us" && (!p.format || p.format === "bo3") && !p.moves.length && !Object.keys(p.notes).length;

// No effect writes. Each explicit edit compares the exact previously observed value under
// a per-fixture lock. A delayed storage event always reads current storage, never event.newValue.
export function createDraft(f: Fixture, storage: StorageLike | null, locks?: LockManager) {
  const key = fixtureKey(f);
  const listeners = new Set<() => void>();
  let previous: string | null | undefined;
  let state: Snapshot = { book: startBook(), status: "Draft unavailable", revision: 0 };
  function publish(book: Book, status: string, revision = state.revision) {
    state = { book, status, revision };
    listeners.forEach((notify) => notify());
  }
  function refresh() {
    if (!validFixture(f)) return;
    try {
      if (!storage) throw new Error();
      const raw = storage.getItem(key);
      if (raw === previous) return;
      const book = raw === null ? startBook() : readDraft(raw, f);
      const lostEdit = state.status === "Saving…" || state.status === unsaved;
      const remote = raw === null ? "Another tab cleared the draft" : "Another tab changed the draft";
      const status = !book ? "Invalid draft · Not saved" :
        previous !== undefined && lostEdit ? remote + " · Edit not saved" :
        previous !== undefined && raw === null ? remote :
        raw === null ? "Autosave · This browser" : "Saved · This browser";
      previous = raw;
      publish(book ?? startBook(), status, state.revision + 1);
    } catch {
      publish(state.book, unsaved);
    }
  }
  refresh();
  function save(book: Book) {
    const revision = state.revision;
    const version = extended(book.A) || extended(book.B) ? 2 : 1;
    const raw = JSON.stringify({ version, fixture: key, book });
    if (!readDraft(raw, f)) return;
    publish(book, "Saving…");
    function failed() {
      if (state.book === book) publish(book, unsaved);
    }
    function write() {
      if (state.book !== book || revision !== state.revision) return;
      try {
        if (!storage || previous === undefined || (previous !== null && !readDraft(previous, f))) return failed();
        if (storage.getItem(key) !== previous) return refresh();
        if (empty(book.A) && empty(book.B)) {
          storage.removeItem(key);
          previous = null;
        } else {
          storage.setItem(key, raw);
          previous = raw;
        }
        publish(book, previous ? "Saved · This browser" : "Autosave · This browser");
      } catch {
        failed();
      }
    }
    if (locks) void locks.request(key, write).catch(failed);
    else write();
  }
  return {
    key, save, refresh, snapshot: () => state,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}
