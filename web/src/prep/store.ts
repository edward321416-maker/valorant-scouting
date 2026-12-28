// Coach notes saved in this browser (localStorage): one key per match and opponent, with a version number.
// Everything loaded is untrusted: each note goes through the checks in ../reminders/approval.ts, notes that fail are
// left out and counted, and an approval whose fingerprint does not match counts as not approved. Pure apart from the
// storage passed in, so it can be tested without a browser.
import { MAX_PER_PLAYER_MAP, isIsoUtc, isLive, noteProblem, reopen, type CoachNote } from "../reminders/approval.ts";
import { MAX_JSON_BYTES } from "./link.ts";

export const STORE_VERSION = 1;
const MAX_STORED_CHARS = 2_000_000;
/** A copied-link signature is never longer than the JSON a valid link unpacks to, so this keeps every real one. */
export const MAX_SIG_CHARS = MAX_JSON_BYTES;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const storeKey = (matchId: string, opponentTeamId: string) => `c9prep.notes.v${STORE_VERSION}:${matchId}:${opponentTeamId}`;

/** What is kept: the notes, per Cloud9 player what their last copied link carried, and the notes whose numbers changed. */
export interface Saved {
  notes: Record<string, CoachNote>;
  copied: Record<string, string>;
  /** Ids whose approval was dropped because the habit's numbers changed. Optional: older entries have none. */
  changed?: string[];
  /** Ids whose approval was dropped because a changed recording moved their scene. Optional: older entries have none. */
  moved?: string[];
}

export interface Loaded extends Saved {
  changed: string[];
  moved: string[];
  /** Saved notes that failed the checks and were left out. */
  unreadable: number;
  /** True when the whole saved entry could not be read (bad JSON, wrong version). */
  broken: boolean;
}

/**
 * The browser's localStorage whenever it can be read, or null when it is missing or blocked. Full storage still
 * counts: saved notes must show even when nothing new can be written (see canWrite).
 */
export function browserStorage(): Storage | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    s.getItem("c9prep.probe");
    return s;
  } catch {
    return null;
  }
}

/** True when a write goes through. Decides "not saved"; reading never depends on it. */
export function canWrite(s: StorageLike | null): boolean {
  if (!s) return false;
  const probe = "c9prep.probe";
  try {
    s.setItem(probe, "1");
    s.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Calls `changed` when what is saved under `key` may have changed outside this page: another tab saved or cleared it, or
 * the browser brought this page back as it was (Back), and it heard nothing meanwhile. Returns how to stop.
 */
export function watchSaved(key: string, changed: () => void, on: EventTarget = window): () => void {
  const other = (e: Event) => {
    const k = (e as StorageEvent).key;
    if (k === key || k === null) changed();
  };
  const back = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) changed();
  };
  on.addEventListener("storage", other);
  on.addEventListener("pageshow", back);
  return () => {
    on.removeEventListener("storage", other);
    on.removeEventListener("pageshow", back);
  };
}

const NOTE_KEYS = [
  "ability", "approvedAt", "approvedBy", "approvedFingerprint", "coachText", "evidence", "evidenceSummary", "forPlayer", "id", "map",
  "opponentTeamId", "playerName", "reminderText", "scrimDrill", "side", "status",
].sort();
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown) => v === null || typeof v === "string";

/** A stored note as a CoachNote, or null when it is not one. Approval that does not hold is dropped, not trusted. */
export function readNote(v: unknown, opponentTeamId: string): CoachNote | null {
  if (!isObj(v)) return null;
  // "scene" is optional: notes saved before scenes existed have none and stay valid.
  const keys = Object.keys(v).filter((k) => k !== "scene").sort();
  if (keys.length !== NOTE_KEYS.length || keys.some((k, i) => k !== NOTE_KEYS[i])) return null;
  if (v.status !== "draft" && v.status !== "approved" && v.status !== "rejected") return null;
  if (!strOrNull(v.approvedBy) || !strOrNull(v.approvedFingerprint)) return null;
  if (v.approvedAt !== null && !isIsoUtc(v.approvedAt)) return null;
  const n = v as unknown as CoachNote;
  if (n.opponentTeamId !== opponentTeamId) return null;
  try {
    if (noteProblem(n) !== null) return null;
  } catch {
    return null;
  }
  const { scene, ...rest } = n;
  const copy: CoachNote = { ...rest, evidence: n.evidence === null ? null : { ...n.evidence, spot: n.evidence.spot ? { ...n.evidence.spot } : null } };
  if (scene) copy.scene = { ...scene };
  if (copy.status === "approved" && !isLive(copy)) return reopen(copy);
  if (copy.status !== "approved" && (copy.approvedBy !== null || copy.approvedAt !== null || copy.approvedFingerprint !== null)) return reopen(copy);
  return copy;
}

export function loadSaved(storage: StorageLike | null, key: string, opponentTeamId: string): Loaded {
  const empty: Loaded = { notes: {}, copied: {}, changed: [], moved: [], unreadable: 0, broken: false };
  if (!storage) return empty;
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return empty;
  }
  if (raw === null) return empty;
  let v: unknown;
  try {
    if (raw.length > MAX_STORED_CHARS) throw new Error("too large");
    v = JSON.parse(raw);
  } catch {
    return { ...empty, broken: true };
  }
  if (!isObj(v) || v.version !== STORE_VERSION || !Array.isArray(v.notes)) return { ...empty, broken: true };
  const out: Loaded = { ...empty, notes: {}, copied: {}, changed: [], moved: [] };
  const perPlayerMap = new Map<string, number>();
  for (const item of v.notes) {
    let n = readNote(item, opponentTeamId);
    if (!n || out.notes[n.id]) {
      out.unreadable++;
      continue;
    }
    if (isLive(n)) {
      // More than the limit can only come from tampering: keep the note, but not its approval.
      const k = `${n.forPlayer}|${n.map}`;
      const c = (perPlayerMap.get(k) ?? 0) + 1;
      perPlayerMap.set(k, c);
      if (c > MAX_PER_PLAYER_MAP) n = reopen(n);
    }
    out.notes[n.id] = n;
  }
  if (Array.isArray(v.changed)) {
    for (const id of v.changed) if (typeof id === "string" && id.length <= 200 && out.notes[id] && !out.changed.includes(id)) out.changed.push(id);
  }
  if (Array.isArray(v.moved)) {
    for (const id of v.moved) if (typeof id === "string" && id.length <= 200 && out.notes[id] && !out.moved.includes(id)) out.moved.push(id);
  }
  if (isObj(v.copied)) {
    for (const [p, s] of Object.entries(v.copied)) if (typeof s === "string" && s.length <= MAX_SIG_CHARS && p.length <= 60) out.copied[p] = s;
  }
  return out;
}

/**
 * Writes the notes. Nothing to keep removes the entry instead of writing an empty one. Returns false when storage
 * is missing or refused (for example when it is full).
 */
export function saveSaved(storage: StorageLike | null, key: string, s: Saved): boolean {
  if (!storage) return false;
  if (Object.keys(s.notes).length === 0 && Object.keys(s.copied).length === 0) return clearSaved(storage, key);
  try {
    const changed = (s.changed ?? []).filter((id) => s.notes[id]);
    const moved = (s.moved ?? []).filter((id) => s.notes[id]);
    storage.setItem(
      key,
      JSON.stringify({ version: STORE_VERSION, notes: Object.values(s.notes), copied: s.copied, ...(changed.length ? { changed } : {}), ...(moved.length ? { moved } : {}) }),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearSaved(storage: StorageLike | null, key: string): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
