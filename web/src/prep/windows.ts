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
