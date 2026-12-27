// Search form for "Find a team" on the all-teams table: plain list of links with keyboard and mouse support.
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { navigate } from "../prep/nav";
import { Go } from "./parts";
import { hrefOf } from "./route";
import { findTeams, type Table } from "./table";
import { teamPlace } from "./walk";

export function FindTeam({
  table,
  matchOf,
}: {
  table: Table;
  matchOf: (team: string) => string | null;
}) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const leagueLabel = useMemo(() => new Map(table.leagues.map((l) => [l.slug, l.label])), [table]);
  const trimmed = query.trim();
  const { hits, more } = useMemo(() => findTeams(table, query), [table, query]);
  const all = hits.length + more;
  const note = !all ? "No team with this name." : more ? `${more} more. Type more letters.` : "";
  const open = focused && trimmed.length > 0;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!hits[0]) return;
    setQuery("");
    navigate(hrefOf(teamPlace(hits[0], matchOf)));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setQuery("");
      inputRef.current?.focus();
      return;
    }
    if (!open || !hits.length) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = listRef.current ? Array.from(listRef.current.querySelectorAll<HTMLAnchorElement>("a")) : [];
    if (!links.length) return;
    const active = document.activeElement;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (active === inputRef.current) {
        links[0].focus();
      } else {
        const i = links.indexOf(active as HTMLAnchorElement);
        if (i >= 0 && i + 1 < links.length) links[i + 1].focus();
      }
    } else if (e.key === "ArrowUp") {
      const i = links.indexOf(active as HTMLAnchorElement);
      if (i === 0) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (i > 0) {
        e.preventDefault();
        links[i - 1].focus();
      }
    }
  };

  return (
    <form
      className="find"
      role="search"
      onSubmit={onSubmit}
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <input
        ref={inputRef}
        type="search"
        aria-label="Find a team"
        placeholder="Find a team"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p className="sr" role="status">
        {!trimmed ? "" : all ? `${all} ${all === 1 ? "team" : "teams"}` : note}
      </p>
      {open ? (
        // Keep focus in the input until the click fires (Safari gives links no focus on mousedown).
        <div className="find__hits" onMouseDown={(e) => e.preventDefault()}>
          {hits.length > 0 ? (
            <ul ref={listRef}>
              {hits.map((t) => (
                <li key={t.id}>
                  <Go href={hrefOf(teamPlace(t, matchOf))} onClick={() => setQuery("")}>
                    {t.name} <small>{leagueLabel.get(t.league)}</small>
                  </Go>
                </li>
              ))}
            </ul>
          ) : null}
          {note ? <p>{note}</p> : null}
        </div>
      ) : null}
    </form>
  );
}
