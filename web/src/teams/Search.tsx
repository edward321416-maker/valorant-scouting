// The search of the top bar: teams of every league while typing. Enter opens the first hit, Escape clears.
import { inPage } from "../prep/nav";
import { findTeams, leagueShort } from "./names";
import { TeamMark } from "./parts";
import { teamHref } from "./route";
import type { Team } from "./rules";

/** `onOpen`: clears the search and moves to the address (App's go). */
export function SearchBox({ teams, query, onQuery, onOpen }: { teams: readonly Team[]; query: string; onQuery: (q: string) => void; onOpen: (href: string) => void }) {
  return (
    <label className="tm-find">
      <input
        type="search"
        value={query}
        placeholder={`Find any of ${teams.length} teams`}
        aria-label="Find a team"
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onQuery("");
          } else if (e.key === "Enter") {
            const first = findTeams(teams, query)[0];
            if (first) {
              e.preventDefault();
              onOpen(teamHref(first.id));
            }
          }
        }}
      />
    </label>
  );
}

export function SearchResults({ teams, query, onOpen }: { teams: readonly Team[]; query: string; onOpen: (href: string) => void }) {
  const hits = findTeams(teams, query);
  const q = query.trim();
  return (
    <main>
      <header className="tm-head">
        <div>
          <h1 aria-live="polite">{hits.length ? `Teams with \u201c${q}\u201d` : `No team with \u201c${q}\u201d`}</h1>
          {hits.length ? null : <p>Try another part of the name. Escape clears the search.</p>}
        </div>
      </header>
      <ul className="tm-hits">
        {hits.map((t) => {
          const href = teamHref(t.id);
          return (
            <li key={t.id}>
              <a
                className="tm-hit"
                href={href}
                onClick={inPage(() => onOpen(href))}
              >
                <TeamMark id={t.id} name={t.name} small />
                <span>{t.name}</span>
                <em>{leagueShort(t.category)}</em>
              </a>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
