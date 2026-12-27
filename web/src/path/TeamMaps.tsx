// One team's maps from strongest to weakest, and its "Why we say this" numbers screen.
import type { CSSProperties } from "react";
import type { PrepAssets } from "../prep/assets";
import { Frame } from "./Frame";
import { MapThumb } from "./MapPicture";
import { watchedOn } from "./five.ts";
import { mapName, playersToWatch } from "./names";
import { Crumb, Go, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import {
  gamesWords,
  GRADE_NAME,
  GRADES,
  LIMITS,
  sidesOf,
  teamLine,
  teamShelf,
  teamTitle,
  yearsOf,
  type League,
  type Share,
  type Team,
} from "./table";
import type { TeamPath } from "./teamPath";

function TeamRateCell({ share, ofLabel }: { share: Share; ofLabel: string }) {
  return (
    <td>
      <span className="rate them">
        <i style={{ "--p": share.pct } as CSSProperties} />
        <span>{share.pct}%</span>
        <small>{ofLabel}</small>
      </span>
    </td>
  );
}

export function TeamMaps({
  team,
  league,
  teamPath,
  why,
  assets,
  entryId,
}: {
  team: Team;
  league: League;
  teamPath: TeamPath | null;
  why: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const allStep: [string, string] = ["All teams", hrefOf({ teams: league.slug })];
  const teamHref = hrefOf({ team: team.id });
  const shelf = teamShelf(team);

  if (why) {
    const sides = sidesOf(team);
    return (
      <Frame title={`${team.name}: rounds won on each map · Opponent Scout`} kind="rates" entry={entryId}>
        <Crumb items={[allStep, [team.name, teamHref], ["Why we say this", null]]} />
        <Title>How many rounds {team.name} win on each map</Title>
        <p className="lead">{LIMITS}</p>
        <div className="sheet rates rates--team">
          <table>
            <colgroup>
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{yearsOf([team])}</th>
                <th scope="col">
                  <span className="sr">Rounds won</span>
                </th>
              </tr>
            </thead>
            {GRADES.map((g) => {
              const maps = shelf.flatMap((r) => r.groups.filter((x) => x.grade === g).flatMap((x) => x.maps));
              if (!maps.length) return null;
              return (
                <tbody key={g}>
                  <tr>
                    <th scope="rowgroup" colSpan={2}>
                      {GRADE_NAME[g]}
                    </th>
                  </tr>
                  {maps.map((m) => (
                    <tr key={m.map}>
                      <th scope="row">{mapName(m.map)}</th>
                      <TeamRateCell share={m} ofLabel={gamesWords(m.games)} />
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
          {sides.length > 0 ? (
            <table>
              <colgroup>
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">All maps</th>
                  <th scope="col">
                    <span className="sr">Rounds won</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sides.map((x) => (
                  <tr key={x.label}>
                    <th scope="row">{x.label}</th>
                    <TeamRateCell share={x.share} ofLabel={`${x.share.of} rounds`} />
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
        <Steps back={["Maps", teamHref]} />
      </Frame>
    );
  }

  return (
    <Frame title={`${team.name} · Opponent Scout`} kind="maps" entry={entryId}>
      <Crumb items={[allStep, [team.name, null]]} />
      <Title>{teamTitle(team)}</Title>
      {shelf.length > 0 ? (
        <div className="ranks" style={{ "--of": shelf[0].of } as CSSProperties}>
          {shelf.map((row, ri) => (
            <div key={ri} className="ranks__row">
              {row.groups.map((g, gi) => (
                <section
                  key={`${g.grade}-${gi}`}
                  className={`group group--${g.grade}${g.goesOn ? " group--on" : ""}`}
                  style={{ "--n": g.maps.length } as CSSProperties}
                >
                  <h2>
                    <i className={`square square--${g.grade}`} />
                    {GRADE_NAME[g.grade]}
                  </h2>
                  <ul className="maps">
                    {g.maps.map(({ map: m }) => {
                      const watched = watchedOn(teamPath?.path.maps[m]);
                      const inner = (
                        <>
                          <MapThumb map={m} kind="map" assets={assets} local={teamPath !== null} />
                          <b className="map__name">{mapName(m)}</b>
                          <span className="map__line">{watched > 0 ? playersToWatch(watched) : ""}</span>
                        </>
                      );
                      return (
                        <li key={m}>
                          {teamPath ? (
                            <Go className="map" href={hrefOf({ team: team.id, map: m })}>
                              {inner}
                            </Go>
                          ) : (
                            <div className="map">{inner}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      <div className="doors">
        <p className="quiet">
          {teamLine(team)}
          {teamPath ? "" : " The maps cannot be opened without the match data."}
        </p>
        <Go className="why" href={hrefOf({ team: team.id, show: "why" })}>
          Why we say this
        </Go>
      </div>
    </Frame>
  );
}
