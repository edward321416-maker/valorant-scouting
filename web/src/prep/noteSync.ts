// Keeps coach notes tied to the habits on the page. Pure, so it can be tested without a browser.
//  - A note is built from the CURRENT habit every time it is approved; only the coach's own words carry over.
//  - On load, saved notes are compared with the current habit list. Same habit, same numbers: kept as saved.
//    Numbers changed: the coach's words stay, the approval goes. Habit gone: kept apart and never sent.
import { approve, drillOrNull, newDraft, type CoachNote, type NoteEvidence } from "../reminders/approval.ts";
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
    evidenceSummary: `${howOften(h)} · ${h.area}`,
    coachText: w.coachText ?? "",
    scrimDrill: drillOrNull(w.drill),
    reminderText: w.text,
    forPlayer: w.forPlayer,
  });
}

/** Approve the line for a player, built from the current habit. Throws with a plain message when it cannot. */
export function approveHabit(
  book: NoteBook,
  h: HabitLike,
  teamId: string,
  w: { text: string; player: string; drill: string | null },
  reviewer: string,
  nowIso: string,
): CoachNote {
  const id = habitId(h);
  const old = book[id];
  let coachText = old?.coachText ?? "";
  // Example text stays marked only while the line and drill are still the example's.
  if (coachText === EXAMPLE_MARK && (w.text !== old!.reminderText || drillOrNull(w.drill) !== old!.scrimDrill)) coachText = "";
  const n = draftFor(h, teamId, { text: w.text, forPlayer: w.player, drill: w.drill, coachText });
  return approve(n, reviewer, nowIso, Object.values(book));
}

const sameSpot = (a: { u: number; v: number } | null, b: { u: number; v: number } | null) =>
  a === null || b === null ? a === b : a.u === b.u && a.v === b.v;

/** True when the note still describes this habit with the same numbers. */
export function sameHabit(n: CoachNote, h: HabitLike, teamId: string): boolean {
  const e = n.evidence;
  const now = evidenceOf(h, teamId);
  return (
    e !== null && n.map === h.map && n.side === h.side && n.playerName === h.player.name && n.ability === h.ability.name &&
    e.playerId === now.playerId && e.agent === now.agent && e.slot === now.slot &&
    e.setupRoundsMatching === now.setupRoundsMatching && e.eligibleRounds === now.eligibleRounds &&
    e.setupArea === now.setupArea && e.setupWindowIndex === now.setupWindowIndex && sameSpot(e.spot, now.spot)
  );
}

export interface Reconciled {
  /** Notes about habits on the page. */
  book: NoteBook;
  /** Ids whose approval was dropped because the numbers changed since it was given. */
  changed: string[];
  /** Notes about habits no longer on the page: never sent, kept only until the coach removes them. */
  gone: NoteBook;
}

export function reconcile(saved: NoteBook, habits: readonly HabitLike[], teamId: string): Reconciled {
  const byId = new Map(habits.map((h) => [habitId(h), h]));
  const out: Reconciled = { book: {}, changed: [], gone: {} };
  for (const [id, n] of Object.entries(saved)) {
    const h = byId.get(id);
    if (!h || n.id !== id) {
      out.gone[id] = n;
      continue;
    }
    if (sameHabit(n, h, teamId)) {
      out.book[id] = n;
      continue;
    }
    // Rebuilt from the habit with the coach's words; whatever was approved is not approved any more.
    try {
      out.book[id] = draftFor(h, teamId, { text: n.reminderText, forPlayer: n.forPlayer, drill: n.scrimDrill, coachText: n.coachText });
    } catch {
      out.gone[id] = n; // the habit itself cannot carry a note: never sent
      continue;
    }
    if (n.status === "approved") out.changed.push(id);
  }
  return out;
}
