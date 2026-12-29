// The table of all teams (one league at a time) and its "Why we say this" numbers view.
import { useEffect, useRef, type CSSProperties } from "react";
import type { PrepAssets } from "../prep/assets";
import { FindTeam } from "./FindTeam";
import { Frame } from "./Frame";
import { teamArt } from "../prep/teamArt";
import { MapThumb } from "./MapPicture";
import { mapName } from "./names";
import { Crumb, Go, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import {
  endsOf,
  gamesWords,
  GRADE_NAME,
  GRADES,
  LIMITS,
  squareLabel,
  squareTitle,
  tableTitle,
  whichGames,
  type League,
  type OnMap,
  type Table,
  type Team,
} from "./table";
import { teamPlace } from "./walk";

/** Our own row: the name in bold with the team's logo on its dark tile, in the same greys as every other row. */
function OurName({ team }: { team: Team }) {
  const logo = teamArt(team.id)?.logo;
  return (
    <>
      {logo ? <img className="board__logo" src={logo} alt="" /> : null}
      {team.name}
    </>
  );
}

function BoardRow({
  team,
  league,
  matchOf,
  why,
}: {
  team: Team;
  league: League;
  matchOf: (team: string) => string | null;
  why: boolean;
}) {
  const rowHref = hrefOf(teamPlace(team, matchOf));
  const ends = endsOf(team, league.maps);

  const renderEnd = (label: string, m: OnMap | undefined) => (
    <td className="board__end">
      {m ? (
        <>
          <span className="sr">{label} </span>
          {mapName(m.map)}
          {why ? (
            <>
              {" "}
              <small>
                {m.pct}%, {gamesWords(m.games)}
              </small>
            </>
          ) : null}
        </>
      ) : (
        "–"
      )}
    </td>
  );

  return (
    <tr className={team.ours ? "board__us" : undefined}>
      <th scope="row">{team.ours ? <OurName team={team} /> : why ? team.name : <Go href={rowHref}>{team.name}</Go>}</th>
      {league.maps.map((m) => {
        if (why) {
          const on = team.maps.get(m);
          return (
            <td key={m} className="board__map">
              {on ? (
                <>
                  {on.pct}% <small>{gamesWords(on.games)}</small>
                </>
              ) : (
                "–"
              )}
            </td>
          );
        }
        const g = team.maps.get(m)?.grade ?? "few";
        const title = squareTitle(team, m);
        const label = squareLabel(team, m);
        return (
          <td key={m} className="board__map">
            {team.ours || g === "few" ? (
              <i className={`square square--${g}`} role="img" title={title} aria-label={label} />
            ) : (
              <Go
                className={`square square--${g}`}
                href={hrefOf({ ...teamPlace(team, matchOf), map: m })}
                tabIndex={-1}
                title={title}
                aria-label={label}
              />
            )}
          </td>
        );
      })}
      {renderEnd("Strongest", ends?.best)}
      {renderEnd("Weakest", ends?.weakest)}
      {why ? null : (
        <td className="board__go">
          {team.ours ? null : (
            <Go href={rowHref} tabIndex={-1} aria-hidden="true">
              ›
            </Go>
          )}
        </td>
      )}
    </tr>
  );
}

function Board({
  league,
  hasMatches,
  matchOf,
  why,
  assets,
}: {
  league: League;
  hasMatches: boolean;
  matchOf: (team: string) => string | null;
  why: boolean;
  assets: PrepAssets | null;
}) {
  const rowCount = (league.us ? 1 : 0) + league.teams.length + league.few.length + (league.few.length ? 1 : 0);
  const mainRows = [...(league.us ? [league.us] : []), ...league.teams];

  return (
    <table className="board" style={{ "--rows": rowCount } as CSSProperties}>
      <thead>
        <tr>
          <th scope="col">{why ? whichGames(league) : <span className="sr">Team</span>}</th>
          {league.maps.map((m) => (
            <th key={m} scope="col" className="board__map">
              {why ? null : <MapThumb map={m} kind="board" assets={assets} local={hasMatches} />}
              <span className="board__name">{mapName(m)}</span>
            </th>
          ))}
          <th scope="col" className="board__end">
            Strongest
          </th>
          <th scope="col" className="board__end">
            Weakest
          </th>
          {why ? null : <td className="board__go" />}
        </tr>
      </thead>
      {mainRows.length > 0 ? (
        <tbody>
          {mainRows.map((t) => (
            <BoardRow key={t.id} team={t} league={league} matchOf={matchOf} why={why} />
          ))}
        </tbody>
      ) : null}
      {league.few.length > 0 ? (
        <tbody>
          <tr className="board__group">
            <th scope="rowgroup" colSpan={league.maps.length + (why ? 3 : 4)}>
              Few games
            </th>
          </tr>
          {league.few.map((t) => (
            <BoardRow key={t.id} team={t} league={league} matchOf={matchOf} why={why} />
          ))}
        </tbody>
      ) : null}
    </table>
  );
}

export function AllTeams({
  table,
  league,
  why,
  hasMatches,
  matchOf,
  assets,
  entryId,
}: {
  table: Table;
  league: League;
  why: boolean;
  hasMatches: boolean;
  matchOf: (team: string) => string | null;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const navRef = useRef<HTMLElement>(null);

  // On narrow screens the league strip scrolls sideways: bring the active league into view without moving the page.
  useEffect(() => {
    if (why) return;
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const navRect = nav.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    const pad = 16;
    if (itemRect.left < navRect.left + pad) {
      nav.scrollLeft += itemRect.left - navRect.left - pad;
    } else if (itemRect.right > navRect.right - pad) {
      nav.scrollLeft += itemRect.right - navRect.right + pad;
    }
  }, [league.slug, why]);

  const leagueHref = hrefOf({ teams: league.slug });

  if (why) {
    const items: [string, string | null][] = [
      ...(hasMatches ? ([["Opponents", hrefOf({})]] as [string, string][]) : []),
      ["All teams", leagueHref],
      ["Why we say this", null],
    ];
    return (
      <Frame title={`${league.label}: rounds won on each map · Opponent Scout`} kind="table" entry={entryId}>
        <Crumb items={items} />
        <Title>Share of rounds won on each map</Title>
        <p className="lead">{LIMITS}</p>
        <div className="sheet numbers">
          <Board league={league} hasMatches={hasMatches} matchOf={matchOf} why assets={assets} />
        </div>
        <Steps back={["All teams", leagueHref]} />
      </Frame>
    );
  }

  return (
    <Frame title={`${league.label}: all teams · Opponent Scout`} kind="table" entry={entryId}>
      {hasMatches ? <Crumb items={[["Opponents", hrefOf({})], ["All teams", null]]} /> : null}
      <Title>{tableTitle(league)}</Title>
      <div className="leagues">
        <nav ref={navRef} aria-label="Leagues">
          <ul>
            {table.leagues.map((x) => (
              <li key={x.slug}>
                <Go href={hrefOf({ teams: x.slug })} aria-current={x.slug === league.slug ? "page" : undefined}>
                  {x.label}
                </Go>
              </li>
            ))}
          </ul>
        </nav>
        <FindTeam table={table} matchOf={matchOf} />
      </div>
      <Board league={league} hasMatches={hasMatches} matchOf={matchOf} why={false} assets={assets} />
      <div className="under">
        <ul className="key" aria-label="What the squares mean">
          {GRADES.map((g) => (
            <li key={g}>
              <i className={`square square--${g}`} />
              {GRADE_NAME[g]}
            </li>
          ))}
        </ul>
        <Go className="why" href={hrefOf({ teams: league.slug, show: "why" })}>
          Why we say this
        </Go>
      </div>
    </Frame>
  );
}
