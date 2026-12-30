import { Children, type MouseEvent, type ReactNode } from "react";

/** A plain click stays on this page; a click for a new tab and the like is left to the browser. */
const inPage = (go: (() => void) | undefined) =>
  go &&
  ((e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go();
  });

/** The bar on top of every coach screen (team app and match prep): brand, Teams, Match prep, then anything at the right end.
 *  Not on a player's page and never printed. `prepHref` null hides "Match prep" (no match data to open). */
export function TopBar({
  current,
  prepHref,
  onTeams,
  onPrep,
  children,
}: {
  current: "teams" | "prep";
  prepHref: string | null;
  /** In the team app: open the team list without a page load. */
  onTeams?: () => void;
  /** In match prep: go back to its first view without a page load, so nothing typed is lost. */
  onPrep?: () => void;
  children?: ReactNode;
}) {
  const home = import.meta.env.BASE_URL + (import.meta.env.PUBLIC_CHOOSER ? "teams.html" : "");
  const toTeams = inPage(onTeams);
  const tools = Children.toArray(children).length > 0; // the team app passes two parts that can both be missing
  return (
    <header className={tools ? "appbar appbar--tools" : "appbar"}>
      <nav className="appbar__nav" aria-label="Screens">
        <a className="brand" href={home} onClick={toTeams} title="All teams">
          <span className="brand__mark" aria-hidden />
          Opponent Scout
        </a>
        <a className="appbar__link" href={home} onClick={toTeams} aria-current={current === "teams" ? "page" : undefined}>
          Teams
        </a>
        {prepHref ? (
          <a className="appbar__link" href={prepHref} onClick={inPage(onPrep)} aria-current={current === "prep" ? "page" : undefined}>
            Match prep
          </a>
        ) : null}
      </nav>
      {tools ? <div className="appbar__end">{children}</div> : null}
    </header>
  );
}
