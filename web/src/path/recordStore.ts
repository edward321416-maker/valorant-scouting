// The state of match_record.json, one per match (series). Pure and free of the browser: the transport comes in from outside,
// so node tests drive it with deferred fixtures. Rules (spec 5.11, 04-record-failure-acceptance):
//  - an answer goes only to the entry of the match it was asked for: a late answer never shows under another match;
//  - "Try again" asks for this file only; it does nothing while an answer is awaited (one press, one request);
//  - a failure is not kept as an answer: every visit and every press asks again; a good record is kept for the visit;
//  - which answer of which attempt counts follows keepAnswer (loadState.ts), the same as the other loads.
import { keepAnswer, type Attempts } from "../prep/loadState.ts";
import { readMatchRecord, type MatchRecord, type RecordFor } from "./record.ts";

export type RecordState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "failed"; error: string }
  | { phase: "ready"; record: MatchRecord };

const IDLE: RecordState = { phase: "idle" };

interface Entry {
  state: RecordState;
  tries: Attempts;
  /** The request in flight, so that leaving the match can cancel it. */
  pending: AbortController | null;
  /** Attempts up to this number were cancelled: their answers, good or bad, are dropped. */
  cancelled: number;
}

export interface RecordStore {
  get(series: string): RecordState;
  /** Ask for the record unless it is ready or already awaited (a mount, a visit). */
  request(series: string, prep: RecordFor): void;
  /** "Try again": only a failed record asks again. */
  retry(series: string, prep: RecordFor): void;
  /** The match now on screen. Awaited requests of any OTHER match are cancelled (their answers are dropped, they ask again on the
   *  next visit); a ready record is kept. Changing the map of the same match is not a change of match: nothing is cancelled. */
  focus(series: string): void;
  subscribe(listener: () => void): () => void;
}

/** `fetchRaw` returns the parsed JSON of the match's match_record.json or rejects with a LoadError. */
export function createRecordStore(fetchRaw: (series: string, signal?: AbortSignal) => Promise<unknown>): RecordStore {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function start(series: string, prep: RecordFor) {
    const entry = entries.get(series) ?? { state: IDLE, tries: { current: 0, shown: 0, hasData: false }, pending: null, cancelled: 0 };
    entries.set(series, entry);
    const attempt = ++entry.tries.current;
    entry.state = { phase: "loading" };
    const control = new AbortController();
    entry.pending = control;
    const answer = (ok: boolean, state: RecordState) => {
      if (attempt <= entry.cancelled) return;
      if (entry.pending === control) entry.pending = null;
      if (!keepAnswer(entry.tries, attempt, ok)) return;
      entry.tries.shown = attempt;
      entry.tries.hasData = ok;
      entry.state = state;
      emit();
    };
    fetchRaw(series, control.signal).then(
      (raw) => {
        let state: RecordState;
        try {
          state = { phase: "ready", record: readMatchRecord(raw, series, prep) };
        } catch (e) {
          return answer(false, { phase: "failed", error: e instanceof Error ? e.message : String(e) });
        }
        answer(true, state);
      },
      (e: unknown) => answer(false, { phase: "failed", error: e instanceof Error ? e.message : String(e) }),
    );
    emit();
  }

  return {
    get: (series) => entries.get(series)?.state ?? IDLE,
    request(series, prep) {
      const phase = this.get(series).phase;
      if (phase === "idle" || phase === "failed") start(series, prep);
    },
    retry(series, prep) {
      if (this.get(series).phase === "failed") start(series, prep);
    },
    focus(series) {
      let changed = false;
      for (const [other, entry] of entries) {
        if (other === series || entry.state.phase !== "loading") continue;
        entry.cancelled = entry.tries.current;
        entry.pending?.abort();
        entry.pending = null;
        entry.state = IDLE;
        changed = true;
      }
      if (changed) emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** What a part that needs the record says in its place (wording provisional, spec 5.11): nothing once ready. */
export function recordNotice(state: RecordState): { text: string; detail: string | null; retry: boolean; role: "status" | "alert" } | null {
  if (state.phase === "ready") return null;
  if (state.phase === "failed") return { text: state.error.trim() || "Unknown error", detail: null, retry: true, role: "alert" };
  return { text: "Loading games", detail: null, retry: false, role: "status" };
}
