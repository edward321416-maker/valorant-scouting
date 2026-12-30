// The one request of the summary path: `<key>/match_record_summary.json`, where `key` is what the caller chose (a path segment of
// letters, digits, dot-free dashes and underscores; anything else is refused before any request). Nothing else is asked for, and
// there is no second name to fall back to: a failed answer is a failed load.
import { LoadError } from "../prep/loadState.ts";
import { SUMMARY_FILE } from "./summary.ts";

const SAFE_KEY = /^[A-Za-z0-9_-]{1,64}$/;

export function summaryFetcher(fetchFn: (url: string) => Promise<Response>, fileUrl: (name: string) => string) {
  return async function fetchSummaryRaw(key: string): Promise<unknown> {
    const name = `${key}/${SUMMARY_FILE}`;
    if (!SAFE_KEY.test(key)) throw new LoadError(name, null, "unreadable");
    let res: Response;
    try {
      res = await fetchFn(fileUrl(name));
    } catch {
      throw new LoadError(name, null, "network");
    }
    if (!res.ok) throw new LoadError(name, res.status, "status");
    try {
      return await res.json();
    } catch {
      throw new LoadError(name, res.status, "unreadable");
    }
  };
}
