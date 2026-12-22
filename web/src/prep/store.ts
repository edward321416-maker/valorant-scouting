// Coach notes saved in this browser (localStorage): one key per match and opponent, with a version number.
// Everything loaded is untrusted: each note goes through the checks in ../reminders/approval.ts, notes that fail are
// left out and counted, and an approval whose fingerprint does not match counts as not approved. Pure apart from the
// storage passed in, so it can be tested without a browser.
import { MAX_PER_PLAYER_MAP, isIsoUtc, isLive, noteProblem, reopen, type CoachNote } from "../reminders/approval.ts";

export const STORE_VERSION = 1;
const MAX_STORED_CHARS = 2_000_000;
const MAX_SIG_CHARS = 20_000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const storeKey = (matchId: string, opponentTeamId: string) => `c9prep.notes.v${STORE_VERSION}:${matchId}:${opponentTeamId}`;

/** What is kept: the notes, and per Cloud9 player what their last copied link carried. */
export interface Saved {
  notes: Record<string, CoachNote>;
  copied: Record<string, string>;
}

export interface Loaded extends Saved {
  /** Saved notes that failed the checks and were left out. */
  unreadable: number;
  /** True when the whole saved entry could not be read (bad JSON, wrong version). */
  broken: boolean;
}

/** The browser's localStorage, or null when it is missing or refuses to work (private mode, blocked, full). */
export function browserStorage(): StorageLike | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = "c9prep.probe";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

const NOTE_KEYS = [
  "ability", "approvedAt", "approvedBy", "approvedFingerprint", "coachText", "evidence", "evidenceSummary", "forPlayer", "id", "map",
  "opponentTeamId", "playerName", "reminderText", "scrimDrill", "side", "status",
].sort();
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown) => v === null || typeof v === "string";

/** A stored note as a CoachNote, or null when it is not one. Approval that does not hold is dropped, not trusted. */
export function readNote(v: unknown, opponentTeamId: string): CoachNote | null {
  if (!isObj(v)) return null;
  const keys = Object.keys(v).sort();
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
  const copy: CoachNote = { ...n, evidence: n.evidence === null ? null : { ...n.evidence, spot: n.evidence.spot ? { ...n.evidence.spot } : null } };
  if (copy.status === "approved" && !isLive(copy)) return reopen(copy);
  if (copy.status !== "approved" && (copy.approvedBy !== null || copy.approvedAt !== null || copy.approvedFingerprint !== null)) return reopen(copy);
  return copy;
}

export function loadSaved(storage: StorageLike | null, key: string, opponentTeamId: string): Loaded {
  const empty: Loaded = { notes: {}, copied: {}, unreadable: 0, broken: false };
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
  const out: Loaded = { ...empty };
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
  if (isObj(v.copied)) {
    for (const [p, s] of Object.entries(v.copied)) if (typeof s === "string" && s.length <= MAX_SIG_CHARS && p.length <= 60) out.copied[p] = s;
  }
  return out;
}

/** Writes the notes. Returns false when storage is missing or refused (for example when it is full). */
export function saveSaved(storage: StorageLike | null, key: string, s: Saved): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify({ version: STORE_VERSION, notes: Object.values(s.notes), copied: s.copied }));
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
