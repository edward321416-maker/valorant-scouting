// Coach approval state for player reminders. Pure and in-memory: no storage, no network.
// Where this state is persisted is an open decision, so nothing is written anywhere.
//
// Rules this module enforces:
//  - Notes need non-empty IDs, map and player, a real side, and well-formed evidence (checked at creation,
//    edit, approval and player projection). Invalid data is rejected, never serialised and compared.
//  - Approval needs a non-blank reviewer, non-blank reminder text and a real ISO 8601 UTC timestamp, and only
//    a DRAFT can be approved: a rejected or already approved note must be reopened explicitly first.
//  - A note's team, map, player, side and ability must equal those of its evidence.
//  - A rejected note stays rejected: edit() refuses it; only reopen() returns it to draft.
//  - Approval is bound to a fingerprint of EVERYTHING the coach saw plus who approved and when: public
//    wording, drill, private note, evidence, target, reviewer and time. Changing any of it through edit() revokes approval; changing it any other way
//    (object spread, mutation) makes the fingerprint stale, so the note never reaches a player.
//  - Player views need an explicit opponent team, never mix teams, and are built from a strict allowlist.
import type { Side } from "../types";

export type NoteStatus = "draft" | "approved" | "rejected";

/** Primitive copy of the evidence a note rests on. Counts may be null (unknown); never fill unknowns with 0. */
export interface NoteEvidence {
  /** Identity of what the evidence is about. Must equal the note's own team, map, player, side and ability. */
  teamId: string;
  map: string;
  playerName: string;
  ability: string;
  playerId: string;
  agent: string;
  slot: string;
  side: Side;
  totalCasts: number | null;
  roundsWithCast: number | null;
  eligibleRounds: number | null;
  setupRoundsMatching: number | null;
  setupArea: string | null;
  setupWindowIndex: number | null;
}

/** Coach-only material. Must never reach a player view. */
export interface CoachNote {
  id: string;
  opponentTeamId: string;
  map: string;
  side: Side;
  playerName: string; // the opponent player
  ability: string; // display name of the ability the note is about
  evidence: NoteEvidence | null;
  evidenceSummary: string; // e.g. "14 of 20 eligible rounds, 493 casts"
  coachText: string; // private coach commentary
  scrimDrill: string | null;
  /** Wording shown to C9 players once approved. */
  reminderText: string;
  status: NoteStatus;
  approvedBy: string | null;
  approvedAt: string | null; // ISO 8601 UTC, injected by the caller
  /** Fingerprint of the content at approval time. */
  approvedFingerprint: string | null;
}

/** What a player may see. Built field by field; nothing else is ever copied. */
export interface PlayerReminder {
  id: string;
  opponentTeamId: string;
  map: string;
  side: Side;
  text: string;
  drill: string | null;
}

export interface PlayerViewContext {
  opponentTeamId: string;
}

type EditableKey = "coachText" | "scrimDrill" | "reminderText" | "evidenceSummary" | "evidence";
export type NotePatch = Partial<Pick<CoachNote, EditableKey>>;
const EDITABLE: readonly EditableKey[] = ["coachText", "scrimDrill", "reminderText", "evidenceSummary", "evidence"];
const WINDOW_COUNT = 4; // same four windows as the aggregates

const blank = (s: unknown): boolean => typeof s !== "string" || s.trim() === "";
const isSide = (v: unknown): v is Side => v === "attack" || v === "defense";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** True for a real calendar instant written as YYYY-MM-DDTHH:MM:SS[.fff]Z. */
export function isIsoUtc(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/.exec(s);
  if (!m) return false;
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
  return (
    t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d &&
    t.getUTCHours() === h && t.getUTCMinutes() === mi && t.getUTCSeconds() === sec
  );
}

/** Identity a note claims; its evidence must say the same. */
interface NoteIdentity {
  opponentTeamId: string;
  map: string;
  side: Side;
  playerName: string;
  ability: string;
}

