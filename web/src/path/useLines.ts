// The lines for our players while a match is on screen: the example of the match until the coach has written something,
// then the coach's own. Both are notes as the old page keeps them (../prep/notes.ts), and the own ones are the same saved
// ones, so nothing written there is lost. Used once per match, above its screens, so that every screen shows the same.
import { useEffect, useMemo, useState } from "react";
import type { MatchEntry } from "../matchLink";
import type { Habit } from "../prep/habit";
import type { SceneResolver } from "../prep/noteSync";
import { useNotes } from "../prep/notes";
import { sceneAt, type MatchScenes, type Recordings } from "../prep/scenes";
import { browserStorage, storeKey, watchSaved } from "../prep/store";
import { WINDOW_SETUP } from "../prep/windows";
import type { CoachNote, NoteScene, PlayerReminder } from "../reminders/approval";
import { clipsOf } from "./habits";
import type { Doubt } from "./lineWords";
import { exampleSeed, hasStarted, keepStarted, startedKey, type ExampleLine, type Seed } from "./lines";

/** A line on its habit's screen. `doubt`: it is off the sheet until the coach looks at it again. */
export interface Told {
  note: CoachNote;
  example: boolean;
  doubt: Doubt | null;
}

export interface Lines {
  /** The example is on screen. Its lines are not changed and not sent; the first own line takes their place. */
  isExample: boolean;
  /** An example can be shown: the match has one and nothing of the coach's own is in the way. */
  canShowExample: boolean;
  /** One player's lines on the sheet, in the order they were written. */
  of(player: string): PlayerReminder[];
  /** The line to show on a habit's screen; null when nobody has been told, or the coach took the line off. */
  told(habitId: string): Told | null;
  /** The coach's own line about a habit, also one that is off the sheet: what the form starts with. */
  own(habitId: string): CoachNote | null;
  /** How many own lines a player has on a map, without the one about this habit. */
  others(player: string, map: string, habitId: string): number;
  /** Puts a line on the sheet. Why it could not, or null. */
  add(habit: Habit, words: { player: string; text: string; drill: string | null; scene: NoteScene | null }): string | null;
  /** Off the sheet; the words stay for the form. */
  takeOff(habitId: string): void;
  /** Gone for good. */
  remove(habitId: string): void;
  /** Own lines that are off the sheet because what they rest on changed. */
  doubts: readonly Told[];
  /** Saved lines about habits that this match no longer has. */
  gone: number;
  removeGone(): void;
  clear(): void;
  startEmpty(): void;
  showExample(): void;
  linkState(player: string): "never" | "current" | "changed";
  markCopied(player: string, signature: string): void;
  /** `kept`: this browser saves the own lines. The rest: saved lines that could not be read. */
  save: { kept: boolean; unreadable: number; broken: boolean };
  /** Anything of the coach's own is saved for this match, whatever its state. */
  hasSaved: boolean;
}

const NO_SEED: Seed[] = [];

export function useLines(entry: MatchEntry, habits: readonly Habit[], example: readonly ExampleLine[], scenes: MatchScenes | null, recordings: Recordings): Lines {
  const team = entry.them.id;
  const [storage] = useState(browserStorage);
  const [seed] = useState(() => exampleSeed(example, habits, (h) => clipsOf(h, scenes, recordings)));
  const [started, setStarted] = useState(() => hasStarted(storage, entry.series));
  // Left in another tab: then here too, as useNotes does with the lines.
  useEffect(() => watchSaved(startedKey(entry.series), () => setStarted((was) => was || hasStarted(storage, entry.series))), [storage, entry.series]);
  const persist = useMemo(() => ({ storage, key: storeKey(entry.series, team) }), [storage, entry.series, team]);
  // Where the clip of a saved line is with the recordings of now, as on the old page: the last part of a habit's id is its
  // window. Without the file of the rounds nothing is asked, so a file that failed to load takes no line off the sheet.
  const resolve = useMemo<SceneResolver | undefined>(() => {
    if (!scenes) return undefined;
    return (id, s) => {
      const now = sceneAt(scenes, recordings, id, s, id.split("|").at(-1) === String(WINDOW_SETUP));
      return now ? { ...s, ...now } : null;
    };
  }, [scenes, recordings]);
  const theirs = useNotes(team, habits, seed, null);
  const mine = useNotes(team, habits, NO_SEED, persist, resolve);

  const doubt = (id: string): Doubt | null => (mine.numbersChanged(id) ? "numbers" : mine.sceneMoved(id) ? "video" : null);
  const ids = Object.keys(mine.book);
  const doubts = ids.filter((id) => doubt(id)).map((id): Told => ({ note: mine.book[id], example: false, doubt: doubt(id) }));
  const hasOwn = doubts.length > 0 || mine.goneCount > 0 || ids.some(mine.live);
  const isExample = seed.length > 0 && !started && !hasOwn;
  const shown = isExample ? theirs : mine;

  const start = (yes: boolean) => {
    keepStarted(storage, entry.series, yes);
    setStarted(yes);
  };
  /** After any change of their own lines the coach has left the example, also when nothing is on the sheet then. */
  const change = (what: () => void) => () => {
    what();
    start(true);
  };

  return {
    isExample,
    canShowExample: seed.length > 0 && !hasOwn,
    of: (player) => shown.remindersFor(player),
    told: (id) => (shown.live(id) ? { note: shown.book[id], example: isExample, doubt: null } : (doubts.find((d) => d.note.id === id) ?? null)),
    own: (id) => mine.book[id] ?? null,
    others: (player, map, id) => mine.remindersFor(player, map).filter((r) => r.id !== id).length,
    add: (habit, w) => {
      const problem = mine.approveFor(habit, w.text, w.player, w.drill, w.scene);
      if (!problem) start(true);
      return problem;
    },
    takeOff: (id) => change(() => mine.withdraw(id))(),
    remove: (id) => change(() => mine.remove(id))(),
    doubts,
    gone: mine.goneCount,
    removeGone: change(mine.removeGone),
    clear: change(mine.clearAll),
    startEmpty: () => start(true),
    showExample: () => start(false),
    linkState: mine.linkState,
    markCopied: mine.markCopied,
    save: { kept: mine.save.mode === "saved", unreadable: mine.save.mode === "example" ? 0 : mine.save.unreadable, broken: mine.save.mode !== "example" && mine.save.broken },
    hasSaved: mine.noteCount > 0,
  };
}
