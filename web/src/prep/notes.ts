// Coach notes, kept in memory in ONE plain object (note id -> CoachNote) and saved in this browser after every change
// (./store.ts). The example (?example=1) neither reads nor writes saved notes. All rules live in ../reminders/approval.ts.
import { useCallback, useEffect, useState } from "react";
import { approve, drillOrNull, edit, isLive, newDraft, playerView, reopen, type CoachNote, type PlayerReminder } from "../reminders/approval";
import type { Habit } from "./model";
import { habitId, howOften } from "./model";
import { signature } from "./link";
import { clearSaved, loadSaved, saveSaved, type StorageLike } from "./store";

export const REVIEWER = "Coach";
/** coachText of the example notes that ?example=1 loads. Shown as "Example text" wherever the line appears. */
export const EXAMPLE_MARK = "Example written for the demo, not by a coach.";

export type NoteBook = Record<string, CoachNote>;

function draftFor(h: Habit, teamId: string, text: string, forPlayer: string, drill: string | null = null): CoachNote {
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
    scrimDrill: drillOrNull(drill),
    reminderText: text,
    forPlayer,
  });
}

/** Where the notes live: null for the example, which keeps them in memory only. */
export interface Persist {
  storage: StorageLike | null;
  key: string;
}

export type SaveState =
  | { mode: "example" }
  | { mode: "saved"; unreadable: number; broken: boolean }
  | { mode: "unsaved"; unreadable: number; broken: boolean }; // storage missing or full: gone after a reload

export interface NotesState {
  book: NoteBook;
  /** Approve the line for that player. Returns a plain error message, or null when it worked. */
  approveFor: (h: Habit, text: string, player: string, drill?: string | null) => string | null;
  withdraw: (id: string) => void;
  remindersFor: (player: string, map?: string) => PlayerReminder[];
  isExample: (id: string) => boolean;
  live: (id: string) => boolean;
  save: SaveState;
  clearAll: () => void;
  /** Remember what the last copied link for this player carried. */
  markCopied: (player: string) => void;
  /** "never" before any copy; "changed" when the player's approved reminders differ from the last copied link. */
  linkState: (player: string) => "never" | "current" | "changed";
}

export function useNotes(teamId: string, seed: { habit: Habit; text: string; player: string; drill?: string | null }[], persist: Persist | null): NotesState {
  const [first] = useState(() => {
    if (persist) {
      const l = loadSaved(persist.storage, persist.key, teamId);
      return { book: l.notes, copied: l.copied, unreadable: l.unreadable, broken: l.broken };
    }
    const b: NoteBook = {};
    for (const s of seed) {
      const n = newDraft({ ...draftFor(s.habit, teamId, s.text, s.player, s.drill ?? null), coachText: EXAMPLE_MARK });
      b[n.id] = approve(n, REVIEWER, new Date().toISOString(), Object.values(b));
    }
    return { book: b, copied: {} as Record<string, string>, unreadable: 0, broken: false };
  });
  const [book, setBook] = useState<NoteBook>(first.book);
  const [copied, setCopied] = useState<Record<string, string>>(first.copied);
  const [stored, setStored] = useState(!!persist?.storage);

  // Save after every change (not on load, so a damaged entry stays until the coach changes something).
  useEffect(() => {
    if (!persist || (book === first.book && copied === first.copied)) return;
    setStored(saveSaved(persist.storage, persist.key, { notes: book, copied }));
  }, [book, copied, persist]);

  const approveFor = useCallback(
    (h: Habit, text: string, player: string, drill: string | null = null): string | null => {
      const id = habitId(h);
      try {
        let n = book[id] ?? draftFor(h, teamId, text, player, drill);
        if (n.status !== "draft") n = reopen(n); // approving again, or after a rejection
        const before = [n.reminderText, n.scrimDrill];
        n = edit(n, { reminderText: text, forPlayer: player, scrimDrill: drillOrNull(drill) });
        const reworded = n.reminderText !== before[0] || n.scrimDrill !== before[1];
        if (reworded && n.coachText === EXAMPLE_MARK) n = edit(n, { coachText: "" }); // now the coach's own words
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

  const viewOf = (player: string) => playerView(Object.values(book), { opponentTeamId: teamId, forPlayer: player });

  return {
    book,
    approveFor,
    withdraw: (id) => book[id] && setBook({ ...book, [id]: reopen(book[id]) }),
    remindersFor,
    isExample: (id) => book[id]?.coachText === EXAMPLE_MARK,
    live: (id) => !!book[id] && isLive(book[id]),
    save: !persist
      ? { mode: "example" }
      : { mode: stored ? "saved" : "unsaved", unreadable: first.unreadable, broken: first.broken },
    clearAll: () => {
      setBook({});
      setCopied({});
      if (persist) clearSaved(persist.storage, persist.key);
    },
    markCopied: (player) => setCopied({ ...copied, [player]: signature(viewOf(player)) }),
    linkState: (player) => (copied[player] === undefined ? "never" : copied[player] === signature(viewOf(player)) ? "current" : "changed"),
  };
}
