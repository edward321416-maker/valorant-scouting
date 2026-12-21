import { useEffect, useState } from "react";
import type { TeamIndex, TeamReport } from "./types";
import { loadIndex, loadTeam, title, useGameAssets } from "./data";
import { Overview } from "./components/Overview";
import { CompList, SitePlan, StatTiles, TendencyList } from "./components/MapSections";
import { UtilityPanel } from "./components/UtilityPanel";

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

  useEffect(() => {
    loadIndex()
      .then((idx) => {
        setIndex(idx);
        setTeamId((t) => t ?? idx.teams[0]?.team_id ?? null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!teamId) return;
    let alive = true;
    setTeam(null);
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
      if (h.team) setTeamId(h.team);
      setMap(h.map);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const mapReport = team?.maps.find((m) => m.map === map) ?? null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden />
          Opponent Scout
        </div>
        {index ? (
          <label className="team-picker">
            Opponent
            <select
              value={teamId ?? ""}
              onChange={(e) => {
                setTeamId(e.target.value);
                setMap(null);
              }}
            >
              {index.teams.map((t) => (
                <option key={t.team_id} value={t.team_id}>
                  {t.name} ({t.n_games} games)
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {index?.is_example ? (
          <span className="badge" title={index.note}>
            Example data, not real results
          </span>
        ) : null}
      </header>

      {error ? <p className="error">Could not load data: {error}</p> : null}

      {team ? (
        <main>
          <section className="team-head">
            <h1>{team.name}</h1>
            <p className="muted">
              {team.n_games} maps in {team.n_series} series · {team.date_range.from} to {team.date_range.to} · patches{" "}
              {team.patches.join(", ")}
            </p>
          </section>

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
  );
}
