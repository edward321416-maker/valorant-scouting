// Coach notes, kept in memory in ONE plain object (note id -> CoachNote) and saved in this browser after every change
// (./store.ts). The example (?example=1) neither reads nor writes saved notes. All rules live in ../reminders/approval.ts;
// how notes stay tied to the habits on the page lives in ./noteSync.ts.
import { useCallback, useEffect, useState } from "react";
import { approve, isLive, playerView, reopen, type NoteScene, type PlayerReminder } from "../reminders/approval";
import type { Habit } from "./model";
import { signature } from "./link";
import { EXAMPLE_MARK, approveHabit, countNotes, draftFor, foldScenes, reconcile, type NoteBook, type SceneResolver } from "./noteSync";
import { canWrite, clearSaved, loadSaved, saveSaved, watchSaved, type StorageLike } from "./store";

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
  approveFor: (h: Habit, text: string, player: string, drill?: string | null, scene?: NoteScene | null) => string | null;
  withdraw: (id: string) => void;
  /** Deletes a note for good, on the page or not approved any more. */
  remove: (id: string) => void;
  remindersFor: (player: string, map?: string) => PlayerReminder[];
  isExample: (id: string) => boolean;
  live: (id: string) => boolean;
  /** True when this habit's approval was dropped on load because its numbers changed since. */
  numbersChanged: (id: string) => boolean;
  /** True when this habit's approval was dropped because a changed recording moved its scene. */
  sceneMoved: (id: string) => boolean;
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

interface Kept {
  book: NoteBook;
  gone: NoteBook;
  changed: ReadonlySet<string>;
  moved: ReadonlySet<string>;
  copied: Record<string, string>;
  unreadable: number;
  broken: boolean;
}

/** What this browser has saved, tied to the habits on the page. */
function readKept(persist: Persist, teamId: string, habits: readonly Habit[], resolve?: SceneResolver): Kept {
  const l = loadSaved(persist.storage, persist.key, teamId);
  const r = reconcile(l.notes, habits, teamId, l.changed, resolve, l.moved);
  return { book: r.book, gone: r.gone, changed: new Set(r.changed), moved: new Set(r.moved), copied: l.copied, unreadable: l.unreadable, broken: l.broken };
}

export function useNotes(
  teamId: string,
  habits: readonly Habit[],
  seed: { habit: Habit; text: string; player: string; drill?: string | null; scene?: NoteScene | null }[],
  persist: Persist | null,
  /** Where each note's scene is with the current recordings. Changes when a recording changes. */
  resolve?: SceneResolver,
): NotesState {
  // As it was read last: on opening the page, and again when another tab saved something.
  const [read, setRead] = useState<Kept>(() => {
    if (persist) return readKept(persist, teamId, habits, resolve);
    const b: NoteBook = {};
    for (const s of seed) {
      const n = draftFor(s.habit, teamId, { text: s.text, forPlayer: s.player, drill: s.drill ?? null, coachText: EXAMPLE_MARK, scene: s.scene ?? null });
      b[n.id] = approve(n, REVIEWER, new Date().toISOString(), Object.values(b));
    }
    return { book: b, gone: {}, changed: new Set(), moved: new Set(), copied: {}, unreadable: 0, broken: false };
  });
  const [book, setBook] = useState<NoteBook>(read.book);
  const [gone, setGone] = useState<NoteBook>(read.gone);
  const [changed, setChanged] = useState<ReadonlySet<string>>(read.changed);
  const [copied, setCopied] = useState<Record<string, string>>(read.copied);
  const [moved, setMoved] = useState<ReadonlySet<string>>(read.moved);
  const [firstResolve] = useState(() => resolve);

  // A recording changed: scenes that moved take their approval back, like any other edit.
  useEffect(() => {
    if (!resolve || resolve === firstResolve) return;
    const f = foldScenes(book, resolve);
    if (f.book !== book) setBook(f.book);
    if (f.moved.length) setMoved((m) => new Set([...m, ...f.moved]));
  }, [resolve]); // only a changed recording folds
  const [stored, setStored] = useState(() => canWrite(persist?.storage ?? null));

  // Another tab saved something: show it here too, or the next save of this tab would put the old notes back. Notes this
  // browser could not save are only here, so they stay as they are.
  useEffect(() => {
    if (!persist || !stored) return;
    return watchSaved(persist.key, () => {
      const now = readKept(persist, teamId, habits, resolve);
      setRead(now);
      setBook(now.book);
      setGone(now.gone);
      setChanged(now.changed);
      setMoved(now.moved);
      setCopied(now.copied);
    });
  }, [persist, stored, teamId, habits, resolve]);

  // Save after every change (not on load, so a damaged entry stays until the coach changes something). Notes about
  // habits that are gone are saved too, until the coach removes them. Nothing left removes the entry.
  useEffect(() => {
    if (!persist || (book === read.book && copied === read.copied && gone === read.gone && changed === read.changed && moved === read.moved)) return;
    setStored(saveSaved(persist.storage, persist.key, { notes: { ...gone, ...book }, copied, changed: [...changed], moved: [...moved] }));
  }, [book, copied, gone, changed, moved, persist]);

  const approveFor = useCallback(
    (h: Habit, text: string, player: string, drill: string | null = null, scene: NoteScene | null = null): string | null => {
      try {
        const n = approveHabit(book, h, teamId, { text, player, drill, scene }, REVIEWER, new Date().toISOString());
        setBook({ ...book, [n.id]: n });
        setChanged((c) => (c.has(n.id) ? new Set([...c].filter((x) => x !== n.id)) : c));
        setMoved((c) => (c.has(n.id) ? new Set([...c].filter((x) => x !== n.id)) : c));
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
    remove: (id) => {
      const without = (c: ReadonlySet<string>) => (c.has(id) ? new Set([...c].filter((x) => x !== id)) : c);
      setBook(Object.fromEntries(Object.entries(book).filter(([k]) => k !== id)));
      setChanged(without);
      setMoved(without);
    },
    remindersFor,
    isExample: (id) => book[id]?.coachText === EXAMPLE_MARK,
    live: (id) => !!book[id] && isLive(book[id]),
    numbersChanged: (id) => changed.has(id) && !!book[id] && !isLive(book[id]),
    sceneMoved: (id) => moved.has(id) && !changed.has(id) && !!book[id] && !isLive(book[id]),
    goneCount: Object.keys(gone).length,
    noteCount: countNotes(book, gone),
    removeGone: () => setGone({}),
    save: !persist
      ? { mode: "example" }
      : { mode: stored ? "saved" : "unsaved", unreadable: read.unreadable, broken: read.broken },
    clearAll: () => {
      setBook({});
      setGone({});
      setChanged(new Set());
      setMoved(new Set());
      setCopied({});
      if (persist) clearSaved(persist.storage, persist.key);
    },
    markCopied: (player, sig) => setCopied((prev) => ({ ...prev, [player]: sig })),
    linkState: (player) => (copied[player] === undefined ? "never" : copied[player] === signature(viewOf(player)) ? "current" : "changed"),
  };
}
