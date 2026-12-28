
import { watchSaved, type StorageLike } from "../../prep/store.ts";
import { hasOnly, makeScrimFile, parseScrimFile, readBook, readJson, type FileProblem, type ReadProblem, type ReadResult } from "./file.ts";
import {
  EXAMPLE_ID_PREFIX, isChangeTime, isObject, isScrimId, isScrimMap, validateFive, validateScrim, validateScrimInput,
  type Field, type OwnScrims, type Problem, type Scrim,
} from "./model.ts";

export const SCRIM_STORE_KEY = "c9path.our-scrims";
export const SCRIM_STORE_VERSION = 1;

interface Deletion {
  readonly id: string;
  readonly deletedAt: string;
}
interface StoreState extends OwnScrims {
  readonly deleted: readonly Deletion[];
}

export interface UndoScrim {
  readonly scrim: Scrim;
  readonly deletedAt: string;
}

export interface ImportCounts {
  added: number;
  changed: number;
  leftAlone: number;
}

type LoadProblem = ReadProblem | "storage";
type SaveProblem = LoadProblem | "missing" | "undo-expired" | "clock" | "lock" | FileProblem;

export type SaveResult<T> =
  | { saved: true; value: T }
  | { saved: false; reason: SaveProblem }
  | { saved: false; reason: "invalid"; problem: Problem<Field> };

type Mutation<T> = { state: StoreState; value: T } | Extract<SaveResult<T>, { saved: false }>;

interface Options {
  storage: Pick<StorageLike, "getItem" | "setItem"> | null;
  /** Serialize the entire read/modify/write against the same key in every tab. */
  exclusive: (<T>(write: () => T) => Promise<T>) | null;
  now?: () => Date;
  newId?: () => string;
}

function parseStored(raw: string | null): ReadResult<StoreState, ReadProblem> {
  if (raw === null) return { ok: true, value: { scrims: [], wanted: {}, deleted: [], started: false } };
  const value = readJson(raw);
  if (!isObject(value)) return { ok: false, reason: "broken" };
  if (typeof value.version === "number" && value.version > SCRIM_STORE_VERSION) return { ok: false, reason: "newer" };
  if (value.version !== SCRIM_STORE_VERSION || !hasOnly(value, ["version", "started", "scrims", "wanted", "deleted"])
      || typeof value.started !== "boolean" || !Array.isArray(value.deleted)) {
    return { ok: false, reason: "broken" };
  }
  const book = readBook(value.scrims, value.wanted);
  if (!book || (!value.started && (book.scrims.length > 0 || value.deleted.length > 0))) return { ok: false, reason: "broken" };
  const ids = new Set(book.scrims.map((scrim) => scrim.id));
  const deleted: Deletion[] = [];
  for (const entry of value.deleted) {
    if (!isObject(entry) || !hasOnly(entry, ["id", "deletedAt"]) || !isScrimId(entry.id)
        || entry.id.startsWith(EXAMPLE_ID_PREFIX) || !isChangeTime(entry.deletedAt) || ids.has(entry.id)) {
      return { ok: false, reason: "broken" };
    }
    deleted.push({ id: entry.id, deletedAt: entry.deletedAt });
    ids.add(entry.id);
  }
  return { ok: true, value: { ...book, deleted, started: value.started } };
}

function nextTime(now: Date, previous?: string): string | null {
  const next = previous ? Math.max(now.getTime(), Date.parse(previous) + 1) : now.getTime();
  if (!Number.isFinite(next)) return null;
  const time = new Date(next).toISOString();
  return isChangeTime(time) ? time : null;
}

const failed = <R extends SaveProblem>(reason: R) => ({ saved: false as const, reason });
const rejected = (problem: Problem<Field>) => ({ saved: false as const, reason: "invalid" as const, problem });

