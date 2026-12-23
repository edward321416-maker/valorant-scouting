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
//  - A note is for ONE Cloud9 player (forPlayer). Approval needs it, the fingerprint covers it, edit() of it revokes
//    approval, and a player view returns only that player's notes.
//  - At most MAX_PER_PLAYER_MAP approved reminders per Cloud9 player, opponent team and map: approving a fourth throws.
//  - Player views need an explicit opponent team and player, never mix teams, and are built from a strict allowlist.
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
  /** 0-3: the timed windows after the barrier drops; 4: before the round (the setup window). */
  setupWindowIndex: number | null;
  /** Where the opponent player stood on the minimap (0..1 ratios), not where the ability landed. */
  spot: { u: number; v: number } | null;
}

/**
 * The one scene of a broadcast the coach picked for the player: which round of which match, and where it is in the
 * video. Part of what the coach approves. `start` is the second of the video at which the clip starts.
 */
export interface NoteScene {
  series: string;
  game: number;
  round: number;
  opponent: string;
  /** When that map was played (ISO 8601 UTC), for "round 4 vs MIBR, Aug 8". */
  date: string;
  video: string;
  start: number;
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
  /** The Cloud9 player this reminder is for. May be blank in a draft; approval needs it. */
  forPlayer: string;
  status: NoteStatus;
  approvedBy: string | null;
  approvedAt: string | null; // ISO 8601 UTC, injected by the caller
  /** Fingerprint of the content at approval time. */
  approvedFingerprint: string | null;
  /** The scene for the player. Absent (older notes) and null both mean none. */
  scene?: NoteScene | null;
}

/** What a player may see. Built field by field; nothing else is ever copied. Unknown details stay null. */
export interface PlayerReminder {
  id: string;
  opponentTeamId: string;
  forPlayer: string;
  map: string;
  side: Side;
  text: string;
  drill: string | null;
  /** Whose habit it is (the opponent player), and what and where, so the player can picture it. */
  opponentPlayer: string;
  agent: string | null;
  ability: string;
  area: string | null;
  windowIndex: number | null;
  spot: { u: number; v: number } | null;
  /** The scene the coach picked, only when there is one: the video, where the clip starts, the round and the opponent. */
  scene?: PlayerScene;
}

export interface PlayerScene {
  video: string;
  start: number;
  round: number;
  opponent: string;
}

export interface PlayerViewContext {
  opponentTeamId: string;
  forPlayer: string;
}

type EditableKey = "coachText" | "scrimDrill" | "reminderText" | "evidenceSummary" | "evidence" | "forPlayer" | "scene";
export type NotePatch = Partial<Pick<CoachNote, EditableKey>>;
const EDITABLE: readonly EditableKey[] = ["coachText", "scrimDrill", "reminderText", "evidenceSummary", "evidence", "forPlayer", "scene"];
/** Four timed windows (as in the aggregates) plus the window before the round, index 4. */
const WINDOW_COUNT = 5;
export const MAX_PER_PLAYER_MAP = 3;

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
  if (v.spot !== null) {
    const sp = v.spot;
    const ratio = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;
    if (!isPlainObject(sp) || !ratio(sp.u) || !ratio(sp.v)) return "evidence.spot is not a point on the minimap";
  }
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

export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SCENE_KEYS = ["date", "game", "opponent", "round", "series", "start", "video"];

/** Returns why a scene is malformed, or null when it is fine (or absent). */
export function sceneProblem(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (!isPlainObject(v)) return "scene must be an object or null";
  const keys = Object.keys(v).sort();
  if (keys.length !== SCENE_KEYS.length || keys.some((k, i) => k !== SCENE_KEYS[i])) return "scene has unknown or missing fields";
  if (blank(v.series) || (v.series as string).length > 40) return "scene.series is not an id";
  if (!(Number.isInteger(v.game) && (v.game as number) >= 1 && (v.game as number) <= 9)) return "scene.game is not a map number";
  if (!(Number.isInteger(v.round) && (v.round as number) >= 1 && (v.round as number) <= 60)) return "scene.round is not a round";
  if (blank(v.opponent) || (v.opponent as string).length > 60) return "scene.opponent is blank";
  if (!isIsoUtc(v.date)) return "scene.date is not an ISO UTC time";
  if (typeof v.video !== "string" || !VIDEO_ID.test(v.video)) return "scene.video is not a YouTube video id";
  if (!(typeof v.start === "number" && Number.isFinite(v.start) && v.start >= 0 && v.start <= 86_400)) return "scene.start is not a second of the video";
  return null;
}

