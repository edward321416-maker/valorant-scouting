// Opponents screen: the next match on the left and earlier matches on the right.
import { dayOf, type MatchEntry } from "../matchLink";
import { teamArt } from "../prep/teamArt";
import { PrepSteps } from "./PrepSteps";
import { Frame } from "./Frame";
import { dayKey, initials, shortTeam } from "./names";
import { Go, Stand, Title } from "./parts";
import { hrefOf } from "./route";

export function Opponents({ list, entryId }: { list: readonly MatchEntry[]; entryId: string }) {
  const [first, ...others] = list;
  const firstThem = shortTeam(first.them.name);

  return (
    <Frame title="Opponents · Opponent Scout" kind="opponents" entry={entryId}>
      <PrepSteps step="opponent" />
      <Title>
        {shortTeam(first.us.name)} play {firstThem} next.
      </Title>
      <div className="opps">
        <section className="group group--first">
          <h2>Next</h2>
          <Go className="next" href={hrefOf({ match: first.series })}>
            <Stand img={teamArt(first.them.id)?.tall} code={initials(first.them.name)} />
            <span className="next__text">
              <b className="next__name" data-name="">
                {firstThem}
              </b>
              <time dateTime={dayKey(first.cutoff_utc)}>
                {dayOf(first.cutoff_utc)}, {first.season}
              </time>
              <span className="btn">
                Get ready <span aria-hidden="true">›</span>
              </span>
            </span>
          </Go>
        </section>
        <section className="group">
          <h2>Played</h2>
          <ul className="played">
            {others.map((m) => (
              <li key={m.series}>
                <Go href={hrefOf({ match: m.series })}>
                  <Stand img={teamArt(m.them.id)?.tall} code={initials(m.them.name)} />
                  <b data-name="">{shortTeam(m.them.name)}</b>
                  <time dateTime={dayKey(m.cutoff_utc)}>{dayOf(m.cutoff_utc)}</time>
                </Go>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="quiet">Each match shows only what was known before it.</p>
    </Frame>
  );
}
