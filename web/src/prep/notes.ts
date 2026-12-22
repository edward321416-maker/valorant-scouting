// Coach notes, kept in memory in ONE plain object (note id -> CoachNote) and saved in this browser after every change
// (./store.ts). The example (?example=1) neither reads nor writes saved notes. All rules live in ../reminders/approval.ts;
// how notes stay tied to the habits on the page lives in ./noteSync.ts.
import { useCallback, useEffect, useState } from "react";
import { approve, isLive, playerView, reopen, type PlayerReminder } from "../reminders/approval";
import type { Habit } from "./model";
import { signature } from "./link";
import { EXAMPLE_MARK, approveHabit, countNotes, draftFor, reconcile, type NoteBook } from "./noteSync";
import { canWrite, clearSaved, loadSaved, saveSaved, type StorageLike } from "./store";

export const REVIEWER = "Coach";
export { EXAMPLE_MARK };
export type { NoteBook };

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
  /** True when this habit's approval was dropped on load because its numbers changed since. */
  numbersChanged: (id: string) => boolean;
  /** Saved notes about habits no longer on the page. Never sent. */
  goneCount: number;
  /** Every saved note "Clear all notes" removes, including the ones about vanished habits. */
  noteCount: number;
  removeGone: () => void;
  save: SaveState;
  clearAll: () => void;
  /** Remember what a link the coach really copied for this player carried (its signature). */
  markCopied: (player: string, sig: string) => void;
  /** "never" before any copy; "changed" when the player's approved reminders differ from the last copied link. */
  linkState: (player: string) => "never" | "current" | "changed";
}

export function useNotes(
  teamId: string,
  habits: readonly Habit[],
  seed: { habit: Habit; text: string; player: string; drill?: string | null }[],
  persist: Persist | null,
): NotesState {
  const [first] = useState(() => {
    if (persist) {
      const l = loadSaved(persist.storage, persist.key, teamId);
      const r = reconcile(l.notes, habits, teamId, l.changed);
      return { book: r.book, gone: r.gone, changed: r.changed, copied: l.copied, unreadable: l.unreadable, broken: l.broken };
    }
    const b: NoteBook = {};
    for (const s of seed) {
      const n = draftFor(s.habit, teamId, { text: s.text, forPlayer: s.player, drill: s.drill ?? null, coachText: EXAMPLE_MARK });
      b[n.id] = approve(n, REVIEWER, new Date().toISOString(), Object.values(b));
    }
    return { book: b, gone: {} as NoteBook, changed: [] as string[], copied: {} as Record<string, string>, unreadable: 0, broken: false };
  });
  const [book, setBook] = useState<NoteBook>(first.book);
  const [gone, setGone] = useState<NoteBook>(first.gone);
  const [firstChanged] = useState<ReadonlySet<string>>(() => new Set(first.changed));
  const [changed, setChanged] = useState<ReadonlySet<string>>(firstChanged);
  const [copied, setCopied] = useState<Record<string, string>>(first.copied);
  const [stored, setStored] = useState(() => canWrite(persist?.storage ?? null));

  // Save after every change (not on load, so a damaged entry stays until the coach changes something). Notes about
  // habits that are gone are saved too, until the coach removes them. Nothing left removes the entry.
  useEffect(() => {
    if (!persist || (book === first.book && copied === first.copied && gone === first.gone && changed === firstChanged)) return;
    setStored(saveSaved(persist.storage, persist.key, { notes: { ...gone, ...book }, copied, changed: [...changed] }));
  }, [book, copied, gone, changed, persist]);

  const approveFor = useCallback(
    (h: Habit, text: string, player: string, drill: string | null = null): string | null => {
      try {
        const n = approveHabit(book, h, teamId, { text, player, drill }, REVIEWER, new Date().toISOString());
        setBook({ ...book, [n.id]: n });
        setChanged((c) => (c.has(n.id) ? new Set([...c].filter((x) => x !== n.id)) : c));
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
    numbersChanged: (id) => changed.has(id) && !!book[id] && !isLive(book[id]),
    goneCount: Object.keys(gone).length,
    noteCount: countNotes(book, gone),
    removeGone: () => setGone({}),
    save: !persist
      ? { mode: "example" }
      : { mode: stored ? "saved" : "unsaved", unreadable: first.unreadable, broken: first.broken },
    clearAll: () => {
      setBook({});
      setGone({});
      setChanged(new Set());
      setCopied({});
      if (persist) clearSaved(persist.storage, persist.key);
    },
    markCopied: (player, sig) => setCopied((prev) => ({ ...prev, [player]: sig })),
    linkState: (player) => (copied[player] === undefined ? "never" : copied[player] === signature(viewOf(player)) ? "current" : "changed"),
  };
}
