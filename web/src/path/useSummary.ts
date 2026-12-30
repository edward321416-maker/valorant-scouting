// The summary of a chosen context for a part that needs it: its state and a "Try again" for this one file. The store comes in from
// outside (a test or preview build makes one with its own fetch); nothing here imports load.ts, record.ts or the detailed fetch.
import { useEffect, useSyncExternalStore } from "react";
import type { SummaryFor } from "./summary.ts";
import { type SummaryState, type SummaryStore } from "./summaryStore.ts";

export function useSummary(store: SummaryStore, key: string, ctx: SummaryFor): { state: SummaryState; retry: () => void } {
  const state = useSyncExternalStore(store.subscribe, () => store.get(key));
  const maps = ctx.maps.map((m) => m.map).join(",");
  useEffect(() => {
    store.request(key, ctx);
  }, [store, key, maps]);
  return { state, retry: () => store.retry(key, ctx) };
}
