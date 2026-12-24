import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import type { TeamIndex, TeamReport } from "./types";
import { loadIndex, loadTeam, title, useGameAssets, useOwnNotes } from "./data";
import { matchOfTeam, prepHome } from "./matchLink";
import { TopBar } from "./components/TopBar";
import { TeamMatchCard } from "./components/MatchPrepCard";
import { CompList, SitePlan, StatTiles, TendencyList } from "./components/MapSections";
import { UtilityPanel } from "./components/UtilityPanel";
import { usePrepAssets } from "./prep/assets";
import { NAV_EVENT, entryNow, inPage, navigate, stepShown, watchSteps } from "./prep/nav";
import { Board } from "./teams/Board";
import { TeamPage } from "./teams/TeamPage";
import { SearchBox, SearchResults } from "./teams/Search";
import { displayNames } from "./teams/names";
import { useMatches } from "./teams/parts";
import { boardHref, mapHref, readScreen, teamHref } from "./teams/route";
import { teamOf } from "./teams/rules";
import "./teams/teams.css";

// The screen lives in the URL hash (#league=<category>, #team=<id>, #team=<id>&map=<name>; teams/route.ts), so a view
// can be bookmarked or shared. Opening a team or a map is one entry of the browser's history (prep/nav.ts keeps where
// each entry was scrolled); the map tabs replace the address.
watchSteps();
/** Whether the board of this history entry shows the teams with fewer maps too. */
const moreNow = () => !!(window.history.state as { more?: boolean } | null)?.more;
function replaceHash(href: string) {
  window.history.replaceState(window.history.state, "", href);
}

