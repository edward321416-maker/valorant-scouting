// Local detailed match_record.json store hook, kept separate from load.ts so the public summary build never pulls detail loaders.
import { useEffect, useSyncExternalStore } from "react";
import { fileUrl } from "../prep/files";
import type { RecordFor } from "./record.ts";
import { recordFetcher } from "./recordFetch.ts";
import { createRecordStore, type RecordState } from "./recordStore.ts";

const fetchRecordRaw = recordFetcher((url, signal) => fetch(url, { signal }), fileUrl);

export const recordStore = createRecordStore(fetchRecordRaw);

/** The record state of `series` and a "Try again" that asks for this file only. Asked for on mount; no other file is touched. */
export function useMatchRecord(series: string, prep: RecordFor): { state: RecordState; retry: () => void } {
  const state = useSyncExternalStore(recordStore.subscribe, () => recordStore.get(series));
  const cutoff = prep.as_of.cutoff_utc;
  useEffect(() => {
    recordStore.focus(series); // another match's awaited request is cancelled; the same match with another map is not a change
    recordStore.request(series, prep);
  }, [series, cutoff]);
  return { state, retry: () => recordStore.retry(series, prep) };
}
