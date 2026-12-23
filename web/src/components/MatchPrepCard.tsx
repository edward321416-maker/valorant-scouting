import type { MatchLink } from "../matchLink";
import { prepHref, teamLine } from "../matchLink";

const BASE = import.meta.env.BASE_URL;

/** On the team list, above "Teams": the match being prepared and the way into match prep. */
export function NextMatchCard({ link, own }: { link: MatchLink; own: boolean }) {
  return (
    <section className="card next-match" aria-label="Match prep">
      <div className="next-match__text">
        <p className="muted small">Match prep</p>
        <h2>{link.heading}</h2>
        <p className="muted">{link.line}</p>
      </div>
      <a className="cta" href={prepHref(link, null, BASE, own)}>
        Open match prep
      </a>
    </section>
  );
}

/** On the page of a team that plays in the match. On a map tab it opens match prep on that map, if the match has it. */
export function TeamMatchCard({ link, team, map, own }: { link: MatchLink; team: MatchLink["us"]; map: string | null; own: boolean }) {
  return (
    <section className="card next-match next-match--slim" aria-label="Match prep">
      <div className="next-match__text">
        <b>
          {link.heading}, {link.day}
        </b>{" "}
        <span className="muted">{teamLine(team)}</span>
      </div>
      <a className="cta" href={prepHref(link, map, BASE, own)}>
        Open match prep
      </a>
    </section>
  );
}