/** Returns why the evidence is malformed (or does not belong to the note), or null when it is fine. */
export function evidenceProblem(v: unknown, who?: NoteIdentity): string | null {
  if (v === null) return null;
  if (!isPlainObject(v)) return "evidence must be an object or null";
  for (const k of ["teamId", "map", "playerName", "ability", "playerId", "agent", "slot"] as const) if (blank(v[k])) return `evidence.${k} is blank`;
  if (who) {
    if (v.teamId !== who.opponentTeamId) return "evidence is about another team";
    if (v.map !== who.map) return "evidence is about another map";
    if (v.playerName !== who.playerName) return "evidence is about another player";
    if (v.side !== who.side) return "evidence is about another side";
    if (v.ability !== who.ability) return "evidence is about another ability";
  }
  if (!isSide(v.side)) return "evidence.side is not attack or defense";
  for (const k of ["totalCasts", "roundsWithCast", "eligibleRounds", "setupRoundsMatching"] as const) {
    if (v[k] !== null && !isCount(v[k])) return `evidence.${k} is not a valid count`;
  }
  if (v.setupArea !== null && blank(v.setupArea)) return "evidence.setupArea is blank";
  if (v.setupWindowIndex !== null && !(Number.isInteger(v.setupWindowIndex) && (v.setupWindowIndex as number) >= 0 && (v.setupWindowIndex as number) < WINDOW_COUNT)) {
    return "evidence.setupWindowIndex is not a window";
  }
  const { totalCasts: casts, roundsWithCast: rounds, eligibleRounds: elig, setupRoundsMatching: setup } = v as Record<string, number | null>;
  if (casts !== null && rounds !== null && rounds > casts) return "cast rounds exceed casts";
  if (rounds !== null && elig !== null && rounds > elig) return "cast rounds exceed eligible rounds";
  if (setup !== null) {
    if (elig === null || elig <= 0) return "a setup count needs a positive eligible-round count";
    if (setup > elig) return "setup rounds exceed eligible rounds";
    if (rounds !== null && setup > rounds) return "setup rounds exceed cast rounds";
  }
  return null;
}

/** Returns why the note's required fields are unusable, or null. */
function noteProblem(n: CoachNote): string | null {
  for (const k of ["id", "opponentTeamId", "map", "playerName", "ability"] as const) if (blank(n[k])) return `${k} is empty`;
  if (!isSide(n.side)) return "side is not attack or defense";
  for (const k of ["coachText", "reminderText", "evidenceSummary"] as const) if (typeof n[k] !== "string") return `${k} is not text`;
  if (n.scrimDrill !== null && typeof n.scrimDrill !== "string") return "scrimDrill is not text or null";
  return evidenceProblem(n.evidence, n);
}

/** Canonical form of VALID evidence (explicit field order, null kept distinct). Never called on unvalidated data. */
function canonEvidence(e: NoteEvidence | null): unknown[] | null {
  return e === null
    ? null
    : [e.teamId, e.map, e.playerName, e.ability, e.playerId, e.agent, e.slot, e.side, e.totalCasts, e.roundsWithCast, e.eligibleRounds, e.setupRoundsMatching, e.setupArea, e.setupWindowIndex];
}

function fingerprint(n: CoachNote, approvedBy: string | null, approvedAt: string | null): string {
  return JSON.stringify([
    n.id, n.opponentTeamId, n.map, n.side, n.playerName, n.ability, canonEvidence(n.evidence), n.evidenceSummary, n.coachText, n.scrimDrill,
    n.reminderText, approvedBy, approvedAt,
  ]);
}

export function newDraft(
  input: Omit<CoachNote, "status" | "approvedBy" | "approvedAt" | "approvedFingerprint">,
): CoachNote {
  const note: CoachNote = { ...input, status: "draft", approvedBy: null, approvedAt: null, approvedFingerprint: null };
  const problem = noteProblem(note);
  if (problem) throw new Error(`invalid note: ${problem}`);
  return note;
}

