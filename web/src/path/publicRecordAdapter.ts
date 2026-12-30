// Public summary-only adapter: aliased in place of recordAdapter.ts by vite.public.config.ts.
// Imports ONLY the strict summary reader/store (rate + games count per map). Never touches detail loaders, scores, dates or rosters.
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { fileUrl } from "../prep/files";
import type { MatchPrep } from "../prep/model";
import { takeRetryFocus } from "./retryFocus.ts";
import type { ScreenRecordResult } from "./screenRecord";
import { adaptSummary } from "./summaryRecord.ts";
import { summaryFetcher } from "./summaryFetch.ts";
import { createSummaryStore, summaryNotice } from "./summaryStore.ts";
import { useSummary } from "./useSummary.ts";

const fetchSummaryRaw = summaryFetcher((url) => fetch(url), fileUrl);
const publicSummaryStore = createSummaryStore(fetchSummaryRaw);

export function useScreenRecord(series: string, prep: MatchPrep): ScreenRecordResult {
  const { state, retry } = useSummary(publicSummaryStore, series, prep);
  const [failedBefore, setFailedBefore] = useState(false);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (state.phase === "failed") setFailedBefore(true);
    if (state.phase === "ready" && failedBefore) setAnnounce("The map summary is ready.");
  }, [state.phase, failedBefore]);
  const summary = state.phase === "ready" ? state.summary : null;
  useLayoutEffect(() => {
    if (!summary) return;
    const slot = takeRetryFocus(series);
    if (!slot || (document.activeElement && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(slot === "why" ? "[data-step-heading]" : `[data-retry-target="${slot}"]`)?.focus({ preventScroll: true });
  }, [summary, series]);
  const record = useMemo(() => (summary ? adaptSummary(summary) : null), [summary]);
  const notice = summaryNotice(state);
  return {
    record,
    notice,
    retry,
    busy: state.phase === "loading" && failedBefore,
    announce,
  };
}
