import { browserStorage, isObj, type StorageLike } from "../../prep/store.ts";
import { sameWantedFive } from "./counts.ts";
import {
  DAY_MS, hasOnly, makeScrimFile, needsV2, parseScrimFile, readDeletion, readJson, readScrim, readWanted,
  type FileProblem, type ReadProblem, type ReadResult, type ScrimBackup,
} from "./file.ts";
import {
  isOwnScrimId, isScrimMap, validateFive, validateScrimInput,
  type Deletion, type Field, type Five, type Lineup, type Tier, type ScrimSource, type OwnScrims, type Problem, type Scrim, type ScrimMap, type WantedChoice,
} from "./model.ts";

export const SCRIM_STORE_PREFIX = "c9path.our-scrims:";
export const SCRIM_STORE_VERSION = 2;
const scrimKey = (id: string) => SCRIM_STORE_PREFIX + "scrim:" + id;
const deletionKey = (id: string) => SCRIM_STORE_PREFIX + "deleted:" + id;
const wantedKey = (map: ScrimMap) => SCRIM_STORE_PREFIX + "wanted:" + map;
// A display preference must never count as a stored scrim or enter a backup.
export const SOURCE_KEY = "c9path.scrim-source";
const STARTED_KEY = SCRIM_STORE_PREFIX + "started";
const WATCH_DELAY_MS = 30;

export interface UndoScrim {
  readonly scrim: Scrim;
  readonly deletedAt: string;
}

export interface ImportCounts {
  added: number;
  changed: number;
  removed: number;
  leftAlone: number;
  keptDeleted: number;
  wantedChanged: number;
}

export type UnreadableCounts = Readonly<Record<ReadProblem, number>>;

export interface LoadedScrims extends OwnScrims {
  readonly unreadable: UnreadableCounts;
}

export interface ExportedScrims {
  readonly name: string;
  readonly text: string;
  readonly unreadable: UnreadableCounts;
}

export type SaveProblem = "storage" | "unavailable" | "rollback-failed" | "stored-unreadable" | "id" | "missing" |
  "undo-expired" | "changed-elsewhere" | "deleted-elsewhere" | "future-change" | FileProblem;

export type SaveResult<T> =
  | { saved: true; value: T }
  | { saved: false; reason: SaveProblem }
  | { saved: false; reason: "invalid"; problem: Problem<Field> };

interface Options {
  storage: (StorageLike & Pick<Storage, "length" | "key">) | null;
  now?: () => Date;
  newId?: () => string;
}

type Entry =
  | { kind: "scrim"; value: Scrim }
  | { kind: "deleted"; value: Deletion }
  | { kind: "wanted"; map: ScrimMap; value: WantedChoice }
  | { kind: "started" };
type Stored = ReadResult<Entry, ReadProblem>;
type Edit = { key: string; before: string | null; after: string | null };

const broken = { ok: false, reason: "broken" } as const;
const unavailable = { ok: false, reason: "unavailable" } as const;
const failed = <R extends SaveProblem>(reason: R) => ({ saved: false as const, reason });
const saved = <T>(value: T) => ({ saved: true as const, value });
const rejected = (problem: Problem<Field>) => ({ saved: false as const, reason: "invalid" as const, problem });

function decode(key: string, raw: string): Stored {
  const row = readJson(raw);
  if (!isObj(row)) return broken;
  if (typeof row.version === "number" && row.version > SCRIM_STORE_VERSION) return { ok: false, reason: "newer" };
  if ((row.version !== 1 && row.version !== SCRIM_STORE_VERSION) || !hasOnly(row, ["version", "value"])) return broken;
  const [kind, suffix] = key.slice(SCRIM_STORE_PREFIX.length).split(":", 2);
  switch (kind) {
    case "scrim": {
      const value = readScrim(row.value);
      return value && scrimKey(value.id) === key ? { ok: true, value: { kind, value } } : broken;
    }
    case "deleted": {
      const value = readDeletion(row.value);
      return value && deletionKey(value.id) === key ? { ok: true, value: { kind, value } } : broken;
    }
    case "wanted": {
      const value = readWanted(row.value);
      return value && isScrimMap(suffix) && wantedKey(suffix) === key ? { ok: true, value: { kind, map: suffix, value } } : broken;
    }
    case "started":
      return key === STARTED_KEY && row.value === true ? { ok: true, value: { kind } } : broken;
    default:
      return broken;
  }
}

