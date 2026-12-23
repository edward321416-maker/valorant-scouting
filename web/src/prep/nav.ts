// Moving between the steps of match prep inside the page. Each step (and each match) is an entry of the browser's
// history: Back and Forward go one step. While a step is on screen, its scroll position is kept for its history entry,
// so Back and Forward show a step where the coach left it, whichever way it was left; a step without a kept position
// starts at its top. Either way the focus goes to the step's heading, without scrolling.
//
// The position and focus are put in place when the step is really on screen: the page calls stepShown() from an
// effect of the step, after it is drawn with its data (however long the match takes to load), not after a number of
// frames.
import type { MouseEvent } from "react";

export const NAV_EVENT = "prep:navigate";
type Kept = { y: number; inner: number };

/** The scrolling part of a step (the grid of opponents or maps, or the page itself on a phone). */
const inner = () => document.querySelector<HTMLElement>("[data-scroll]");
const heading = () => document.querySelector<HTMLElement>("[data-step-heading]");
const here = (): Kept => ({ y: window.scrollY, inner: inner()?.scrollTop ?? 0 });

// Every history entry of the page gets an id in its state; the positions are kept per id for this visit (and in the
// entry's own state when a link leaves it, so a reload still finds them).
const kept = new Map<string, Kept>();
let seq = 0;
const newId = () => `${Date.now().toString(36)}.${++seq}`;
function entryId(): string {
  const state = window.history.state as { id?: string } | null;
  if (state?.id) return state.id;
  const id = newId();
  window.history.replaceState({ ...(state ?? {}), id }, "", window.location.href);
  return id;
}
let current = "";

/**
 * What to do once the next step is on screen. `before` is the heading that was on screen when the step was left: as
 * long as it is still there, the old step is still drawn.
 */
let pending: { kept: Kept | null; before: Element | null } | null = null;

function onScroll() {
  if (current) kept.set(current, here());
}

/** The old step is still on screen when popstate arrives: keep where it was, then wait for the step of the entry. */
function onPop(e: PopStateEvent) {
  if (current) kept.set(current, here());
  current = entryId();
  pending = { kept: kept.get(current) ?? (e.state as { kept?: Kept } | null)?.kept ?? null, before: heading() };
}

let watching = false;
/** Once, before the page is drawn: its popstate listener must run before the page's own. */
export function watchSteps() {
  if (watching) return;
  watching = true;
  if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  current = entryId();
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  window.addEventListener("popstate", onPop);
}

function put(k: Kept | null) {
  heading()?.focus({ preventScroll: true });
  window.scrollTo(0, k?.y ?? 0);
  const el = inner();
  if (el) el.scrollTop = k?.inner ?? 0;
}

/**
 * Call from an effect of every render of a step (useLayoutEffect, so the position is set before it is painted). Does
 * something only once after a move, and only when the step on screen is the new one.
 */
export function stepShown() {
  if (!pending) return;
  const h = heading();
  if (h && h === pending.before) return;
  const k = pending.kept;
  pending = null;
  put(k);
}

const same = (a: string, b: string) => a.replace(/\?$/, "") === b.replace(/\?$/, "");

/** Go to another step or match: a new history entry, then everyone listening reads the address again. */
export function navigate(href: string) {
  const to = new URL(href, window.location.href).href;
  // Already there (the top bar's "Match prep" on the first step): no second entry, just the top of the step.
  if (same(to, window.location.href)) {
    put(null);
    return;
  }
  if (current) {
    const k = here();
    kept.set(current, k);
    window.history.replaceState({ ...(window.history.state ?? {}), kept: k }, "", window.location.href);
  }
  current = newId();
  window.history.pushState({ id: current }, "", to);
  pending = { kept: null, before: heading() };
  window.dispatchEvent(new Event(NAV_EVENT));
}

/** A real link that stays in the page on a plain click; ctrl-click, middle click and the like are left to the browser. */
export const inPage = (go: () => void) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go();
};
