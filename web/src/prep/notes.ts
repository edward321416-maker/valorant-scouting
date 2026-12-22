// Coach notes, kept in memory in ONE plain object (note id -> CoachNote), so saving them later is a small step.
// Where they are saved is the owner's decision; nothing is stored yet. All rules live in ../reminders/approval.ts.
import { useCallback, useState } from "react";
import { approve, edit, isLive, newDraft, playerView, reopen, type CoachNote, type PlayerReminder } from "../reminders/approval";
import type { Habit } from "./model";
import { habitId, howOften } from "./model";

export const REVIEWER = "Coach";
/** coachText of the example notes that ?example=1 loads. Shown as "Example text" wherever the line appears. */
export const EXAMPLE_MARK = "Example written for the demo, not by a coach.";

export type NoteBook = Record<string, CoachNote>;

function draftFor(h: Habit, teamId: string, text: string, forPlayer: string): CoachNote {
  return newDraft({
    id: habitId(h),
    opponentTeamId: teamId,
    map: h.map,
    side: h.side,
    playerName: h.player.name,
    ability: h.ability.name,
    evidence: {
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
    },
    evidenceSummary: `${howOften(h)} · ${h.area}`,
    coachText: "",
    scrimDrill: null,
    reminderText: text,
    forPlayer,
  });
}

export interface NotesState {
  book: NoteBook;
  /** Approve the line for that player. Returns a plain error message, or null when it worked. */
  approveFor: (h: Habit, text: string, player: string) => string | null;
  withdraw: (id: string) => void;
  remindersFor: (player: string, map?: string) => PlayerReminder[];
  isExample: (id: string) => boolean;
  live: (id: string) => boolean;
}

export function useNotes(teamId: string, seed: { habit: Habit; text: string; player: string }[]): NotesState {
  const [book, setBook] = useState<NoteBook>(() => {
    const b: NoteBook = {};
    for (const s of seed) {
      const n = newDraft({ ...draftFor(s.habit, teamId, s.text, s.player), coachText: EXAMPLE_MARK });
      b[n.id] = approve(n, REVIEWER, new Date().toISOString(), Object.values(b));
    }
    return b;
  });

  const approveFor = useCallback(
    (h: Habit, text: string, player: string): string | null => {
      const id = habitId(h);
      try {
        let n = book[id] ?? draftFor(h, teamId, text, player);
        if (n.status !== "draft") n = reopen(n); // approving again, or after a rejection
        const before = n.reminderText;
        n = edit(n, { reminderText: text, forPlayer: player });
        if (n.reminderText !== before && n.coachText === EXAMPLE_MARK) n = edit(n, { coachText: "" }); // now the coach's own words
        n = approve(n, REVIEWER, new Date().toISOString(), Object.values(book));
        setBook({ ...book, [id]: n });
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [book, teamId],
  );

  const remindersFor = useCallback(
    (player: string, map?: string) => playerView(Object.values(book), { opponentTeamId: teamId, forPlayer: player }).filter((r) => !map || r.map === map),
    [book, teamId],
  );

  return {
    book,
    approveFor,
    withdraw: (id) => book[id] && setBook({ ...book, [id]: reopen(book[id]) }),
    remindersFor,
    isExample: (id) => book[id]?.coachText === EXAMPLE_MARK,
    live: (id) => !!book[id] && isLive(book[id]),
  };
}
