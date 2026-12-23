import { useEffect, useState } from "react";
import type { TeamIndex, TeamReport } from "./types";
import { loadIndex, loadTeam, title, useGameAssets, useMatchLink, useOwnNotes } from "./data";
import { prepHref, sideOf } from "./matchLink";
import { TopBar } from "./components/TopBar";
import { NextMatchCard, TeamMatchCard } from "./components/MatchPrepCard";
import { Overview } from "./components/Overview";
import { CompList, SitePlan, StatTiles, TendencyList } from "./components/MapSections";
import { UtilityPanel } from "./components/UtilityPanel";
import { TeamDirectory } from "./components/TeamDirectory";

// Selection lives in the URL hash (#team=<id>&map=<name>) so a view can be bookmarked or shared.
function readHash() {
  const p = new URLSearchParams(window.location.hash.slice(1));
  return { team: p.get("team"), map: p.get("map") };
}
function writeHash(team: string | null, map: string | null) {
  const p = new URLSearchParams();
  if (team) p.set("team", team);
  if (map) p.set("map", map);
  window.history.replaceState(null, "", `#${p.toString()}`);
}

export default function App() {
  const [index, setIndex] = useState<TeamIndex | null>(null);
  const [teamId, setTeamId] = useState<string | null>(readHash().team);
  const [map, setMap] = useState<string | null>(readHash().map);
  const [team, setTeam] = useState<TeamReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const assets = useGameAssets();
  const link = useMatchLink();
  const ownNotes = useOwnNotes(link);

  useEffect(() => {
    loadIndex()
      .then(setIndex)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    setTeam(null);
    if (!teamId) return;
    let alive = true;
    loadTeam(teamId)
      .then((t) => alive && setTeam(t))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [teamId]);

  useEffect(() => writeHash(teamId, map), [teamId, map]);

  // Follow links and back/forward that change only the hash.
  useEffect(() => {
    const onHash = () => {
      const h = readHash();
      setTeamId(h.team);
      setMap(h.map);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const mapReport = team?.maps.find((m) => m.map === map) ?? null;
  const openTeam = (id: string | null) => {
    setTeamId(id);
    setMap(null);
    window.scrollTo(0, 0);
  };

  const side = link && team ? sideOf(link, team.team_id) : null;

  return (
    <>
      <TopBar current="teams" prepHref={link ? prepHref(link, null, import.meta.env.BASE_URL, ownNotes) : null} onTeams={() => openTeam(null)}>
        {index ? (
          <label className="team-picker">
            Opponent
            <select value={teamId ?? ""} onChange={(e) => openTeam(e.target.value || null)}>
              <option value="">All teams…</option>
              {index.categories.map((cat) => (
                <optgroup key={cat} label={cat}>
                  {index.teams
                    .filter((t) => t.category === cat)
                    .map((t) => (
                      <option key={t.team_id} value={t.team_id}>
                        {t.name} ({t.n_games} maps)
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : null}
        {index?.is_example ? (
          <span className="badge">
            Example data, not real results
          </span>
        ) : null}
      </TopBar>
    <div className="app">
      {error ? <p className="error">Could not load data: {error}</p> : null}

      {team ? (
        <main>
          <section className="team-head">
            <p className="crumbs">
              <button className="linklike" onClick={() => openTeam(null)}>
                Teams
              </button>{" "}
              / {team.category}
            </p>
            <h1>{team.name}</h1>
            {team.other_names.length ? <p className="muted small">Also listed as {team.other_names.join(", ")}</p> : null}
            <p className="muted">
              {team.n_games} maps in {team.n_series} series · {team.date_range.from} to {team.date_range.to} · patches{" "}
              {team.patches.join(", ")}
            </p>
          </section>

          {link && side ? <TeamMatchCard link={link} team={side} map={mapReport ? mapReport.map : null} own={ownNotes} /> : null}

          <nav className="tabs" aria-label="Maps">
            <button className={map === null ? "tab on" : "tab"} onClick={() => setMap(null)}>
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
          ) : (
            <Overview team={team} assets={assets} onOpenMap={setMap} />
          )}
        </main>
      ) : !teamId && index ? (
        <main>
          {link ? <NextMatchCard link={link} own={ownNotes} /> : null}
          <TeamDirectory index={index} onOpen={openTeam} />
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
