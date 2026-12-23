// Names of the time windows, the same on the coach's page and the player's. The windows are part of the rule, not
// of one match: WINDOWS in pipeline/reminders/aggregate.mjs (tests/windows.test.ts checks that these names agree).
// A link carries only the window index, so the player's page can name it from here.

/** Timed windows by index, in seconds after the barriers drop. */
export const WINDOW_LABELS = ["First 20 seconds", "20 to 40 seconds in", "40 to 60 seconds in", "60 to 100 seconds in"] as const;
/** Index 4: before the barriers drop. */
export const WINDOW_SETUP = 4;
export const SETUP_LABEL = "Before the round";

/** "First 20 seconds", "Before the round", or null for an index outside the rule. */
export function windowLabel(index: number | null): string | null {
  if (index === null) return null;
  if (index === WINDOW_SETUP) return SETUP_LABEL;
  return WINDOW_LABELS[index] ?? null;
}

// ---------- the time switch ----------
// The switch offers "Before the round" and "First 20 seconds" always, and a later window only when a habit of the match
// is in it. In the address: win=setup and win=early (as before), then win=20-40, 40-60, 60-100.

export type Win = "setup" | "early" | "20-40" | "40-60" | "60-100";
/** In switch order: before the round, then the timed windows from the earliest. */
export const WIN_ORDER: readonly Win[] = ["setup", "early", "20-40", "40-60", "60-100"];
const INDEX: Record<Win, number> = { setup: WINDOW_SETUP, early: 0, "20-40": 1, "40-60": 2, "60-100": 3 };

export const winIndex = (w: Win) => INDEX[w];
/** The switch value of a window index; null for an index outside the rule. */
export const winOfIndex = (i: number): Win | null => WIN_ORDER.find((w) => INDEX[w] === i) ?? null;
/** A habit's switch value; an index outside the rule counts as the first timed window, as it always did. */
export const winOf = (h: { window: { index: number } }): Win => winOfIndex(h.window.index) ?? "early";
/** "Before the round", "First 20 seconds", "20 to 40 seconds in". */
export const winName = (w: Win) => windowLabel(INDEX[w])!;
/** An address value, or null when it is not one. */
export const readWin = (s: string | null): Win | null => (WIN_ORDER as readonly string[]).includes(s ?? "") ? (s as Win) : null;
/** The times the switch offers for a match: the first two always, a later one when some habit is in it. */
export function winsOf(habits: readonly { window: { index: number } }[]): Win[] {
  const used = new Set(habits.map(winOf));
  return WIN_ORDER.filter((w, i) => i < 2 || used.has(w));
}