export function approve(note: CoachNote, reviewer: string, nowIso: string): CoachNote {
  if (note.status !== "draft") throw new Error(`only a draft can be approved (this note is ${note.status}); reopen it first`);
  if (note.approvedBy !== null || note.approvedAt !== null || note.approvedFingerprint !== null) {
    throw new Error("draft still carries approval fields; reopen it first");
  }
  const problem = noteProblem(note);
  if (problem) throw new Error(`invalid note: ${problem}`);
  if (blank(reviewer)) throw new Error("approval needs a reviewer name");
  if (blank(note.reminderText)) throw new Error("cannot approve an empty reminder");
  if (!isIsoUtc(nowIso)) throw new Error("approval needs an ISO 8601 UTC timestamp");
  const by = reviewer.trim();
  return { ...note, status: "approved", approvedBy: by, approvedAt: nowIso, approvedFingerprint: fingerprint(note, by, nowIso) };
}

export function reject(note: CoachNote): CoachNote {
  return { ...note, status: "rejected", approvedBy: null, approvedAt: null, approvedFingerprint: null };
}

/** Explicit step back to a draft with no approval, from rejected or approved (including stale approvals). */
export function reopen(note: CoachNote): CoachNote {
  return { ...note, status: "draft", approvedBy: null, approvedAt: null, approvedFingerprint: null };
}

/**
 * Apply a patch. A missing patch, or keys set to undefined, change nothing. Only the editable fields are
 * accepted; any other key (status, approvedBy, ...), an array or a wrongly typed value throws. Any real
 * change revokes approval.
 */
export function edit(note: CoachNote, patch?: NotePatch | null): CoachNote {
  if (patch === undefined || patch === null) return note;
  if (!isPlainObject(patch)) throw new TypeError("patch must be an object");
  const next: CoachNote = { ...note };
  let changed = false;
  for (const key of Object.keys(patch)) {
    if (!(EDITABLE as readonly string[]).includes(key)) throw new Error(`field ${key} cannot be edited`);
    const value = (patch as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (key === "evidence") {
      const problem = evidenceProblem(value, note);
      if (problem) throw new TypeError(problem);
      const ev = value as NoteEvidence | null;
      if (JSON.stringify(canonEvidence(ev)) !== JSON.stringify(canonEvidence(note.evidence))) {
        next.evidence = ev === null ? null : { ...ev };
        changed = true;
      }
      continue;
    }
    if (key === "scrimDrill") {
      if (value !== null && typeof value !== "string") throw new TypeError("scrimDrill must be text or null");
      if (value !== note.scrimDrill) {
        next.scrimDrill = value as string | null;
        changed = true;
      }
      continue;
    }
    if (typeof value !== "string") throw new TypeError(`${key} must be text`);
    if (value !== note[key as "coachText" | "reminderText" | "evidenceSummary"]) {
      next[key as "coachText" | "reminderText" | "evidenceSummary"] = value;
      changed = true;
    }
  }
  if (!changed) return note;
  if (note.status === "rejected") throw new Error("a rejected note cannot be edited; reopen it first");
  return reopen(next);
}

/** Notes a player may see for ONE opponent team. Throws when the opponent context is missing. */
export function playerView(notes: readonly CoachNote[], ctx: PlayerViewContext): PlayerReminder[] {
  if (!ctx || blank(ctx.opponentTeamId)) throw new Error("player view needs an explicit opponent team");
  const out: PlayerReminder[] = [];
  for (const n of notes) {
    if (n.opponentTeamId !== ctx.opponentTeamId) continue; // never leak another team's notes
    if (n.status !== "approved") continue;
    if (noteProblem(n) !== null) continue;
    if (blank(n.approvedBy) || !isIsoUtc(n.approvedAt) || blank(n.reminderText)) continue;
    if (n.approvedFingerprint !== fingerprint(n, n.approvedBy, n.approvedAt)) continue; // content changed after approval
    out.push({
      id: n.id,
      opponentTeamId: n.opponentTeamId,
      map: n.map,
      side: n.side,
      text: n.reminderText,
      drill: n.scrimDrill,
    });
  }
  return out;
}
