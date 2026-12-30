// Public summary-only adapter: aliased in place of recordAdapter.ts by vite.public.config.ts.
// Imports ONLY the strict summary reader/store (rate + games count per map). Never touches detail loaders, scores, dates or rosters.
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { fileUrl } from "../prep/files";
import type { MatchPrep } from "../prep/model";
import { takeRetryFocus } from "./retryFocus.ts";
import type { RateShare, RateWord, ScreenRecord, ScreenRecordResult, ScreenSide } from "./screenRecord";
import { sideRoundsShare } from "./sideRounds.ts";
import { summaryOn, type RecordSummary } from "./summary.ts";
import { summaryFetcher } from "./summaryFetch.ts";
import { createSummaryStore, summaryNotice } from "./summaryStore.ts";
import { useSummary } from "./useSummary.ts";

const fetchSummaryRaw = summaryFetcher((url) => fetch(url), fileUrl);
const publicSummaryStore = createSummaryStore(fetchSummaryRaw);

function shareFrom(side: RecordSummary["us"], map: string): RateShare | null {
  const c = summaryOn(side, map);
  if (!c.known || c.games === 0 || c.rate === null) return null;
  return { pct: c.rate, games: c.games };
}

function wordFromSummary(us: RecordSummary["us"], them: RecordSummary["them"], map: string): RateWord {
  const a = summaryOn(us, map);
  const b = summaryOn(them, map);
  const none = { us: null, them: null };
  if (!a.known || !b.known) return { text: "Too few games", kind: "few", ...none };
  if (a.games === 0 && b.games === 0) return { text: "Neither plays it", kind: "off", ...none };
  if (a.games === 0) return { text: "We don't play it", kind: "off", ...none };
  if (b.games === 0) return { text: "They don't play it", kind: "off", ...none };
  const sa = a.games >= 2 && a.rate !== null ? { pct: a.rate, games: a.games } : null;
  const sb = b.games >= 2 && b.rate !== null ? { pct: b.rate, games: b.games } : null;
  if (!sa || !sb) return { text: "Too few games", kind: "few", us: sa, them: sb };
  if (sa.pct - sb.pct >= 5) return { text: "We win more", kind: "us", us: sa, them: sb };
  if (sb.pct - sa.pct >= 5) return { text: "They win more", kind: "them", us: sa, them: sb };
  return { text: "Even", kind: "even", us: sa, them: sb };
}

function summarySide(side: RecordSummary["us"]): ScreenSide {
  return {
    rate: (map) => shareFrom(side, map),
    missing: (map) => (summaryOn(side, map).known ? "No games" : "Not known"),
    confirmed: () => null,
    excluded: () => null,
    latestFive: () => null,
    isOtherRoster: () => false,
    leftOutTotal: () => 0,
    headline: (map, team) => {
      const c = summaryOn(side, map);
      if (!c.known) return `${team}: map win rate not known`;
      if (c.games === 0 || c.rate === null) return `${team}: no games on ${map}`;
      return `${team}: ${c.rate}% across ${c.games} ${c.games === 1 ? "map" : "maps"}`;
    },
    sideRounds: (map) => {
      const c = summaryOn(side, map);
      return c.known ? sideRoundsShare(c.rounds, c.games) : null;
    },
  };
}

function adaptSummary(summary: RecordSummary): ScreenRecord {
  return {
    mode: "summary",
    opponentFive: (map) => {
      const cell = summaryOn(summary.them, map);
      return cell.known && !cell.games ? "empty" : cell.composition ?? null;
    },
    us: summarySide(summary.us),
    them: summarySide(summary.them),
    word: (map) => wordFromSummary(summary.us, summary.them, map),
    meetings: () => null,
  };
}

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
