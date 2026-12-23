// Moving between the steps of match prep inside the page. Each step (and each match) is an entry of the browser's
// history: Back and Forward go one step. Before a step is left, its scroll position is kept in its history entry, so
// Back shows it where the coach left it; a new step starts at its top with focus on its heading.
import type { MouseEvent } from "react";

export const NAV_EVENT = "prep:navigate";
type Kept = { y: number; inner: number };

/** The scrolling part of a step (the grid of opponents or maps, or the page itself on a phone). */
const inner = () => document.querySelector<HTMLElement>("[data-scroll]");

function keepScroll() {
  const state = { ...(window.history.state ?? {}), kept: { y: window.scrollY, inner: inner()?.scrollTop ?? 0 } satisfies Kept };
  window.history.replaceState(state, "", window.location.href);
}

/** Run `fn` once `ready()` holds, for up to about half a second of frames (the step may still be drawing). */
function whenReady(ready: () => boolean, fn: () => void, frames = 30) {
  if (ready() || frames <= 0) fn();
  else window.requestAnimationFrame(() => whenReady(ready, fn, frames - 1));
}

const heading = () => document.querySelector<HTMLElement>("[data-step-heading]");
/** True once the step on screen is not the one that was there (`before`): its heading is another element. */
const drawn = (before: Element | null) => () => {
  const h = heading();
  return !!h && h !== before;
};

/** A new step: at the top, with focus on its heading. Call it before the new step is drawn. */
export function freshStep() {
  const before = heading();
  whenReady(
    drawn(before),
    () => {
      window.scrollTo(0, 0);
      const el = inner();
      if (el) el.scrollTop = 0;
      heading()?.focus({ preventScroll: true });
    },
  );
}

/** After Back or Forward: where the coach left this step, once it is drawn. Call it before the step is drawn. */
export function restoreStep(state: unknown) {
  const kept = (state as { kept?: Kept } | null)?.kept;
  if (!kept) return;
  const isDrawn = drawn(heading());
  whenReady(
    () => isDrawn() && (kept.inner === 0 || (inner()?.scrollHeight ?? 0) > kept.inner),
    () => {
      window.scrollTo(0, kept.y);
      const el = inner();
      if (el) el.scrollTop = kept.inner;
    },
  );
}

/** Go to another step or match: a new history entry, then everyone listening reads the address again. */
export function navigate(href: string) {
  keepScroll();
  window.history.pushState(null, "", href);
  window.dispatchEvent(new Event(NAV_EVENT));
  freshStep();
}

/** A real link that stays in the page on a plain click; ctrl-click, middle click and the like are left to the browser. */
export const inPage = (go: () => void) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go();
};
