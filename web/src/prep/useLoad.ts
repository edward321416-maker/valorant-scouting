// Shared loading hook for match-prep pages: loading, slow and failed states with retry (./loadState.ts).
// Draws nothing itself so each page can render its own loading and error markup.
import { useEffect, useRef, useState } from "react";
import { SLOW_MS, keepAnswer, loadView, type Attempts, type LoadView } from "./loadState";

export type Loaded<T> = { data: T; view: null; retry: () => void } | { data: null; view: LoadView; retry: () => void };

/** Loading, slow and failed states with a retry (./loadState.ts). A late answer is dropped once the caller is gone. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(1);
  // Which answer goes on the page (see loadState.ts): kept in a ref so a late answer reads the newest state.
  const tries = useRef<Attempts>({ current: 1, shown: 0, hasData: false });
  // Is the page still there? Its own effect, so "Try again" (a new attempt) does not silence an older one: only leaving
  // the page does. Set again on mount, so StrictMode's second mount works too.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    const answer = (ok: boolean, apply: () => void) => {
      if (!mounted.current || !keepAnswer(tries.current, attempt, ok)) return;
      tries.current.shown = attempt;
      tries.current.hasData = ok;
      apply();
    };
    load().then(
      (x) =>
        answer(true, () => {
          setErr(null);
          setData(x);
        }),
      (e: unknown) => answer(false, () => setErr(e instanceof Error ? e.message : String(e))),
    );
    // Only the timer stops: an earlier attempt's late data is still used if nothing newer has answered.
    return () => window.clearTimeout(timer);
  }, [attempt]);
  const retry = () => {
    // Counted at once, so an older error that lands before the new attempt starts is already dropped.
    const next = tries.current.current + 1;
    tries.current.current = next;
    setErr(null);
    setAttempt(next);
  };
  if (data !== null) return { data, view: null, retry };
  return { data: null, view: loadView({ error: err, slow, dev: import.meta.env.DEV }), retry };
}
