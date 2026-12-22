// Coach notes for the drafts, kept in memory only. All approval rules live in ../reminders/approval.ts;
// this hook only wires them to the screen. Where notes are saved is an open decision, so nothing is stored.
import { useCallback, useState } from "react";
import { approve, edit, newDraft, playerView, reopen, type CoachNote, type NoteEvidence, type PlayerReminder } from "../reminders/approval";
import type { Habit } from "./model";
import { habitId, howOften, windowWords } from "./model";

export const REVIEWER = "Coach";

function evidenceOf(h: Habit, teamId: string): NoteEvidence {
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
    // approval.ts knows the four timed windows (0-3); the setup window (4) is outside them, so it stays unknown.
    setupWindowIndex: h.window.index < 4 ? h.window.index : null,
  };
}

export interface NotesState {
  notes: Record<string, CoachNote>;
  assign: Record<string, string>;
  examples: Set<string>;
  save: (h: Habit, text: string, player: string) => void;
  approveFor: (h: Habit, text: string, player: string) => string | null;
  withdraw: (id: string) => void;
  remindersFor: (player: string, map?: string) => PlayerReminder[];
  countFor: (player: string) => number;
}

export function useNotes(teamId: string, seed: { habit: Habit; text: string; player: string }[]): NotesState {
  const [init] = useState(() => {
    const notes: Record<string, CoachNote> = {};
    const assign: Record<string, string> = {};
    for (const s of seed) {
      const id = habitId(s.habit);
      notes[id] = approve(draftFor(s.habit, teamId, s.text), REVIEWER, new Date().toISOString());
      assign[id] = s.player;
    }
    return { notes, assign, examples: new Set(Object.keys(notes)) };
  });
  const [notes, setNotes] = useState(init.notes);
  const [assign, setAssign] = useState(init.assign);
  const [examples, setExamples] = useState(init.examples);

  const upsert = useCallback(
    (h: Habit, text: string, player: string, andApprove: boolean): string | null => {
      const id = habitId(h);
      let n = notes[id] ?? draftFor(h, teamId, text);
      try {
        if (n.status === "rejected") n = reopen(n);
        n = edit(n, { reminderText: text }); // a real change takes approval back
        if (assign[id] !== player && n.status === "approved") n = reopen(n); // new target: approve again
        if (andApprove) n = approve(n.status === "approved" ? reopen(n) : n, REVIEWER, new Date().toISOString());
      } catch (e) {
        return (e as Error).message;
      }
      if (n !== notes[id] && examples.has(id)) {
        const next = new Set(examples);
        next.delete(id);
        setExamples(next);
      }
      setNotes({ ...notes, [id]: n });
      setAssign({ ...assign, [id]: player });
      return null;
    },
    [notes, assign, examples, teamId],
  );

  const remindersFor = useCallback(
    (player: string, map?: string) =>
      playerView(
        Object.values(notes).filter((n) => assign[n.id] === player && (!map || n.map === map)),
        { opponentTeamId: teamId },
      ),
    [notes, assign, teamId],
  );

  return {
    notes,
    assign,
    examples,
    save: (h, t, p) => void upsert(h, t, p, false),
    approveFor: (h, t, p) => upsert(h, t, p, true),
    withdraw: (id) => notes[id] && setNotes({ ...notes, [id]: reopen(notes[id]) }),
    remindersFor,
    countFor: (p) => remindersFor(p).length,
  };
}

function draftFor(h: Habit, teamId: string, text: string): CoachNote {
  return newDraft({
    id: habitId(h),
    opponentTeamId: teamId,
    map: h.map,
    side: h.side,
    playerName: h.player.name,
    ability: h.ability.name,
    evidence: evidenceOf(h, teamId),
    evidenceSummary: `${howOften(h)} · ${windowWords(h)} · ${h.area}`,
    coachText: "",
    scrimDrill: null,
    reminderText: text,
  });
}

/** Status shown to the coach. "stale" = approved once, then changed outside edit(); never reaches a player. */
export function statusOf(n: CoachNote | undefined, visible: boolean): "none" | "draft" | "approved" | "stale" {
  if (!n) return "none";
  if (n.status === "approved") return visible ? "approved" : "stale";
  return "draft";
}
