// The request for match_record.json, apart from the browser globals so that node tests can drive it with a fake fetch.
// It asks for this one file only, and says what went wrong in the words of the other loads (LoadError).
import { LoadError } from "../prep/loadState.ts";

/** `fileUrl` turns "<series>/match_record.json" into the address; `fetchFn` is fetch. */
export function recordFetcher(fetchFn: (url: string, signal?: AbortSignal) => Promise<Response>, fileUrl: (name: string) => string) {
  return async function fetchRecordRaw(series: string, signal?: AbortSignal): Promise<unknown> {
    const name = `${series}/match_record.json`;
    let res: Response;
    try {
      res = await fetchFn(fileUrl(name), signal);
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
