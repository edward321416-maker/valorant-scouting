// Keeps coach notes tied to the habits on the page. Pure, so it can be tested without a browser.
//  - A note is built from the CURRENT habit every time it is approved; only the coach's own words carry over.
//  - On load, saved notes are compared with the current habit list. Same habit, same numbers: kept as saved.
//    Numbers changed: the coach's words stay, the approval goes. Habit gone: kept apart and never sent.
import { approve, drillOrNull, edit, isLive, newDraft, reopen, sameScene, type CoachNote, type NoteEvidence, type NoteScene } from "../reminders/approval.ts";
import type { Side } from "../types.ts";

/** coachText of the example notes that ?example=1 loads. Shown as "Example text" wherever the line appears. */
export const EXAMPLE_MARK = "Example written for the demo, not by a coach.";

/** The parts of a habit (./model.ts Habit) a note rests on. */
export interface HabitLike {
  player: { id: string; name: string };
  agent: string;
  map: string;
  side: Side;
  ability: { key: string; slot: string; name: string };
  area: string;
  window: { index: number };
  rounds_seen: number;
  eligible_rounds: number;
  games: number;
  spot: { u: number; v: number } | null;
}

export type NoteBook = Record<string, CoachNote>;

export function habitId(h: { player: { id: string }; map: string; side: Side; ability: { key: string }; area: string; window: { index: number } }) {
  return `${h.player.id}|${h.map}|${h.side}|${h.ability.key}|${h.area}|${h.window.index}`;
}

export const howOften = (h: { rounds_seen: number; eligible_rounds: number; games: number }) =>
  `${h.rounds_seen} of ${h.eligible_rounds} rounds, ${h.games} games`;

/** The summary line a note carries, e.g. "9 of 20 rounds, 4 games · A Main". */
export const summaryOf = (h: HabitLike) => `${howOften(h)} · ${h.area}`;

export function evidenceOf(h: HabitLike, teamId: string): NoteEvidence {
  return {
    teamId,
    map: h.map,
    playerName: h.player.name,
    ability: h.ability.name,
    playerId: h.player.id,
    agent: h.agent,
    slot: h.ability.slot,
    side: h.side,
    totalCasts: null, // not in the candidate file: unknown, not zero
    roundsWithCast: null,
    eligibleRounds: h.eligible_rounds,
    setupRoundsMatching: h.rounds_seen,
    setupArea: h.area,
    setupWindowIndex: h.window.index,
    spot: h.spot ? { u: h.spot.u, v: h.spot.v } : null,
  };
}

/** The coach's own words on a note. Everything else comes from the habit. */
export interface Words {
  text: string;
  forPlayer: string;
  drill: string | null;
  coachText?: string;
  scene?: NoteScene | null;
}

export function draftFor(h: HabitLike, teamId: string, w: Words): CoachNote {
  return newDraft({
    id: habitId(h),
    opponentTeamId: teamId,
    map: h.map,
    side: h.side,
    playerName: h.player.name,
    ability: h.ability.name,
    evidence: evidenceOf(h, teamId),
    evidenceSummary: summaryOf(h),
    coachText: w.coachText ?? "",
    scrimDrill: drillOrNull(w.drill),
    reminderText: w.text,
    forPlayer: w.forPlayer,
    ...(w.scene ? { scene: w.scene } : {}),
  });
}

/** Approve the line for a player, built from the current habit. Throws with a plain message when it cannot. */
export function approveHabit(
  book: NoteBook,
  h: HabitLike,
  teamId: string,
  w: { text: string; player: string; drill: string | null; scene?: NoteScene | null },
  reviewer: string,
  nowIso: string,
): CoachNote {
  const id = habitId(h);
  const old = book[id];
  let coachText = old?.coachText ?? "";
  // Example text stays marked only while the line and drill are still the example's.
  if (coachText === EXAMPLE_MARK && (w.text !== old!.reminderText || drillOrNull(w.drill) !== old!.scrimDrill)) coachText = "";
  const n = draftFor(h, teamId, { text: w.text, forPlayer: w.player, drill: w.drill, coachText, scene: w.scene ?? null });
  return approve(n, reviewer, nowIso, Object.values(book));
}

const sameSpot = (a: { u: number; v: number } | null, b: { u: number; v: number } | null) =>
  a === null || b === null ? a === b : a.u === b.u && a.v === b.v;

