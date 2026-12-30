import { useLayoutEffect, useSyncExternalStore } from "react";
import { browserStorage } from "../prep/store";
import { createDraft, fixtureKey, type Fixture } from "./coachDraft";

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
