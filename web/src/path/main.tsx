// Entry point for path.html: opponents -> maps -> five agents, and the numbers behind both.
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./path.css";
import type { MatchEntry } from "../matchLink";
import { usePrepAssets, type PrepAssets } from "../prep/assets";
import { loadList } from "../prep/files";
import { NAV_EVENT, entryNow, watchSteps } from "../prep/nav";
import { useLoad } from "../prep/useLoad";
import { Five } from "./Five.tsx";
import { loadMatch } from "./load";
import { Maps } from "./Maps";
import { Opponents } from "./Opponents";
import { hrefOf, readPlace, settle, type Place } from "./route";
import { State } from "./State";
import { WhyMaps } from "./WhyMaps";

function PathRoot() {
  const [place, setPlace] = useState<Place>(() => readPlace(window.location.search));
  const [entryId, setEntryId] = useState(entryNow);
  const assets = usePrepAssets();

  useEffect(() => {
    const read = () => {
      setPlace(readPlace(window.location.search));
      setEntryId(entryNow());
    };
    window.addEventListener("popstate", read);
    window.addEventListener(NAV_EVENT, read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener(NAV_EVENT, read);
    };
  }, []);

  const loadedList = useLoad(loadList);
  if (!loadedList.data) return <State view={loadedList.view} retry={loadedList.retry} entryId={entryId} />;

  const list = loadedList.data;
  const entry = place.match ? (list.find((m) => m.series === place.match) ?? null) : null;
  if (!entry) return <OpponentsScreen list={list} entryId={entryId} />;
  return <MatchScreen key={entry.series} entry={entry} place={place} entryId={entryId} assets={assets} />;
}

function OpponentsScreen({ list, entryId }: { list: readonly MatchEntry[]; entryId: string }) {
  useEffect(() => {
    const want = hrefOf({});
    if ((window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  });
  return <Opponents list={list} entryId={entryId} />;
}

function MatchScreen({
  entry,
  place,
  entryId,
  assets,
}: {
  entry: MatchEntry;
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const loadedMatch = useLoad(() => loadMatch(entry.series));
  const data = loadedMatch.data;
  const settled = data
    ? settle(place, {
        maps: data.prep.maps.map((m) => m.map),
        games: (m) => data.path?.maps[m]?.games ?? 0,
        habits: () => [],
        clips: () => [],
      })
    : null;
  const want = settled ? hrefOf(settled) : null;

  useEffect(() => {
    if (want && (window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [want]);

  if (!data || !settled) return <State view={loadedMatch.view!} retry={loadedMatch.retry} entryId={entryId} />;
  if (settled.map) {
    return <Five entry={entry} prep={data.prep} path={data.path} map={settled.map} why={settled.show === "why"} assets={assets} entryId={entryId} />;
  }
  if (settled.show === "why") return <WhyMaps entry={entry} prep={data.prep} entryId={entryId} />;
  return <Maps entry={entry} prep={data.prep} path={data.path} assets={assets} entryId={entryId} />;
}

watchSteps();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PathRoot />
  </StrictMode>,
);