/** True when the note still describes this habit with the same numbers. */
export function sameHabit(n: CoachNote, h: HabitLike, teamId: string): boolean {
  const e = n.evidence;
  const now = evidenceOf(h, teamId);
  return (
    e !== null && n.evidenceSummary === summaryOf(h) && n.map === h.map && n.side === h.side && n.playerName === h.player.name && n.ability === h.ability.name &&
    e.playerId === now.playerId && e.agent === now.agent && e.slot === now.slot &&
    e.setupRoundsMatching === now.setupRoundsMatching && e.eligibleRounds === now.eligibleRounds &&
    e.setupArea === now.setupArea && e.setupWindowIndex === now.setupWindowIndex && sameSpot(e.spot, now.spot)
  );
}

/**
 * Where a note's scene is now: the same round of the same match, with the video and start second of the current
 * recording. Null when it cannot be shown any more (no recording, or the round is no longer evidence).
 */
export type SceneResolver = (id: string, s: NoteScene) => NoteScene | null;

/** The note with its scene where the current recordings put it. Same note when nothing moved. */
function withScene(n: CoachNote, resolve: SceneResolver | undefined): CoachNote {
  if (!n.scene || !resolve) return n;
  const now = resolve(n.id, n.scene);
  return sameScene(now, n.scene) ? n : edit(n, { scene: now });
}

/**
 * A recording changed: every note whose scene moved (another video, another start second, or no scene any more) gets
 * the new place and loses its approval, like any other edit. `moved` lists the ones that were approved.
 */
export function foldScenes(book: NoteBook, resolve: SceneResolver): { book: NoteBook; moved: string[] } {
  const out: NoteBook = {};
  const moved: string[] = [];
  for (const [id, n] of Object.entries(book)) {
    const m = n.status === "rejected" ? n : withScene(n, resolve);
    if (m !== n && isLive(n)) moved.push(id);
    out[id] = m;
  }
  return { book: moved.length || Object.keys(out).some((k) => out[k] !== book[k]) ? out : book, moved };
}

export interface Reconciled {
  /** Notes about habits on the page. */
  book: NoteBook;
  /** Ids whose approval was dropped because the numbers changed since it was given (and not approved again since). */
  changed: string[];
  /** Notes about habits no longer on the page: never sent, never approved, kept only until the coach removes them. */
  gone: NoteBook;
  /** Ids whose approval was dropped because the recording moved their scene (and not approved again since). */
  moved: string[];
}

/**
 * `savedChanged`: the ids saved as "numbers changed" last time. They stay while the note is on the page and not
 * approved, so the notice survives saves of other notes.
 */
export function reconcile(
  saved: NoteBook,
  habits: readonly HabitLike[],
  teamId: string,
  savedChanged: readonly string[] = [],
  resolve?: SceneResolver,
  savedMoved: readonly string[] = [],
): Reconciled {
  const byId = new Map(habits.map((h) => [habitId(h), h]));
  const out: Reconciled = { book: {}, changed: [], gone: {}, moved: [] };
  // A vanished note loses its approval at once, so it can never count against the coach's current approvals.
  const setGone = (id: string, n: CoachNote) => (out.gone[id] = n.status === "draft" ? n : reopen(n));
  for (const [id, n] of Object.entries(saved)) {
    const h = byId.get(id);
    if (!h || n.id !== id) {
      setGone(id, n);
      continue;
    }
    if (sameHabit(n, h, teamId)) {
      let m = n;
      try {
        m = n.status === "rejected" ? n : withScene(n, resolve);
      } catch {
        setGone(id, n);
        continue;
      }
      out.book[id] = m;
      if (m !== n && n.status === "approved") out.moved.push(id);
      continue;
    }
    // Rebuilt from the habit with the coach's words; whatever was approved is not approved any more.
    try {
      const scene = n.scene && resolve ? resolve(id, n.scene) : (n.scene ?? null);
      out.book[id] = draftFor(h, teamId, { text: n.reminderText, forPlayer: n.forPlayer, drill: n.scrimDrill, coachText: n.coachText, scene });
    } catch {
      setGone(id, n); // the habit itself cannot carry a note: never sent
      continue;
    }
    if (n.status === "approved") out.changed.push(id);
  }
  for (const id of savedChanged) {
    if (out.book[id] && !isLive(out.book[id]) && !out.changed.includes(id)) out.changed.push(id);
  }
  for (const id of savedMoved) {
    if (out.book[id] && !isLive(out.book[id]) && !out.moved.includes(id) && !out.changed.includes(id)) out.moved.push(id);
  }
  return out;
}

/** How many notes "Clear all notes" removes: the ones on the page and the ones about vanished habits. */
export const countNotes = (book: NoteBook, gone: NoteBook) => Object.keys(book).length + Object.keys(gone).length;