export function createScrimStore({ storage, exclusive, now = () => new Date(), newId = () => globalThis.crypto.randomUUID() }: Options) {
  function read(): ReadResult<StoreState, LoadProblem> {
    if (!storage) return { ok: false, reason: "storage" };
    try {
      return parseStored(storage.getItem(SCRIM_STORE_KEY));
    } catch {
      return { ok: false, reason: "storage" };
    }
  }

  function load(): ReadResult<OwnScrims, LoadProblem> {
    const result = read();
    if (!result.ok) return result;
    const { scrims, wanted, started } = result.value;
    return { ok: true, value: { scrims, wanted, started } };
  }

  async function write<T>(mutate: (current: StoreState) => Mutation<T>): Promise<SaveResult<T>> {
    if (!storage) return failed("storage");
    if (!exclusive) return failed("lock");
    try {
      return await exclusive(() => {
        const current = read();
        if (!current.ok) return failed(current.reason);
        const result = mutate(current.value);
        if ("saved" in result) return result;
        if (result.state !== current.value) {
          storage.setItem(SCRIM_STORE_KEY, JSON.stringify({ version: SCRIM_STORE_VERSION, ...result.state }));
        }
        return { saved: true, value: result.value };
      });
    } catch {
      return failed("storage");
    }
  }

  async function addScrim(input: unknown): Promise<SaveResult<Scrim>> {
    const checked = validateScrimInput(input);
    if (!checked.ok) return rejected(checked.problem);
    return write((state) => {
      const id = newId();
      const changedAt = nextTime(now());
      if (!changedAt) return failed("clock");
      if (!isScrimId(id) || id.startsWith(EXAMPLE_ID_PREFIX)
          || state.scrims.some((scrim) => scrim.id === id) || state.deleted.some((entry) => entry.id === id)) {
        return rejected({ field: "id", message: "Could not create a unique scrim ID." });
      }
      const scrim = { ...checked.value, id, changedAt };
      return { state: { ...state, scrims: [...state.scrims, scrim], started: true }, value: scrim };
    });
  }

  async function updateScrim(id: string, input: unknown): Promise<SaveResult<Scrim>> {
    const checked = validateScrimInput(input);
    if (!checked.ok) return rejected(checked.problem);
    return write((state) => {
      const previous = state.scrims.find((scrim) => scrim.id === id);
      if (!previous) return failed("missing");
      const changedAt = nextTime(now(), previous.changedAt);
      if (!changedAt) return failed("clock");
      const scrim = { ...checked.value, id, changedAt };
      return { state: { ...state, scrims: state.scrims.map((old) => old.id === id ? scrim : old) }, value: scrim };
    });
  }

  function deleteScrim(id: string): Promise<SaveResult<UndoScrim>> {
    return write((state) => {
      const scrim = state.scrims.find((item) => item.id === id);
      if (!scrim) return failed("missing");
      const deletedAt = nextTime(now(), scrim.changedAt);
      if (!deletedAt) return failed("clock");
      return {
        state: { ...state, scrims: state.scrims.filter((item) => item.id !== id), deleted: [...state.deleted, { id, deletedAt }] },
        value: { scrim, deletedAt },
      };
    });
  }

  async function undoDelete(undo: UndoScrim): Promise<SaveResult<Scrim>> {
    const { deletedAt } = undo;
    const checked = validateScrim(undo.scrim);
    if (!checked.ok) return rejected(checked.problem);
    return write((state) => {
      const { id } = checked.value;
      if (!state.deleted.some((entry) => entry.id === id && entry.deletedAt === deletedAt)) return failed("undo-expired");
      const changedAt = nextTime(now(), deletedAt);
      if (!changedAt) return failed("clock");
      const scrim = { ...checked.value, changedAt };
      return {
        state: { ...state, scrims: [...state.scrims, scrim], deleted: state.deleted.filter((entry) => entry.id !== id) },
        value: scrim,
      };
    });
  }

  async function setWantedFive(map: unknown, five: unknown): Promise<SaveResult<null>> {
    if (!isScrimMap(map)) return rejected({ field: "map", message: "Choose a map." });
    const checked = five === null ? { ok: true as const, value: null } : validateFive(five);
    if (!checked.ok) return rejected(checked.problem);
    return write((state) => ({ state: { ...state, wanted: { ...state.wanted, [map]: checked.value } }, value: null }));
  }

  function startEmpty(): Promise<SaveResult<null>> {
    return write((state) => ({ state: state.started ? state : { ...state, started: true }, value: null }));
  }

  function exportFile() {
    const result = load();
    return result.ok ? makeScrimFile(result.value, now()) : result;
  }

  async function importFile(text: string): Promise<SaveResult<ImportCounts>> {
    const incoming = parseScrimFile(text);
    if (!incoming.ok) return failed(incoming.reason);
    return write((state) => {
      const scrims = new Map(state.scrims.map((scrim) => [scrim.id, scrim]));
      const deleted = new Map(state.deleted.map((entry) => [entry.id, entry]));
      const counts: ImportCounts = { added: 0, changed: 0, leftAlone: 0 };
      for (const scrim of incoming.value.scrims) {
        const old = scrims.get(scrim.id);
        const previousTime = old?.changedAt ?? deleted.get(scrim.id)?.deletedAt;
        if (previousTime && scrim.changedAt <= previousTime) {
          counts.leftAlone++;
          continue;
        }
        if (old) counts.changed++;
        else counts.added++;
        scrims.set(scrim.id, scrim);
        deleted.delete(scrim.id);
      }
      // A backup supplies preferences only for maps it names. A named null clears that map.
      const wanted = { ...state.wanted, ...incoming.value.wanted };
      const next = counts.added || counts.changed || Object.keys(incoming.value.wanted).length
        ? { ...state, wanted, scrims: [...scrims.values()], deleted: [...deleted.values()], started: state.started || scrims.size > 0 }
        : state;
      return { state: next, value: counts };
    });
  }

  return { load, addScrim, updateScrim, deleteScrim, undoDelete, setWantedFive, startEmpty, exportFile, importFile };
}

export function browserScrimStore() {
  let storage: StorageLike | null = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    // Access can be blocked before even reading the key.
  }
  const locks = globalThis.navigator?.locks;
  return createScrimStore({
    storage,
    exclusive: locks ? (write) => locks.request(SCRIM_STORE_KEY, write) : null,
  });
}

export function watchScrims(changed: () => void, on?: EventTarget): () => void {
  return watchSaved(SCRIM_STORE_KEY, changed, on);
}
