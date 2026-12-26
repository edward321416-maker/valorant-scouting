// Entry point for path.html: opponents, maps, five agents, and each player's habit with its numbers and video.
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./path.css";
import type { MatchEntry } from "../matchLink";
import { usePrepAssets, type PrepAssets } from "../prep/assets";
import { loadList } from "../prep/files";
import { NAV_EVENT, entryNow, watchSteps } from "../prep/nav";
import { BUILT_IN_RECORDINGS } from "../prep/recordings";
import { loadRecordings, recordingsKey } from "../prep/scenes";
import { browserStorage } from "../prep/store";
import { useLoad } from "../prep/useLoad";
import { Five } from "./Five.tsx";
import { Habit } from "./Habit.tsx";
import { loadMatch } from "./load";
import { Maps } from "./Maps";
import { Opponents } from "./Opponents";
import { alsoSeen, clipsOf, habitsOn } from "./habits.ts";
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
  const recordings = useMemo(
    () => ({ ...BUILT_IN_RECORDINGS, ...loadRecordings(browserStorage(), recordingsKey(entry.series)) }),
    [entry.series],
  );

  const settled = data
    ? settle(place, {
        maps: data.prep.maps.map((m) => m.map),
        games: (m) => data.path?.maps[m]?.games ?? 0,
        habits: (m) => habitsOn(m, data.path, data.habits).map((h) => h.player.id),
        clips: (m, player) => {
          const h = habitsOn(m, data.path, data.habits).find((x) => x.player.id === player);
          return h ? clipsOf(h, data.scenes, recordings).map((c) => c.id) : [];
        },
        sheet: false,
        players: [],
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
    const mapHabits = habitsOn(settled.map, data.path, data.habits);
    if (settled.habit) {
      const habit = mapHabits.find((h) => h.player.id === settled.habit);
      if (habit) {
        const clips = clipsOf(habit, data.scenes, recordings);
        return (
          <Habit
            entry={entry}
            prep={data.prep}
            path={data.path}
            map={settled.map}
            habit={habit}
            mapHabits={mapHabits}
            clips={clips}
            show={settled.show}
            clipId={settled.clip}
            assets={assets}
            entryId={entryId}
          />
        );
      }
    }
    const extraHabits = alsoSeen(settled.map, data.path, data.habits);
    return (
      <Five
        entry={entry}
        prep={data.prep}
        path={data.path}
        map={settled.map}
        why={settled.show === "why"}
        mapHabits={mapHabits}
        extraHabits={extraHabits}
        assets={assets}
        entryId={entryId}
      />
    );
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