/** Returns why the note's required fields are unusable, or null. */
export function noteProblem(n: CoachNote): string | null {
  for (const k of ["id", "opponentTeamId", "map", "playerName", "ability"] as const) if (blank(n[k])) return `${k} is empty`;
  if (!isSide(n.side)) return "side is not attack or defense";
  for (const k of ["coachText", "reminderText", "evidenceSummary", "forPlayer"] as const) if (typeof n[k] !== "string") return `${k} is not text`;
  if (n.scrimDrill !== null && typeof n.scrimDrill !== "string") return "scrimDrill is not text or null";
  const sp = sceneProblem(n.scene);
  if (sp) return sp;
  return evidenceProblem(n.evidence, n);
}

/** Canonical form of VALID evidence (explicit field order, null kept distinct). Never called on unvalidated data. */
function canonEvidence(e: NoteEvidence | null): unknown[] | null {
  return e === null
    ? null
    : [
        e.teamId, e.map, e.playerName, e.ability, e.playerId, e.agent, e.slot, e.side, e.totalCasts, e.roundsWithCast, e.eligibleRounds,
        e.setupRoundsMatching, e.setupArea, e.setupWindowIndex, e.spot === null ? null : [e.spot.u, e.spot.v],
      ];
}

const canonScene = (s: NoteScene) => [s.series, s.game, s.round, s.opponent, s.date, s.video, s.start];

/** A note without a scene keeps the fingerprint it had before scenes existed, so notes saved then stay approved. */
function fingerprint(n: CoachNote, approvedBy: string | null, approvedAt: string | null): string {
  return JSON.stringify([
    n.id, n.opponentTeamId, n.map, n.side, n.playerName, n.ability, canonEvidence(n.evidence), n.evidenceSummary, n.coachText, n.scrimDrill,
    n.reminderText, n.forPlayer, approvedBy, approvedAt, ...(n.scene ? [canonScene(n.scene)] : []),
  ]);
}

export const sameScene = (a: NoteScene | null | undefined, b: NoteScene | null | undefined) =>
  !a || !b ? !a === !b : JSON.stringify(canonScene(a)) === JSON.stringify(canonScene(b));

/** An empty drill is no drill: null, never "" or blanks. */
export const drillOrNull = (s: string | null | undefined): string | null => (typeof s === "string" && s.trim() !== "" ? s : null);

export function newDraft(
  input: Omit<CoachNote, "status" | "approvedBy" | "approvedAt" | "approvedFingerprint">,
): CoachNote {
  const { scene, ...rest } = input;
  const note: CoachNote = { ...rest, scrimDrill: typeof input.scrimDrill === "string" ? drillOrNull(input.scrimDrill) : input.scrimDrill, status: "draft", approvedBy: null, approvedAt: null, approvedFingerprint: null };
  if (scene) note.scene = { ...scene };
  const problem = noteProblem(note);
  if (problem) throw new Error(`invalid note: ${problem}`);
  return note;
}

/** True when the note may reach a player: approved, valid, and unchanged since approval. */
export function isLive(n: CoachNote): boolean {
  return (
    n.status === "approved" && noteProblem(n) === null && !blank(n.approvedBy) && isIsoUtc(n.approvedAt) && !blank(n.reminderText) &&
    !blank(n.forPlayer) && n.approvedFingerprint === fingerprint(n, n.approvedBy, n.approvedAt)
  );
}

const mapName = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);

/**
 * Approve a draft. `others` are the notes already kept (any status); the live approvals among them count toward
 * the limit of MAX_PER_PLAYER_MAP per Cloud9 player, opponent team and map. A note never counts against itself.
 */
