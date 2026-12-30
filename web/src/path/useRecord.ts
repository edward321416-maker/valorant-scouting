// The record of a match for a screen that needs it: its state, the try again, and what to announce when the games arrive.
import { useEffect, useLayoutEffect, useState } from "react";
import { useMatchRecord } from "./recordSource.ts";
import type { MatchRecord, RecordFor } from "./record.ts";
import { recordNotice } from "./recordStore.ts";
import { takeRetryFocus } from "./retryFocus.ts";

export function useRecord(series: string, prep: RecordFor) {
  const { state, retry } = useMatchRecord(series, prep);
  const [failedBefore, setFailedBefore] = useState(false);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (state.phase === "failed") setFailedBefore(true);
    if (state.phase === "ready" && failedBefore) setAnnounce("The games are there.");
  }, [state.phase, failedBefore]);
  const record: MatchRecord | null = state.phase === "ready" ? state.record : null;
  // "Try again" succeeded while its button held the focus: the games are drawn in the same commit and the button is gone, so the
  // focus goes to what took its place (the line "For us", the panel title, the title of the reasons). Nothing else moves it.
  useLayoutEffect(() => {
    if (!record) return;
    const slot = takeRetryFocus(series);
    if (!slot || (document.activeElement && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(slot === "why" ? "[data-step-heading]" : `[data-retry-target="${slot}"]`)?.focus({ preventScroll: true });
  }, [record, series]);
  const notice = recordNotice(state);
  return {
    record,
    notice,
    retry,
    /** A new try is on its way after a failure: the button is off. */
    busy: state.phase === "loading" && failedBefore,
    announce,
  };
}
