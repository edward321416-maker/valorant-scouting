// What the coach's page says while its match data loads, and which answer of which attempt it keeps. Pure, so it can be tested.
//  - No answer yet: "Loading…"; after SLOW_MS still none: "Still loading the match data…" with "Try again".
//  - An error: "Could not load the match data." with "Try again"; the reason (status and file) in small text, and the
//    PREP_DATA_DIR hint only on the dev server.
//  - "Try again" starts a new attempt without reloading. Once data is shown nothing replaces it. An answer older than one
//    already shown is dropped. Late data of an older attempt is still used while the newer one has not answered; a late
//    error of an older attempt is not (the newer one is still loading).

export const SLOW_MS = 8000;

/** A required file that did not load: its HTTP status, or null when no answer came (network) or the answer was not JSON. */
export class LoadError extends Error {
  readonly file: string;
  readonly status: number | null;
  constructor(file: string, status: number | null, problem: "status" | "network" | "unreadable") {
    super(problem === "status" ? `${status}: ${file}` : problem === "network" ? `No answer: ${file}` : `Not readable: ${file}`);
    this.name = "LoadError";
    this.file = file;
    this.status = status;
  }
}

export interface LoadView {
  text: string;
  /** Small muted line under the text (the reason of an error), or null. */
  detail: string | null;
  retry: boolean;
  role: "status" | "alert";
}

export const DEV_HINT = "Start the page with PREP_DATA_DIR set to the as-of folder.";

/** `error` is the message of the attempt's error (null while loading); `slow` is true once SLOW_MS passed without an answer. */
export function loadView(s: { error: string | null; slow: boolean; dev: boolean }): LoadView {
  if (s.error !== null) {
    const reason = s.error.trim() || "Unknown error";
    return { text: "Could not load the match data.", detail: s.dev ? `${reason}. ${DEV_HINT}` : reason, retry: true, role: "alert" };
  }
  if (s.slow) return { text: "Still loading the match data…", detail: null, retry: true, role: "status" };
  return { text: "Loading…", detail: null, retry: false, role: "status" };
}

export interface Attempts {
  /** The newest attempt started (1 for the first). */
  current: number;
  /** The newest attempt whose answer is on the page (0 for none). */
  shown: number;
  /** Data is on the page. */
  hasData: boolean;
}

/** Whether the answer of `attempt` (data when `ok`, else an error) goes on the page. */
export function keepAnswer(a: Attempts, attempt: number, ok: boolean): boolean {
  if (a.hasData) return false;
  if (attempt < a.shown) return false;
  return ok || attempt === a.current;
}
