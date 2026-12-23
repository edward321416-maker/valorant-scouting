import { useState } from "react";
import type { TeamIndex } from "../types";
import { pct, title } from "../data";

// Every team in the dataset, grouped by the league it mostly plays in.
export function TeamDirectory({ index, onOpen }: { index: TeamIndex; onOpen: (teamId: string) => void }) {
  const [query, setQuery] = useState("");
  const [minGames, setMinGames] = useState(5);
  const q = query.trim().toLowerCase();
  const visible = index.teams.filter((t) => t.n_games >= minGames && (!q || t.name.toLowerCase().includes(q)));

  return (
    <div className="stack">
      <section className="team-head">
        <h1>Teams</h1>
        <p className="muted">
          {index.teams.length} teams from VCT Americas, Masters Toronto and Game Changers, 2025–2026. Grouped by the
          league each team plays most; international events count only when a team has nothing else.
        </p>
      </section>

      <div className="filters">
        <label>
          Search
          <input type="search" value={query} placeholder="Team name" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label>
          At least
          <select value={minGames} onChange={(e) => setMinGames(Number(e.target.value))}>
            {[1, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "map" : "maps"}
              </option>
            ))}
          </select>
        </label>
        <span className="muted small">{visible.length} shown</span>
      </div>

      {index.categories.map((cat) => {
        const teams = visible.filter((t) => t.category === cat);
        if (teams.length === 0) return null;
        return (
          <section key={cat} className="card">
            <header className="card__head">
              <h2>
                {cat} <span className="muted">{teams.length}</span>
              </h2>
            </header>
            <ul className="team-grid">
              {teams.map((t) => (
                <li key={t.team_id}>
                  <button className="team-card" onClick={() => onOpen(t.team_id)}>
                    <span className="team-card__name">{t.name}</span>
                    <span className="muted small">
                      {t.n_games} maps · {pct(t.n_wins, t.n_games)}% won · last {t.last_played}
                    </span>
                    <span className="muted small">Most played: {t.top_maps.map(title).join(", ")}</span>
                    {t.leagues.length > 1 ? (
                      <span className="chips">
                        {t.leagues
                          .filter((l) => l !== cat)
                          .map((l) => (
                            <span key={l} className="chip">
                              {l}
                            </span>
                          ))}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
