// The first screen: who is strong on which map? One league's teams against its maps, a square per team and map.
// At 900 px and below a list with each team's best and weakest map takes the table's place.
import { MapArt } from "../components/MapArt";
import type { PrepAssets } from "../prep/assets";
import { inPage, navigate } from "../prep/nav";
import { leagueShort } from "./names";
import { TeamMark } from "./parts";
import { boardHref, mapHref, teamHref } from "./route";
import { MIN_TEAM_MAPS, OUR_TEAMS, bestAndWeakest, boardMaps, boardRows, mapsSpan, pct, shade, squareLabel, title, type Team, type TeamMap } from "./rules";

const go = (href: string) => inPage(() => navigate(href));

function Square({ t, m }: { t: Team; m: TeamMap | undefined }) {
  if (!m) return <span className="tm-sq tm-sq--none" />;
  const label = squareLabel(t, m);
  const href = mapHref(t.id, m.map);
  return m.thin ? (
    <a className="tm-sq tm-sq--thin" href={href} onClick={go(href)} title={label} aria-label={label} tabIndex={-1}>
      ·
    </a>
  ) : (
    <a className={`tm-sq tm-s${shade(m.rate)}`} href={href} onClick={go(href)} title={label} aria-label={label} tabIndex={-1}>
      {pct(m.rate)}
    </a>
  );
}

export function Board({
  teams,
  categories,
  league,
  more,
  onMore,
  assets,
  art,
}: {
  teams: readonly Team[];
  categories: readonly string[];
  league: string;
  more: boolean;
  onMore: () => void;
  assets: PrepAssets | null;
  /** Null until the match list is answered; then whether small map pictures exist. */
  art: boolean | null;
}) {
  const { rows, hidden } = boardRows(teams, league, more);
  const maps = boardMaps(teams, league);
  const us = rows.find((t) => OUR_TEAMS.has(t.id));
  const when = mapsSpan(rows);
  const pic = (map: string, className: string) => (art === null ? null : <MapArt key={`${map}${art}`} map={map} assets={assets} className={className} local={art} />);
  const ramp = (rates: number[]) => (
    <span className="tm-key__ramp" aria-hidden>
      {rates.map((r) => (
        <i key={r} className={`tm-s${shade(r)}`} />
      ))}
    </span>
  );
  return (
    <main>
      <header className="tm-head">
        <div>
          <h1 tabIndex={-1} data-step-heading>
            Who is strong on which map?
          </h1>
          <p>Light squares: the team wins half or more of its rounds there. Dark squares: it loses more. Open a team to see how it plays, or a square for that map.</p>
        </div>
      </header>
      <nav className="tm-leagues" aria-label="Leagues">
        {categories.map((c) => {
          const href = boardHref(c);
          return (
            <a key={c} className={c === league ? "tm-lg tm-lg--on" : "tm-lg"} href={href} onClick={go(href)} aria-current={c === league ? "page" : undefined}>
              {leagueShort(c)} {teams.filter((t) => t.category === c).length}
            </a>
          );
        })}
      </nav>

      <table className="tm-board">
        <caption className="tm-sr">
          {league}: share of rounds won per team and map. {when}.
        </caption>
        <colgroup>
          <col className="tm-col-team" />
          <col className="tm-col-rec" />
          {maps.map((m) => (
            <col key={m} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              <span className="tm-sr">Team</span>
            </th>
            <th scope="col">
              <span className="tm-sr">Maps won and lost</span>
            </th>
            {maps.map((m) => (
              <th key={m} scope="col">
                <span className="tm-bmap">
                  {pic(m, "")}
                  <span>{title(m)}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const byMap = new Map(t.maps.map((m) => [m.map, m]));
            const href = teamHref(t.id);
            return (
              <tr key={t.id} className={t === us ? "tm-us" : undefined}>
                <th scope="row">
                  <a className="tm-bteam" href={href} onClick={go(href)}>
                    <TeamMark id={t.id} name={t.name} />
                    <span title={t.name}>{t.name}</span>
                  </a>
                </th>
                <td className="tm-brec">
                  {t.w}–{t.n - t.w}
                </td>
                {maps.map((m) => (
                  <td key={m}>
                    <Square t={t} m={byMap.get(m)} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <ul className="tm-blist">
        {rows.map((t) => {
          const two = bestAndWeakest(t);
          const href = teamHref(t.id);
          const part = (k: string, m: TeamMap) => (
            <span className="tm-bl__m">
              {pic(m.map, "")}
              <span>{k}</span>
              <b>{title(m.map)}</b>
              <em className={`tm-s${shade(m.rate)}`}>{pct(m.rate)}</em>
            </span>
          );
          return (
            <li key={t.id} className={t === us ? "tm-us" : undefined}>
              <a className="tm-bl" href={href} onClick={go(href)}>
                <TeamMark id={t.id} name={t.name} />
                <span className="tm-bl__n" title={t.name}>
                  {t.name}
                </span>
                <span className="tm-brec">
                  {t.w}–{t.n - t.w}
                </span>
                {two ? (
                  <span className="tm-bl__two">
                    {part("Best", two.best)}
                    {part("Weakest", two.weakest)}
                  </span>
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>

      <div className="tm-key">
        <span>
          loses more rounds {ramp([0.35, 0.42, 0.47])}50%{ramp([0.52, 0.57, 0.63])} wins more rounds
        </span>
        <span className="tm-key__d">
          <b>·</b> played once or twice, too few to judge
        </span>
        <span>
          Next to the name: maps won and lost{us ? `. ${us.name} stays on top, the others by map wins` : ""}
        </span>
        {when ? <span>{when}</span> : null}
      </div>
      {hidden ? (
        <button type="button" className="tm-few" onClick={onMore}>
          Show {hidden} more {hidden === 1 ? "team" : "teams"} with fewer than {MIN_TEAM_MAPS} maps
        </button>
      ) : null}
    </main>
  );
}
