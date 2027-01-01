import { useLayoutEffect, useSyncExternalStore } from "react";
import { browserStorage } from "../prep/store";
import { createDraft, fixtureKey, type Fixture } from "./coachDraft";
import { createSheetDraft } from "./coachSheetDraft";

// Keep unsaved edits across in-app navigation even when local storage is blocked.
const drafts = new Map<string, ReturnType<typeof createDraft>>();
export function useCoachDraft(fixture: Fixture) {
  const key = fixtureKey(fixture);
  let draft = drafts.get(key);
  if (!draft) {
    draft = createDraft(fixture, browserStorage(), navigator.locks);
    drafts.set(key, draft);
  }
  const state = useSyncExternalStore(draft.subscribe, draft.snapshot);
  useLayoutEffect(() => {
    const { refresh } = draft;
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === key) refresh();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", refresh);
    refresh();
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", refresh);
    };
  }, [draft, key]);
  return { ...state, save: draft.save };
}

// The same for answer sheets. The drafts, and with them the undo steps, outlast going to another page and back.
const sheets = new Map<string, ReturnType<typeof createSheetDraft>>();
export function useCoachSheets(fixture: Fixture) {
  const key = fixtureKey(fixture);
  let draft = sheets.get(key);
  if (!draft) {
    draft = createSheetDraft(fixture, browserStorage(), navigator.locks);
    sheets.set(key, draft);
  }
  const state = useSyncExternalStore(draft.subscribe, draft.snapshot);
  useLayoutEffect(() => {
    const { refresh, heard } = draft;
    const changed = (event: StorageEvent) => heard(event.key);
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", refresh);
    refresh();
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", refresh);
    };
  }, [draft]);
  const { save, press, configure, undo, reset, copy } = draft;
  return { ...state, save, press, configure, undo, reset, copy };
}
