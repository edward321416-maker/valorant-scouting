import type { MouseEvent, ReactNode } from "react";

/** The bar on top of every coach screen (team app and match prep): brand, Teams, Match prep, then anything at the right end.
 *  Not on a player's page and never printed. `prepHref` null hides "Match prep" (no match data to open). */
export function TopBar({
  current,
  prepHref,
  onTeams,
  children,
}: {
  current: "teams" | "prep";
  prepHref: string | null;
  /** In the team app: open the team list without a page load. */
  onTeams?: () => void;
  children?: ReactNode;
}) {
  const home = import.meta.env.BASE_URL;
  const toTeams = onTeams
    ? (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab and the like: let the browser do it
        e.preventDefault();
        onTeams();
      }
    : undefined;
  return (
    <header className={children ? "bar bar--tools" : "bar"}>
      <nav className="bar__nav" aria-label="Screens">
        <a className="brand" href={home} onClick={toTeams} title="All teams">
          <span className="brand__mark" aria-hidden />
          Opponent Scout
        </a>
        <a className="bar__link" href={home} onClick={toTeams} aria-current={current === "teams" ? "page" : undefined}>
          Teams
        </a>
        {prepHref ? (
          <a className="bar__link" href={prepHref} aria-current={current === "prep" ? "page" : undefined}>
            Match prep
          </a>
        ) : null}
      </nav>
      {children ? <div className="bar__end">{children}</div> : null}
    </header>
  );
}
