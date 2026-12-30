// Where the focus goes when "Try again" succeeds (spec 5.11, 15.2 finding 19). The pressed button is gone then, and a focus that
// drops to the page would be lost: it moves to the part that took its place, but only when the button really held the focus when it
// went, and only in the same moment (one commit). A button that left for any other reason, a tab away, a new screen, another
// match, a closed panel, a late answer, never moves the focus.
export type RetrySlot = "line" | "panel" | "why" | "composition";

let lost: { slot: RetrySlot; series: string } | null = null;

/** A "Try again" button holding the focus is being removed. Valid until the end of this task of the browser. */
export function retryLostFocus(slot: RetrySlot, series: string): void {
  lost = { slot, series };
  queueMicrotask(() => {
    lost = null;
  });
}

/** The slot whose button held the focus when it went, for this match only; asking clears it. */
export function takeRetryFocus(series: string): RetrySlot | null {
  const l = lost;
  lost = null;
  return l && l.series === series ? l.slot : null;
}
