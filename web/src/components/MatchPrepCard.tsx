import type { MatchEntry } from "../matchLink";
import { dayOf, lineupNote, listLine, matchHref, prepHome, stageWords, teamLine } from "../matchLink";

const BASE = import.meta.env.BASE_URL;

/** On the team list, above "Teams": what match prep does, and the way to its first step (the opponents). */
export function NextMatchCard({ list }: { list: MatchEntry[] }) {
  return (
    <section className="card next-match" aria-label="Match prep">
      <div className="next-match__text">
        <p className="muted small">Match prep</p>
        <h2>Prepare for a match</h2>
        <p className="muted">{listLine(list)}</p>
      </div>
      <a className="cta" href={prepHome(BASE)}>
        Choose an opponent
      </a>
    </section>
  );
}

/**
 * On the page of a team in match prep. An opponent's page leads to its own match (on a map tab to that map, if the
 * match has it); the scouting team's own page leads to the opponents.
 */
export function TeamMatchCard({ list, entry, map, own }: { list: MatchEntry[]; entry: MatchEntry | null; map: string | null; own: boolean }) {
  if (!entry) {
    return (
      <section className="card next-match next-match--slim" aria-label="Match prep">
        <div className="next-match__text">
          <b>Match prep</b> <span className="muted">{listLine(list)}</span>
        </div>
        <a className="cta" href={prepHome(BASE)}>
          Choose an opponent
        </a>
      </section>
    );
  }
  const note = lineupNote(entry);
  return (
    <section className="card next-match next-match--slim" aria-label="Match prep">
      <div className="next-match__text">
        <b>
          {entry.us.name} vs {entry.them.name}, {dayOf(entry.cutoff_utc)}
        </b>{" "}
        <span className="muted">
          {stageWords(entry)}. {teamLine(entry.them)}
          {note ? ` ${note}` : ""}
        </span>
      </div>
      <a className="cta" href={matchHref(entry, map, BASE, own)}>
        Open match prep
      </a>
    </section>
  );
}
