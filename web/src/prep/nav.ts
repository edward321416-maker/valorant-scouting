// Moving between the steps of match prep inside the page. Each step (and each match) is an entry of the browser's
// history: Back and Forward go one step. While a step is on screen, its scroll position is kept for its history entry,
// so Back and Forward show a step where the coach left it, whichever way it was left; a step without a kept position
// starts at its top. Either way the focus goes to the step's heading, without scrolling.
//
// The position and focus are put in place when the step is really on screen: every step (and every view without a
// step: the sheet, After the match, a player's page) calls stepShown(entry) from an effect, with the id of the history
// entry it has drawn. Only the entry the move was for acts, however long the match takes to load, and a render that
// still draws the old entry does nothing.
import type { MouseEvent } from "react";

export const NAV_EVENT = "prep:navigate";
type Kept = { y: number; inner: number };

/**
 * The scrolling part of a step on a PC: the grid of opponents or maps, the map's panel (its list, or the open habit),
 * the sheet or After the match. Only one is on the page at a time; on a phone the page itself scrolls.
 */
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
/** The id of the history entry the address shows now. */
export const entryNow = () => entryId();

/** What to do once the entry `entry` is drawn: put its kept position (or its top) and focus its heading. */
/** `restore`: the step is one the person came back to (Back, Forward, or a link that says so): the focus goes to what they had
 *  chosen there (an element marked `data-step-focus`, the open map card of the veto) instead of the heading. */
let pending: { entry: string; kept: Kept | null; restore: boolean } | null = null;

function onScroll() {
  if (current) kept.set(current, here());
}

/** The old step is still on screen when popstate arrives: keep where it was, then wait for the step of the entry. */
function onPop(e: PopStateEvent) {
  if (current) kept.set(current, here());
  current = entryId();
  pending = { entry: current, kept: kept.get(current) ?? (e.state as { kept?: Kept } | null)?.kept ?? null, restore: true };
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

function put(k: Kept | null, restore = false) {
  (restore ? document.querySelector<HTMLElement>("[data-step-focus]") : null)?.focus({ preventScroll: true });
  if (!restore || document.activeElement?.hasAttribute("data-step-focus") !== true) heading()?.focus({ preventScroll: true });
  window.scrollTo(0, k?.y ?? 0);
  const el = inner();
  if (el) el.scrollTop = k?.inner ?? 0;
}

/**
 * Call from an effect of every render of a step or view (useLayoutEffect, so the position is set before it is
 * painted), with the id of the history entry it draws. Does something only once after a move, and only for the entry
 * the move was for.
 */
export function stepShown(entry: string) {
  if (!pending || pending.entry !== entry) return;
  const { kept: k, restore } = pending;
  pending = null;
  put(k, restore);
}

const same = (a: string, b: string) => a.replace(/\?$/, "") === b.replace(/\?$/, "");

/** Go to another step or match: a new history entry, then everyone listening reads the address again. */
export function navigate(href: string, opts: { restore?: boolean } = {}) {
  if ((window.history.state as { transient?: boolean } | null)?.transient) {
    leaveFor(href);
    return;
  }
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
  const from = window.location.href;
  current = newId();
  window.history.pushState({ id: current, from }, "", to);
  pending = { entry: current, kept: null, restore: !!opts.restore };
  window.dispatchEvent(new Event(NAV_EVENT));
}

/**
 * Change the address without leaving the screen (a map's panel opening, closing or changing): a new entry, or with `replace`
 * the present one. No scroll and no focus move, so the pressed card keeps its focus. Back returns to the entry before.
 */
export function stayAt(href: string, replace: boolean) {
  const to = new URL(href, window.location.href).href;
  if (same(to, window.location.href)) return;
  if (replace) {
    window.history.replaceState(window.history.state, "", to);
  } else {
    const k = here();
    kept.set(current, k);
    window.history.replaceState({ ...(window.history.state ?? {}), kept: k }, "", window.location.href);
    const from = window.location.href;
    current = newId();
    window.history.pushState({ id: current, from }, "", to);
  }
  window.dispatchEvent(new Event(NAV_EVENT));
}

/**
 * Done with a form: on to the screen it belongs to, without a step for the form. When the form was opened on that
 * screen this is a step back, so Back never shows the same screen twice; else the screen takes the form's place.
 */
export function leaveFor(href: string) {
  const to = new URL(href, window.location.href).href;
  const from = (window.history.state as { from?: string } | null)?.from;
  // One entry only: there is nothing to go back to, whatever the entry says.
  if (from && same(from, to) && window.history.length > 1) {
    window.history.back();
    return;
  }
  current = newId();
  window.history.replaceState({ id: current }, "", to);
  pending = { entry: current, kept: null, restore: false };
  window.dispatchEvent(new Event(NAV_EVENT));
}

/** A real link that stays in the page on a plain click; ctrl-click, middle click and the like are left to the browser. */
export const inPage = (go: () => void) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go();
};