const encode = (value: unknown) => JSON.stringify({ version: needsV2(value) ? SCRIM_STORE_VERSION : 1, value });
const later = (first: string, second: string) => Date.parse(first) > Date.parse(second);
const deletionWins = (deletion: Deletion, scrim: Scrim) => !later(scrim.changedAt, deletion.deletedAt);

function nextTime(now: Date, previous?: string): string {
  const current = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const next = new Date(previous ? Math.max(current, Date.parse(previous) + 1) : current);
  return Number.isFinite(next.getTime()) ? next.toISOString() : new Date(current).toISOString();
}

function freshId(): string {
  // getRandomValues is also available on non-secure origins.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createScrimStore({ storage, now = () => new Date(), newId = freshId }: Options) {
  function snapshot(): ReadResult<{ book: ScrimBackup; started: boolean; unreadable: LoadedScrims["unreadable"] }, "unavailable"> {
    if (!storage) return unavailable;
    const scrims = new Map<string, Scrim>();
    const deleted = new Map<string, Deletion>();
    const wanted: Partial<Record<ScrimMap, WantedChoice>> = {};
    const unreadable = { broken: 0, newer: 0 };
    let started = false;
    try {
      const keys = new Set<string>();
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.startsWith(SCRIM_STORE_PREFIX)) keys.add(key);
      }
      for (const key of keys) {
        const raw = storage.getItem(key);
        if (raw === null) continue;
        started = true;
        const entry = decode(key, raw);
        if (!entry.ok) {
          unreadable[entry.reason]++;
          continue;
        }
        const row = entry.value;
        if (row.kind === "scrim") scrims.set(row.value.id, row.value);
        if (row.kind === "deleted") deleted.set(row.value.id, row.value);
        if (row.kind === "wanted") wanted[row.map] = row.value;
      }
    } catch {
      return unavailable;
    }
    for (const [id, deletion] of deleted) {
      const scrim = scrims.get(id);
      if (!scrim) continue;
      if (deletionWins(deletion, scrim)) scrims.delete(id);
      else deleted.delete(id);
    }
    return { ok: true, value: { book: { scrims: [...scrims.values()], wanted, deleted: [...deleted.values()] }, started, unreadable } };
  }

  function load(): ReadResult<LoadedScrims, "unavailable"> {
    const result = snapshot();
    if (!result.ok) return result;
    const { book, started, unreadable } = result.value;
    const wanted = Object.fromEntries(Object.entries(book.wanted).map(([map, choice]) => [map, choice.five]));
    try {
      const source = storage?.getItem(SOURCE_KEY);
      const showing = source === "example" || source === "ours" ? source : undefined;
      return { ok: true, value: { scrims: book.scrims, wanted, choices: book.wanted, started, unreadable, showing } };
    } catch {
      return unavailable;
    }
  }

  function show(source: ScrimSource): SaveResult<null> {
    if (!storage) return failed("unavailable");
    try {
      return apply([{ key: SOURCE_KEY, before: storage.getItem(SOURCE_KEY), after: source }], null);
    } catch {
      return failed("unavailable");
    }
  }

  function readKeys(keys: readonly string[]): ReadResult<Map<string, { raw: string; entry: Entry }>, "unavailable" | "stored-unreadable"> {
    if (!storage) return unavailable;
    const rows = new Map<string, { raw: string; entry: Entry }>();
    try {
      for (const key of keys) {
        const raw = storage.getItem(key);
        if (raw === null) continue;
        const entry = decode(key, raw);
        if (!entry.ok) return { ok: false, reason: "stored-unreadable" };
        rows.set(key, { raw, entry: entry.value });
      }
    } catch {
      return unavailable;
    }
    return { ok: true, value: rows };
  }

  function commit<T>(edits: readonly Edit[], value: T): SaveResult<T> {
    if (!storage) return failed("unavailable");
    try {
      // Without a preference, any own record already selects ours via started.
      const before = storage.getItem(SOURCE_KEY);
      const select = before === "example" ? [{ key: SOURCE_KEY, before, after: "ours" }] : [];
      return apply([...edits, ...select], value);
    } catch {
      return failed("unavailable");
    }
  }

  function apply<T>(edits: readonly Edit[], value: T): SaveResult<T> {
    const target = storage;
    if (!target) return failed("unavailable");
    // Write each new winner before removing its old counterpart. If interrupted,
    // a reader can resolve any remaining pair by time (a deletion wins ties).
    const applied: Edit[] = [];
    const put = (key: string, raw: string | null) => {
      if (raw === null) target.removeItem(key);
      else target.setItem(key, raw);
    };
    const rollback = (reason: "changed-elsewhere" | "unavailable" | "storage") => {
      let restored = true;
      for (const edit of applied.reverse()) {
        try {
          // Do not undo a different value written in the meantime by another tab.
          if (target.getItem(edit.key) === edit.after) put(edit.key, edit.before);
        } catch {
          restored = false;
        }
      }
      return failed(restored ? reason : "rollback-failed");
    };
    for (const edit of edits) {
      if (edit.before === edit.after) continue;
      try {
        // Two saves of the same record in two tabs within ~10 ms can still lose
        // one (measured in real Chrome); localStorage cannot close this gap.
        if (target.getItem(edit.key) !== edit.before) return rollback("changed-elsewhere");
      } catch {
        return rollback("unavailable");
      }
      try {
        put(edit.key, edit.after);
        applied.push(edit);
      } catch {
        return rollback("storage");
      }
    }
    return saved(value);
  }

  const change = (key: string, rows: Map<string, { raw: string }>, after: string | null): Edit =>
    ({ key, before: rows.get(key)?.raw ?? null, after });

  function addScrim(input: unknown): SaveResult<Scrim> {
    const checked = validateScrimInput(input, now());
    if (!checked.ok) return rejected(checked.problem);
    let id: string;
    try { id = newId(); } catch { return failed("id"); }
    if (!isOwnScrimId(id)) return failed("id");
    const key = scrimKey(id);
    const rows = readKeys([key, deletionKey(id)]);
    if (!rows.ok) return failed(rows.reason);
    if (rows.value.size > 0) return failed("id");
    const scrim = { ...checked.value, id, changedAt: nextTime(now()) };
    return commit([change(key, rows.value, encode(scrim))], scrim);
  }

  function readPair(id: string) {
    const key = scrimKey(id);
    const removedKey = deletionKey(id);
    const rows = readKeys([key, removedKey]);
    if (!rows.ok) return rows;
    const live = rows.value.get(key)?.entry;
    const removed = rows.value.get(removedKey)?.entry;
    const scrim = live?.kind === "scrim" ? live.value : null;
    const deletion = removed?.kind === "deleted" ? removed.value : null;
    return {
      ok: true as const, value: {
        rows: rows.value, key, removedKey,
        scrim: scrim && (!deletion || !deletionWins(deletion, scrim)) ? scrim : null,
        deletion: deletion && (!scrim || deletionWins(deletion, scrim)) ? deletion : null,
      },
    };
  }

  function updateScrim(id: string, input: unknown, seenChangedAt: string): SaveResult<Scrim> {
    const checked = validateScrimInput(input, now());
    if (!checked.ok) return rejected(checked.problem);
    const pair = readPair(id);
    if (!pair.ok) return failed(pair.reason);
    const { rows, key, scrim } = pair.value;
    if (!scrim) return failed("deleted-elsewhere");
    if (scrim.changedAt !== seenChangedAt) return failed("changed-elsewhere");
    const updated = { ...checked.value, id, changedAt: nextTime(now(), scrim.changedAt) };
    return commit([change(key, rows, encode(updated))], updated);
  }

  function deleteScrim(id: string): SaveResult<UndoScrim> {
    const pair = readPair(id);
    if (!pair.ok) return failed(pair.reason);
    const { rows, key, removedKey, scrim } = pair.value;
    if (!scrim) return failed("missing");
    const deletedAt = nextTime(now(), scrim.changedAt);
    return commit([change(removedKey, rows, encode({ id, deletedAt })), change(key, rows, null)], { scrim, deletedAt });
  }

  function undoDelete(undo: UndoScrim): SaveResult<Scrim> {
    const original = readScrim(undo.scrim);
    if (!original) return failed("broken");
    const pair = readPair(original.id);
    if (!pair.ok) return failed(pair.reason);
    const { rows, key, removedKey, deletion } = pair.value;
    if (!deletion || deletion.deletedAt !== undo.deletedAt) return failed("undo-expired");
    const scrim = { ...original, changedAt: nextTime(now(), deletion.deletedAt) };
    return commit([change(key, rows, encode(scrim)), change(removedKey, rows, null)], scrim);
  }

  function setWantedFive(map: unknown, five: unknown, seen?: Five | null): SaveResult<null> {
    return writeWanted(map, five, "Main", seen);
  }

  function setLineup(map: ScrimMap, tier: Tier, lineup: Lineup | null, seenChangedAt: string | null): SaveResult<null> {
    if ((tier !== "Main" && tier !== "Sub") || (lineup !== null && (!isObj(lineup) ||
        !hasOnly(lineup, ["five", "players", "status"]) || !lineup.five))) {
      return rejected({ field: "five", message: "Choose a lineup." });
    }
    return writeWanted(map, lineup === null ? null : lineup.five, tier, undefined, lineup, seenChangedAt);
  }

  function writeWanted(map: unknown, five: unknown, tier: Tier, seen?: Five | null,
    lineup?: Lineup | null, seenChangedAt?: string | null): SaveResult<null> {
    if (!isScrimMap(map)) return rejected({ field: "map", message: "Choose a map." });
    const checked = five === null ? { ok: true as const, value: null } : validateFive(five);
    if (!checked.ok) return rejected(checked.problem);
    const key = wantedKey(map);
    const rows = readKeys([key]);
    if (!rows.ok) return failed(rows.reason);
    const old = rows.value.get(key)?.entry;
    const storedFive = old?.kind === "wanted" ? old.value.five : null;
    if (seen !== undefined && !sameWantedFive(storedFive, seen) && !sameWantedFive(storedFive, checked.value)) {
      return failed("changed-elsewhere");
    }
    const previous = old?.kind === "wanted" ? old.value : undefined;
    if (seenChangedAt !== undefined && (previous?.changedAt ?? null) !== seenChangedAt) return failed("changed-elsewhere");
    const { sub, changedAt, ...main } = previous ?? { five: null };
    const details = lineup === undefined ? main : lineup;
    const next = checked.value;
    const players = details && "players" in details ? details.players : undefined;
    const filtered = next && players && isObj(players)
      ? Object.fromEntries(Object.entries(players).filter(([key]) => next.some(agent => agent === key)))
      : players;
    const updated = next ? { ...details, five: next, ...(filtered !== undefined && { players: filtered }) } : null;
    if (updated && lineup === undefined && !sameWantedFive(storedFive, next)) delete updated.status;
    const choice = readWanted({
      ...(tier === "Main" ? updated ?? { five: null } : main),
      sub: tier === "Sub" ? updated ?? undefined : sub,
      changedAt: nextTime(now(), changedAt),
    });
    if (!choice) return rejected({ field: "five", message: "Check the lineup status and player names." });
    return commit([change(key, rows.value, encode(choice))], null);
  }

  function startEmpty(): SaveResult<null> {
    const current = snapshot();
    if (!current.ok) return failed(current.reason);
    if (current.value.started) return commit([], null);
    const rows = readKeys([STARTED_KEY]);
    if (!rows.ok) return failed(rows.reason);
    return commit([change(STARTED_KEY, rows.value, encode(true))], null);
  }

  function exportFile(): ReadResult<ExportedScrims, "unavailable" | "broken"> {
    const result = snapshot();
    if (!result.ok) return result;
    const file = makeScrimFile(result.value.book, now());
    return file.ok ? { ok: true, value: { ...file.value, unreadable: result.value.unreadable } } : file;
  }

  function importFile(text: string): SaveResult<ImportCounts> {
    const incoming = parseScrimFile(text);
    if (!incoming.ok) return failed(incoming.reason);
    const { scrims, wanted, deleted } = incoming.value;
    const limit = now().getTime() + DAY_MS;
    const choices = Object.entries(wanted) as [ScrimMap, WantedChoice][];
    if (scrims.some((scrim) => Date.parse(scrim.changedAt) > limit) ||
        deleted.some((deletion) => Date.parse(deletion.deletedAt) > limit) ||
        choices.some(([, choice]) => Date.parse(choice.changedAt) > limit)) return failed("future-change");

    const counts: ImportCounts = { added: 0, changed: 0, removed: 0, leftAlone: 0, keptDeleted: 0, wantedChanged: 0 };
    const puts: Edit[] = [];
    const removes: Edit[] = [];
    for (const scrim of scrims) {
      const pair = readPair(scrim.id);
      if (!pair.ok) return failed(pair.reason);
      const { rows, key, removedKey, scrim: old, deletion } = pair.value;
      if (deletion && deletionWins(deletion, scrim)) {
        counts.keptDeleted++;
      } else if (old && !later(scrim.changedAt, old.changedAt)) {
        counts.leftAlone++;
      } else {
        if (old) counts.changed++;
        else counts.added++;
        puts.push(change(key, rows, encode(scrim)));
        removes.push(change(removedKey, rows, null));
      }
    }
    for (const deletion of deleted) {
      const pair = readPair(deletion.id);
      if (!pair.ok) return failed(pair.reason);
      const { rows, key, removedKey, scrim, deletion: old } = pair.value;
      if (scrim && !later(deletion.deletedAt, scrim.changedAt)) continue;
      if (old && !later(deletion.deletedAt, old.deletedAt)) continue;
      if (scrim) counts.removed++;
      puts.push(change(removedKey, rows, encode(deletion)));
      removes.push(change(key, rows, null));
    }
    for (const [map, choice] of choices) {
      const key = wantedKey(map);
      const rows = readKeys([key]);
      if (!rows.ok) return failed(rows.reason);
      const old = rows.value.get(key)?.entry;
      if (old?.kind === "wanted" && !later(choice.changedAt, old.value.changedAt)) continue;
      const prevFive = old?.kind === "wanted" ? old.value.five : null;
      const prior = old?.kind === "wanted" ? old.value : undefined;
      const details = (c?: WantedChoice) => JSON.stringify([c?.players, c?.status, c?.sub]);
      if (!sameWantedFive(prevFive, choice.five) || details(prior) !== details(choice)) counts.wantedChanged++;
      puts.push(change(key, rows.value, encode(choice)));
    }
    if (puts.length === 0) {
      const started = startEmpty();
      return started.saved ? saved(counts) : started;
    }
    return commit([...puts, ...removes], counts);
  }

  return { load, show, addScrim, updateScrim, deleteScrim, undoDelete, setWantedFive, setLineup, startEmpty, exportFile, importFile };
}

export function browserScrimStore() {
  return createScrimStore({ storage: browserStorage() });
}

export function watchScrims(changed: () => void, on: EventTarget = window): () => void {
  let pending: ReturnType<typeof setTimeout> | undefined;
  function schedule() {
    clearTimeout(pending);
    pending = setTimeout(changed, WATCH_DELAY_MS);
  }
  const storage = (event: Event) => {
    const { key } = event as StorageEvent;
    if (key === null || key === SOURCE_KEY || key?.startsWith(SCRIM_STORE_PREFIX)) schedule();
  };
  const pageshow = (event: Event) => {
    if ((event as PageTransitionEvent).persisted) schedule();
  };
  on.addEventListener("storage", storage);
  on.addEventListener("pageshow", pageshow);
  return () => {
    clearTimeout(pending);
    on.removeEventListener("storage", storage);
    on.removeEventListener("pageshow", pageshow);
  };
}
