// The state of match_record_summary.json, one per key (the chosen context). Pure and free of the browser: the transport comes in from outside,
// so node tests drive it with deferred fixtures. Rules (spec 5.11, 04-record-failure-acceptance):
//  - an answer goes only to the entry of the key it was asked for: a late answer never shows under another key;
//  - "Try again" asks for this file only; it does nothing while an answer is awaited (one press, one request);
//  - a failure is not kept as an answer: every visit and every press asks again; a good record is kept for the visit;
//  - which answer of which attempt counts follows keepAnswer (loadState.ts), the same as the other loads.
import { keepAnswer, type Attempts } from "../prep/loadState.ts";
import { readRecordSummary, type RecordSummary, type SummaryFor } from "./summary.ts";

export type SummaryState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "failed"; error: string }
  | { phase: "ready"; summary: RecordSummary };

const IDLE: SummaryState = { phase: "idle" };

interface Entry {
  state: SummaryState;
  tries: Attempts;
}

export interface SummaryStore {
  get(key: string): SummaryState;
  /** Ask for the record unless it is ready or already awaited (a mount, a visit). */
  request(key: string, ctx: SummaryFor): void;
  /** "Try again": only a failed record asks again. */
  retry(key: string, ctx: SummaryFor): void;
  subscribe(listener: () => void): () => void;
}

/** `fetchRaw` returns the parsed JSON of the match's match_record_summary.json or rejects with a LoadError. */
export function createSummaryStore(fetchRaw: (key: string) => Promise<unknown>): SummaryStore {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function start(key: string, ctx: SummaryFor) {
    const entry = entries.get(key) ?? { state: IDLE, tries: { current: 0, shown: 0, hasData: false } };
    entries.set(key, entry);
    const attempt = ++entry.tries.current;
    entry.state = { phase: "loading" };
    const answer = (ok: boolean, state: SummaryState) => {
      if (!keepAnswer(entry.tries, attempt, ok)) return;
      entry.tries.shown = attempt;
      entry.tries.hasData = ok;
      entry.state = state;
      emit();
    };
    fetchRaw(key).then(
      (raw) => {
        let state: SummaryState;
        try {
          state = { phase: "ready", summary: readRecordSummary(raw, key, ctx) };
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
    get: (key) => entries.get(key)?.state ?? IDLE,
    request(key, ctx) {
      const phase = this.get(key).phase;
      if (phase === "idle" || phase === "failed") start(key, ctx);
    },
    retry(key, ctx) {
      if (this.get(key).phase === "failed") start(key, ctx);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** What a part that needs the record says in its place (wording provisional, spec 5.11): nothing once ready. */
export function summaryNotice(state: SummaryState): { text: string; detail: string | null; retry: boolean; role: "status" | "alert" } | null {
  if (state.phase === "ready") return null;
  if (state.phase === "failed") return { text: state.error.trim() || "Unknown error", detail: null, retry: true, role: "alert" };
  return { text: "Loading games", detail: null, retry: false, role: "status" };
}
