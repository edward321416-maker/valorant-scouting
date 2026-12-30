// Entry point for path.html: opponents, maps, five agents, and each player's habit with its numbers and video.
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./path.css";
import { lineupNote, type MatchEntry } from "../matchLink";
import { usePrepAssets, type PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import { hashChangeNeedsReload } from "../prep/link";
import { C9_PLAYERS } from "../prep/names";
import { NAV_EVENT, entryNow, watchSteps } from "../prep/nav";
import { BUILT_IN_RECORDINGS } from "../prep/recordings";
import { loadRecordings, recordingsKey } from "../prep/scenes";
import { browserStorage } from "../prep/store";
import { useLoad } from "../prep/useLoad";
import { After } from "./After.tsx";
import { AfterMaps } from "./AfterMaps";
import { AllTeams } from "./AllTeams";
import { Five } from "./Five.tsx";
import { Habit } from "./Habit.tsx";
import { LinkPage } from "./LinkPage";
import { lookBack } from "./after.ts";
import { loadMatch, loadMatches, loadTable, loadTeam, type LoadedMatch } from "./load";
import { Maps } from "./Maps";
import { Opponents } from "./Opponents";
import { alsoSeen, clipsOf, habitsOn } from "./habits.ts";
import { shortTeam } from "./names";
import { hrefOf, readPlace, settle, settleTeams, type Place } from "./route";
import { Sheet } from "./Sheet";
import { ScrimLinkPage } from "./scrims/ScrimLinkPage";
import { ScrimsScreen } from "./scrims/ScrimsApp";
import { State } from "./State";
import { teamMaps, type League, type Table, type Team } from "./table";
import { TeamMaps } from "./TeamMaps";
import { useLines } from "./useLines";
import { matchWalk, teamWalk } from "./walk";
import { WhyMaps } from "./WhyMaps";

function Root() {
  const [hash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = (e: HashChangeEvent) => {
      if (hashChangeNeedsReload(e.oldURL, e.newURL)) window.location.reload();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (hash.startsWith("#p=")) return <LinkPage hash={hash} />;
  if (hash.startsWith("#s=")) return <ScrimLinkPage hash={hash} />;
  return <PathRoot />;
}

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

  if (place.scrims) return <ScrimsScreen place={place.scrims} entryId={entryId} assets={assets} />;
  return <MatchesOrTable place={place} entryId={entryId} assets={assets} />;
}

function MatchesOrTable({ place, entryId, assets }: { place: Place; entryId: string; assets: PrepAssets | null }) {
  const loadedList = useLoad(loadMatches);
  if (!loadedList.data) return <State view={loadedList.view} retry={loadedList.retry} entryId={entryId} />;

  const list = loadedList.data;
  const entry = place.match ? (list.find((m) => m.series === place.match) ?? null) : null;
  if (entry) return <MatchScreen key={entry.series} entry={entry} place={place} entryId={entryId} assets={assets} />;
  if (place.team !== null || place.teams !== null || list.length === 0) {
    return <TableOrTeamScreen list={list} place={place} entryId={entryId} assets={assets} />;
  }
  return <OpponentsScreen list={list} entryId={entryId} />;
}

function TableOrTeamScreen({
  list,
  place,
  entryId,
  assets,
}: {
  list: readonly MatchEntry[];
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const loadedTable = useLoad(loadTable);
  if (!loadedTable.data) return <State view={loadedTable.view} retry={loadedTable.retry} entryId={entryId} />;
  return <TableOrTeamReady table={loadedTable.data} list={list} place={place} entryId={entryId} assets={assets} />;
}

function TableOrTeamReady({
  table,
  list,
  place,
  entryId,
  assets,
}: {
  table: Table;
  list: readonly MatchEntry[];
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const matchOf = (id: string) => list.find((m) => m.them.id === id)?.series ?? null;
  const settled = settleTeams(place, {
    leagues: table.leagues.map((l) => l.slug),
    home: table.home.slug,
    leagueOf: (id) => table.byId.get(id)?.league ?? null,
    ours: (id) => table.byId.get(id)?.ours ?? false,
    matchOf,
  });
  const want = settled.teams !== null ? hrefOf(settled) : null;
  useEffect(() => {
    if (want && (window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [want]);

  if (settled.match) {
    const entry = list.find((m) => m.series === settled.match);
    if (entry) return <MatchScreen key={entry.series} entry={entry} place={settled} entryId={entryId} assets={assets} />;
  }
  if (settled.team) {
    const team = table.byId.get(settled.team);
    const league = team ? table.leagues.find((l) => l.slug === team.league) : null;
    if (team && league) {
      return <TeamScreen key={team.id} team={team} league={league} place={settled} entryId={entryId} assets={assets} />;
    }
  }
  const league = table.leagues.find((l) => l.slug === settled.teams) ?? table.home;
  return (
    <AllTeams
      table={table}
      league={league}
      why={settled.show === "why"}
      hasMatches={list.length > 0}
      matchOf={matchOf}
      assets={assets}
      entryId={entryId}
    />
  );
}

function TeamScreen({
  team,
  league,
  place,
  entryId,
  assets,
}: {
  team: Team;
  league: League;
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const loadedTeam = useLoad(() => loadTeam(team.id));
  if (!loadedTeam.data) return <State view={loadedTeam.view} retry={loadedTeam.retry} entryId={entryId} />;
  return (
    <TeamReady
      team={team}
      league={league}
      teamPath={loadedTeam.data.team}
      place={place}
      entryId={entryId}
      assets={assets}
    />
  );
}

function TeamReady({
  team,
  league,
  teamPath,
  place,
  entryId,
  assets,
}: {
  team: Team;
  league: League;
  teamPath: Awaited<ReturnType<typeof loadTeam>>["team"];
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const settled = settle(place, {
    maps: teamPath ? teamMaps(team) : [],
    games: (m) => teamPath?.path.maps[m]?.games ?? 0,
    habits: (m) => (teamPath ? habitsOn(m, teamPath.path, teamPath.habits).map((h) => h.player.id) : []),
    clips: (m, player) => {
      if (!teamPath) return [];
      const h = habitsOn(m, teamPath.path, teamPath.habits).find((x) => x.player.id === player);
      return h ? clipsOf(h, teamPath.scenes, BUILT_IN_RECORDINGS).map((c) => c.id) : [];
    },
    sheet: false,
    players: [],
    after: [],
    numbers: true,
  });
  const want = hrefOf(settled);
  useEffect(() => {
    if ((window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [want]);

  const walk = useMemo(() => teamWalk(team, league, teamPath?.path ?? null), [team, league, teamPath]);

  if (settled.map && teamPath) {
    const mapHabits = habitsOn(settled.map, teamPath.path, teamPath.habits);
    if (settled.habit) {
      const habit = mapHabits.find((h) => h.player.id === settled.habit);
      if (habit) {
        const clips = clipsOf(habit, teamPath.scenes, BUILT_IN_RECORDINGS);
        return (
          <Habit
            walk={walk}
            path={teamPath.path}
            map={settled.map}
            habit={habit}
            mapHabits={mapHabits}
            clips={clips}
            show={settled.show}
            clipId={settled.clip}
            lines={null}
            assets={assets}
            entryId={entryId}
          />
        );
      }
    }
    const extraHabits = alsoSeen(settled.map, teamPath.path, teamPath.habits);
    return (
      <Five
        walk={walk}
        path={teamPath.path}
        map={settled.map}
        why={settled.show === "why"}
        mapHabits={mapHabits}
        extraHabits={extraHabits}
        firstOfStage={false}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  return <TeamMaps team={team} league={league} teamPath={teamPath} why={settled.show === "why"} assets={assets} entryId={entryId} />;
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
  if (!loadedMatch.data) return <State view={loadedMatch.view!} retry={loadedMatch.retry} entryId={entryId} />;
  return <MatchReady entry={entry} data={loadedMatch.data} place={place} entryId={entryId} assets={assets} />;
}

function MatchReady({
  entry,
  data,
  place,
  entryId,
  assets,
}: {
  entry: MatchEntry;
  data: LoadedMatch;
  place: Place;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const recordings = useMemo(
    () => ({ ...BUILT_IN_RECORDINGS, ...loadRecordings(browserStorage(), recordingsKey(entry.series)) }),
    [entry.series],
  );
  const lines = useLines(entry, data.habits, data.example, data.scenes, recordings);
  const maps = data.prep.maps.map((m) => m.map);
  const hasSheet = data.habits.length > 0 && (maps.some((m) => habitsOn(m, data.path, data.habits).length > 0) || lines.hasSaved);
  const players = C9_PLAYERS.filter((p) => lines.of(p).length > 0);

  const walk = useMemo(
    () => matchWalk(entry, mapGroups(data.prep), data.path, hasSheet),
    [entry, data.prep, data.path, hasSheet],
  );
  const look = useMemo(
    () => lookBack(data.after, data.prep, data.path, data.habits, shortTeam(entry.us.name), shortTeam(entry.them.name)),
    [data.after, data.prep, data.path, data.habits, entry.us.name, entry.them.name],
  );
  const afterView = look?.views[0] ?? null;

  const settled = settle(place, {
    maps,
    games: (m) => data.path?.maps[m]?.games ?? 0,
    habits: (m) => habitsOn(m, data.path, data.habits).map((h) => h.player.id),
    clips: (m, player) => {
      const h = habitsOn(m, data.path, data.habits).find((x) => x.player.id === player);
      return h ? clipsOf(h, data.scenes, recordings).map((c) => c.id) : [];
    },
    sheet: hasSheet,
    players,
    after: look?.views ?? [],
  });
  const want = hrefOf(settled);

  useEffect(() => {
    if ((window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [want]);

  if (settled.view === "after" && look && look.judged.length > 0) {
    return (
      <After
        entry={entry}
        judged={look.judged}
        why={settled.show === "why"}
        hasMaps={look.advice !== null}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.view === "after-maps" && look && look.advice) {
    return (
      <AfterMaps
        entry={entry}
        after={look.after}
        advice={look.advice}
        why={settled.show === "why"}
        hasHabits={look.judged.length > 0}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.view === "sheet") {
    return (
      <Sheet
        entry={entry}
        prep={data.prep}
        path={data.path}
        habits={data.habits}
        player={settled.player}
        after={afterView}
        lines={lines}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.map) {
    const mapHabits = habitsOn(settled.map, data.path, data.habits);
    if (settled.habit) {
      const habit = mapHabits.find((h) => h.player.id === settled.habit);
      if (habit) {
        const clips = clipsOf(habit, data.scenes, recordings);
        return (
          <Habit
            walk={walk}
            path={data.path}
            map={settled.map}
            habit={habit}
            mapHabits={mapHabits}
            clips={clips}
            show={settled.show}
            clipId={settled.clip}
            lines={lines}
            assets={assets}
            entryId={entryId}
          />
        );
      }
    }
    const extraHabits = alsoSeen(settled.map, data.path, data.habits);
    return (
      <Five
        walk={walk}
        path={data.path}
        map={settled.map}
        why={settled.show === "why"}
        mapHabits={mapHabits}
        extraHabits={extraHabits}
        firstOfStage={lineupNote(entry) !== null}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.show === "why") return <WhyMaps entry={entry} prep={data.prep} entryId={entryId} />;
  return <Maps entry={entry} prep={data.prep} path={data.path} hasSheet={hasSheet} after={afterView} assets={assets} entryId={entryId} />;
}

watchSteps();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