export default function App() {
  const [index, setIndex] = useState<TeamIndex | null>(null);
  const [hash, setHash] = useState(window.location.hash);
  const [more, setMore] = useState(moreNow);
  const [query, setQuery] = useState("");
  const [team, setTeam] = useState<TeamReport | null>(null);
  // What failed to load: the list of teams, or one team's file. A new load of it, or another team, clears it.
  const [failed, setFailed] = useState<{ what: "index"; message: string } | { what: "team"; id: string; message: string } | null>(null);
  const [indexTries, setIndexTries] = useState(0);
  const [teamTries, setTeamTries] = useState(0);
  const assets = useGameAssets();
  const prepAssets = usePrepAssets();
  const matches = useMatches();
  const link = matches.list;

  const names = useMemo(() => (index ? displayNames(index.teams) : new Map<string, string>()), [index]);
  const all = useMemo(() => (index ? index.teams.map((e) => teamOf(e, names.get(e.team_id) ?? e.name)) : []), [index, names]);
  const screen = index
    ? readScreen(hash, { categories: index.categories, mapsOf: (id) => index.teams.find((t) => t.team_id === id)?.maps?.map((m) => m.map) ?? (index.teams.some((t) => t.team_id === id) ? [] : null) })
    : null;
  const teamId = screen && screen.kind !== "board" ? screen.team : null;
  const map = screen?.kind === "map" ? screen.map : null;
  const current = teamId ? all.find((t) => t.id === teamId) ?? null : null;
  const league = screen?.kind === "board" ? screen.league : (current?.category ?? null);
  const side = link && teamId ? matchOfTeam(link, teamId) : null;
  const ownNotes = useOwnNotes(side?.entry ?? null);

  useEffect(() => {
    let alive = true;
    setFailed((f) => (f?.what === "index" ? null : f));
    loadIndex()
      .then((i) => alive && setIndex(i))
      .catch((e: Error) => alive && setFailed({ what: "index", message: e.message }));
    return () => {
      alive = false;
    };
  }, [indexTries]);

  useEffect(() => {
    if (!teamId) return;
    if (team?.team_id === teamId) return;
    setTeam(null);
    setFailed((f) => (f?.what === "team" ? null : f));
    let alive = true;
    loadTeam(teamId)
      .then((t) => alive && setTeam(t))
      .catch((e: Error) => alive && setFailed({ what: "team", id: teamId, message: e.message }));
    return () => {
      alive = false;
    };
  }, [teamId, teamTries]);

  // Links in the page, Back and Forward, and an address typed by hand: read the address again.
  useEffect(() => {
    const onMove = () => {
      setHash(window.location.hash);
      setMore(moreNow());
      setQuery("");
    };
    window.addEventListener(NAV_EVENT, onMove);
    window.addEventListener("popstate", onMove);
    window.addEventListener("hashchange", onMove);
    return () => {
      window.removeEventListener(NAV_EVENT, onMove);
      window.removeEventListener("popstate", onMove);
      window.removeEventListener("hashchange", onMove);
    };
  }, []);

  // The address was a name the page does not know (a team or map that is not there): show the nearest screen's own.
  const shown = screen ? (screen.kind === "board" ? boardHref(screen.league) : screen.kind === "team" ? teamHref(screen.team) : mapHref(screen.team, screen.map)) : null;
  useEffect(() => {
    if (shown && window.location.hash && new URLSearchParams(window.location.hash.slice(1)).toString() !== new URLSearchParams(shown.slice(1)).toString()) replaceHash(shown);
  }, [shown]);

  // Once the screen of a move is drawn: where it was left (Back, Forward) or its top, and the focus on its heading.
  const drawn = !!screen && (screen.kind !== "map" || team?.team_id === teamId);
  useLayoutEffect(() => {
    if (drawn) stepShown(entryNow());
  });

  const error = failed && (failed.what === "index" || failed.id === teamId) ? failed : null;
  // During a search only the results show. The map page keeps main's look (plain "app") only when it is drawn itself.
  const searching = !!(query.trim() && index);
  const mapDrawn = !searching && !error && screen?.kind === "map" && !!team && team.team_id === teamId;
  /** Load again only what failed. */
  const retry = () => (failed?.what === "index" ? setIndexTries((n) => n + 1) : setTeamTries((n) => n + 1));
  const onMore = () => {
    window.history.replaceState({ ...(window.history.state ?? {}), more: true }, "", window.location.href);
    setMore(true);
  };
  /** A map tab: replaces the address (no new history entry), as before. "Overview" is the team's page, a step of its own. */
  const setMap = (m: string) => {
    if (!teamId) return;
    replaceHash(mapHref(teamId, m));
    setHash(window.location.hash);
  };
  const mapReport = team && team.team_id === teamId ? (team.maps.find((m) => m.map === map) ?? null) : null;
  const teamName = team ? (names.get(team.team_id) ?? team.name) : "";
  const art = matches.ready ? !!link : null;
  /** Move in the app: the search is cleared and drawn away first, so the screen's heading is there to take the focus. */
  const go = (href: string) => {
    flushSync(() => setQuery(""));
    navigate(href);
  };
  const toBoard = () => go(boardHref(league ?? ""));

  return (
    <>
      <TopBar current="teams" prepHref={link ? prepHome(import.meta.env.BASE_URL) : null} onTeams={index ? toBoard : undefined}>
        {index ? <SearchBox teams={all} query={query} onQuery={setQuery} onOpen={go} /> : null}
        {index?.is_example ? (
          <span className="badge">
            Example data, not real results
          </span>
        ) : null}
      </TopBar>
    <div className={mapDrawn ? "app" : "app tm-page"}>
      {error && !searching ? (
        <div className="tm-fail" role="alert">
          <p className="error">
            Could not load {error.what === "index" ? "the list of teams" : `the data of ${current?.name ?? "this team"}`}: {error.message}
          </p>
          <button type="button" onClick={retry}>
            Try again
          </button>
          {error.what === "team" && current && screen?.kind === "map" ? (
            <a className="tm-back" href={boardHref(current.category)} onClick={inPage(toBoard)}>
              ‹ All teams
            </a>
          ) : null}
        </div>
      ) : null}

      {searching ? (
        <SearchResults teams={all} query={query} onOpen={go} />
      ) : screen?.kind === "board" ? (
        <Board teams={all} categories={index!.categories} league={screen.league} more={more} onMore={onMore} assets={prepAssets} art={art} />
      ) : screen?.kind === "team" && current ? (
        <TeamPage
          t={current}
          all={all}
          report={team && team.team_id === current.id ? team : null}
          failed={!!error}
          assets={prepAssets}
          art={art}
          prep={side ? { side: side.side, entry: side.entry, own: ownNotes } : null}
        />
      ) : mapDrawn ? (
        <main>
          <section className="team-head">
            <p className="crumbs">
              <button className="linklike" onClick={toBoard}>
                Teams
              </button>{" "}
              / {team.category}
            </p>
            <h1 tabIndex={-1} data-step-heading>{teamName}</h1>
            {team.other_names.length ? <p className="muted small">Also listed as {team.other_names.join(", ")}</p> : null}
            <p className="muted">
              {team.n_games} maps in {team.n_series} series · {team.date_range.from} to {team.date_range.to} · patches{" "}
              {team.patches.join(", ")}
            </p>
          </section>

          {link && side ? <TeamMatchCard list={link} entry={side.entry} map={mapReport ? mapReport.map : null} own={ownNotes} /> : null}

          <nav className="tabs" aria-label="Maps">
            <button className={map === null ? "tab on" : "tab"} onClick={() => teamId && go(teamHref(teamId))}>
              Overview
            </button>
            {team.maps.map((m) => (
              <button key={m.map} className={map === m.map ? "tab on" : "tab"} onClick={() => setMap(m.map)}>
                {title(m.map)} <span className="muted">{m.n_games}</span>
              </button>
            ))}
          </nav>

          {mapReport ? (
            <div className="stack" key={mapReport.map}>
              <StatTiles m={mapReport} />
              <div className="two-col">
                <CompList m={mapReport} assets={assets} />
                <SitePlan m={mapReport} />
              </div>
              <section className="card">
                <header className="card__head">
                  <h2>Repeated patterns</h2>
                  <p className="muted">Habits that showed up in most eligible rounds or games. Check them on video.</p>
                </header>
                <TendencyList items={mapReport.tendencies} />
              </section>
              <UtilityPanel m={mapReport} assets={assets} />
            </div>
          ) : null}
        </main>
      ) : error ? null : (
        <p className="muted loading">Loading…</p>
      )}

      <footer className="footer muted small">
        {index?.is_example
          ? "Match data: simulated examples until the GRID snapshots are ready."
          : "Match data: GRID hackathon dataset."}{" "}
        Game art: valorant-api.com. valorant-scouting isn't endorsed by Riot Games
        and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing
        Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot
        Games, Inc.
      </footer>
    </div>
    </>
  );
}
