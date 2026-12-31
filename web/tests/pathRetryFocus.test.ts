// Where the focus goes after "Try again" (retryFocus.ts) and what the button does while it waits (parts.tsx). The browser run is
// tests/browser/retry-focus.check.js; these are the parts that need no browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { retryLostFocus, takeRetryFocus } from "../src/path/retryFocus.ts";

const src = (f: string) => readFileSync(new URL(`../src/path/${f}`, import.meta.url), "utf8");

test("a lost focus is handed over once, for the same match only", () => {
  retryLostFocus("panel", "900001");
  assert.equal(takeRetryFocus("900002"), null, "another match never takes it");
  assert.equal(takeRetryFocus("900001"), null, "and asking cleared it");
  retryLostFocus("line", "900001");
  assert.equal(takeRetryFocus("900001"), "line");
  assert.equal(takeRetryFocus("900001"), null, "once");
});

test("a lost focus is gone after the commit that dropped it (a later answer takes nothing)", async () => {
  retryLostFocus("why", "900001");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(takeRetryFocus("900001"), null);
});

test("the button waits with aria-disabled, never `disabled` (a disabled button drops the focus)", () => {
  const parts = src("parts.tsx");
  const retry = parts.slice(parts.indexOf("export function Retry("), parts.indexOf("export function Way"));
  assert.ok(/aria-disabled=/.test(retry), "aria-disabled on the button");
  assert.ok(!/(?<![-\w])disabled=/.test(retry), "no disabled attribute");
  assert.ok(/onClick=\{busy \? undefined : retry\}/.test(retry), "a press while busy does nothing");
  assert.ok(/retry__btn\[aria-disabled="true"\]/.test(src("path.css")), "the off look follows aria-disabled");
});

test("every Try again names its slot and its match, and each slot has a target to move to", () => {
  for (const f of ["Veto.tsx", "VetoWhy.tsx"]) assert.ok(/slot=/.test(src(f)) && /series=\{entry\.series\}/.test(src(f)), f);
  const veto = src("Veto.tsx");
  assert.ok(/data-retry-target="line"/.test(veto));
  assert.ok(/<RecordPanel /.test(veto));
  assert.ok(/tabIndex=\{-1\} data-retry-target="panel"/.test(src("CoachStats.tsx")));
  assert.ok(/data-retry-target="composition"/.test(src("MapAgents.tsx")));
  assert.ok(/tabIndex=\{-1\}/.test(veto));
  assert.ok(/data-step-heading/.test(src("parts.tsx")), "the title of the reasons screen is the target of slot why");
});