export function approve(note: CoachNote, reviewer: string, nowIso: string, others: readonly CoachNote[] = []): CoachNote {
  if (note.status !== "draft") throw new Error(`only a draft can be approved (this note is ${note.status}); reopen it first`);
  if (note.approvedBy !== null || note.approvedAt !== null || note.approvedFingerprint !== null) {
    throw new Error("draft still carries approval fields; reopen it first");
  }
  const problem = noteProblem(note);
  if (problem) throw new Error(`invalid note: ${problem}`);
  if (blank(reviewer)) throw new Error("approval needs a reviewer name");
  if (blank(note.reminderText)) throw new Error("Write the reminder line before approving.");
  if (blank(note.forPlayer)) throw new Error("Choose the Cloud9 player this reminder is for.");
  const taken = others.filter(
    (o) => o.id !== note.id && o.opponentTeamId === note.opponentTeamId && o.map === note.map && o.forPlayer === note.forPlayer.trim() && isLive(o),
  ).length;
  if (taken >= MAX_PER_PLAYER_MAP) {
    throw new Error(`${note.forPlayer.trim()} already has ${MAX_PER_PLAYER_MAP} approved reminders on ${mapName(note.map)}. Withdraw one first.`);
  }
  if (!isIsoUtc(nowIso)) throw new Error("approval needs an ISO 8601 UTC timestamp");
  const by = reviewer.trim();
  const n = { ...note, forPlayer: note.forPlayer.trim() };
  return { ...n, status: "approved", approvedBy: by, approvedAt: nowIso, approvedFingerprint: fingerprint(n, by, nowIso) };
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
    if (key === "scene") {
      const problem = sceneProblem(value);
      if (problem) throw new TypeError(problem);
      const sc = value as NoteScene | null;
      if (!sameScene(sc, note.scene)) {
        if (sc) next.scene = { ...sc };
        else delete next.scene;
        changed = true;
      }
      continue;
    }
    if (key === "scrimDrill") {
      if (value !== null && typeof value !== "string") throw new TypeError("scrimDrill must be text or null");
      const drill = drillOrNull(value as string | null);
      if (drill !== note.scrimDrill) {
        next.scrimDrill = drill;
        changed = true;
      }
      continue;
    }
    if (typeof value !== "string") throw new TypeError(`${key} must be text`);
    type TextKey = "coachText" | "reminderText" | "evidenceSummary" | "forPlayer";
    if (value !== note[key as TextKey]) {
      next[key as TextKey] = value;
      changed = true;
    }
  }
  if (!changed) return note;
  if (note.status === "rejected") throw new Error("a rejected note cannot be edited; reopen it first");
  return reopen(next);
}

/** Notes ONE Cloud9 player may see about ONE opponent team. Throws when either is missing. */
export function playerView(notes: readonly CoachNote[], ctx: PlayerViewContext): PlayerReminder[] {
  if (!ctx || blank(ctx.opponentTeamId)) throw new Error("player view needs an explicit opponent team");
  if (blank(ctx.forPlayer)) throw new Error("player view needs the Cloud9 player");
  const out: PlayerReminder[] = [];
  for (const n of notes) {
    if (n.opponentTeamId !== ctx.opponentTeamId) continue; // never leak another team's notes
    if (n.forPlayer !== ctx.forPlayer) continue; // nor another player's
    if (!isLive(n)) continue; // draft, rejected, invalid, or changed after approval
    const e = n.evidence;
    out.push({
      id: n.id,
      opponentTeamId: n.opponentTeamId,
      forPlayer: n.forPlayer,
      map: n.map,
      side: n.side,
      text: n.reminderText,
      drill: n.scrimDrill,
      opponentPlayer: n.playerName,
      agent: e ? e.agent : null,
      ability: n.ability,
      area: e ? e.setupArea : null,
      windowIndex: e ? e.setupWindowIndex : null,
      spot: e && e.spot ? { u: e.spot.u, v: e.spot.v } : null,
      ...(n.scene ? { scene: { video: n.scene.video, start: n.scene.start, round: n.scene.round, opponent: n.scene.opponent } } : {}),
    });
  }
  return out;
}
