// A TEST PREVIEW of the summary-only path, built by web/vite.summary.config.ts into a folder outside the repository. It is
// plain headless markup (a table, a button, links): no theme, no layout, NOT a design of any public screen. It only proves the
// path: which files it asks for, what it shows for good, empty, malformed and failed answers, retries and navigation.
// It knows ONLY a slot (a throwaway test label) and that slot's map names, from <base>/data/slots.json, and asks for
// <base>/data/<slot>/match_record_summary.json. It never reads a match, a prep, a cutoff, a team or a date, and shows none.
import { StrictMode, useEffect, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { SUMMARY_FILE, summaryOn, type SummaryFor } from "../../../src/path/summary.ts";
import { summaryFetcher } from "../../../src/path/summaryFetch.ts";
import { createSummaryStore, summaryNotice } from "../../../src/path/summaryStore.ts";
import { useSummary } from "../../../src/path/useSummary.ts";

const url = (name: string) => `./data/${name}`;
const fetchSummary = summaryFetcher((u) => fetch(u, { cache: "no-store" }), url);
const store = createSummaryStore(fetchSummary);

interface Slot {
  slot: string;
  maps: string[];
}

const slotNow = () => new URLSearchParams(window.location.search).get("slot") ?? "";

function Summary({ slot }: { slot: Slot }) {
  const ctx: SummaryFor = { maps: slot.maps.map((map) => ({ map })) };
  const { state, retry } = useSummary(store, slot.slot, ctx);
  const notice = summaryNotice(state);
  return (
    <section data-slot={slot.slot}>
      <h1>Summary</h1>
      {notice ? (
        <p role={notice.role} data-part="notice">
          {notice.text} {notice.retry ? <button type="button" onClick={retry}>Try again</button> : null}
        </p>
      ) : state.phase === "ready" ? (
        <table data-part="summary">
          <thead><tr><th>Map</th><th>Us</th><th>Them</th></tr></thead>
          <tbody>
            {slot.maps.map((map) => {
              const say = (c: ReturnType<typeof summaryOn>) => (!c.known ? "not known" : c.rate === null ? "no games" : `${c.rate}% map wins, ${c.games} ${c.games === 1 ? "game" : "games"}`);
              return (
                <tr key={map} data-map={map}><td>{map}</td><td data-side="us">{say(summaryOn(state.summary.us, map))}</td><td data-side="them">{say(summaryOn(state.summary.them, map))}</td></tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

function Root() {
  const [now, setNow] = useState(slotNow);
  const [list, setList] = useState<Slot[] | null>(null);
  useEffect(() => {
    const on = () => setNow(slotNow());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  useEffect(() => {
    fetch(url("slots.json"), { cache: "no-store" }).then((r) => r.json()).then(setList, () => setList([]));
  }, []);
  const go = (to: string) => (e: MouseEvent) => {
    e.preventDefault();
    window.history.pushState({}, "", `?slot=${to}`);
    setNow(to);
  };
  const chosen = list?.find((s) => s.slot === now);
  return (
    <main>
      <nav aria-label="Slots">
        {(list ?? []).map((s) => (
          <a key={s.slot} href={`?slot=${s.slot}`} onClick={go(s.slot)}>{s.slot}</a>
        ))}
      </nav>
      {chosen ? <Summary key={chosen.slot} slot={chosen} /> : <p>{now && list ? "No such slot" : "Pick a slot."}</p>}
      <p hidden data-file={SUMMARY_FILE} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
