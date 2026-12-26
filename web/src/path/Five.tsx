// Five-agents screen and its "Why we say this" recent-games view for one map.
import { dayOf, lineupNote, type MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import type { MatchPrep } from "../prep/model";
import { Frame } from "./Frame";
import { fiveOf, watchedOn } from "./five.ts";
import type { MatchPath } from "./matchPath";
import { agentName, dayKey, mapName, shortTeam } from "./names";
import { Crumb, Go, Stand, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import { pathMaps } from "./shelf";

export function Five({
  entry,
  prep,
  path,
  map,
  why,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  path: MatchPath | null;
  map: string;
  why: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const mapLabel = mapName(map);
  const mapData = path ? (path.maps[map] ?? null) : null;
  const view = fiveOf(map, them, mapData, lineupNote(entry) !== null);
  const showWhy = why && view.cards.length > 0 && mapData !== null;

  const walk = pathMaps(mapGroups(prep), (m) => watchedOn(path?.maps[m]));
  const at = walk.indexOf(map);
  const nextMap = at < 0 ? walk[0] : walk[at + 1];
  const next: [string, string] | null = nextMap
    ? [`Next map: ${mapName(nextMap)}`, hrefOf({ match: entry.series, map: nextMap, why: false })]
    : null;
  const mapsHref = hrefOf({ match: entry.series, map: null, why: false });
  const minimap = assets?.maps[map]?.minimap ?? null;

  const pageTitle = showWhy
    ? `${mapLabel}: why these five · ${them} · Opponent Scout`
    : `${mapLabel}: the five · ${them} · Opponent Scout`;

  return (
    <Frame title={pageTitle} kind="five" entry={entryId}>
      <div className="split">
        <div className="say">
          <Crumb items={[["Opponents", hrefOf({ match: null, map: null, why: false })], [them, mapsHref], [mapLabel, null]]} />
          <div className="say__mid">
            <p className="say__when">When {them} choose their agents</p>
            <Title>{view.title}</Title>
            {view.fact ? <p className="say__fact">{view.fact}</p> : null}
            {view.more ? <p className="say__more">{view.more}</p> : null}
            {view.note ? <p className="say__more">{view.note}</p> : null}
            {view.cards.length > 0 ? (
              <Go className="why" href={hrefOf({ match: entry.series, map, why: !showWhy })}>
                {showWhy ? "Back to the five" : "Why we say this"}
              </Go>
            ) : null}
          </div>
        </div>

        {showWhy ? (
          <section className="sheet games">
            <h2>{mapData.recent.length === 1 ? "Their last game here" : `Their last ${mapData.recent.length} games here`}</h2>
            <ol>
              {mapData.recent.map((g) => (
                <li key={`${g.series_id}-${g.game_number}`}>
                  <time dateTime={dayKey(g.date)}>{dayOf(g.date)}</time>
                  <span className="games__five">
                    {g.five.map((p) => {
                      const icon = assets?.agentIcon[p.agent.toLowerCase()];
                      const label = `${p.name}: ${agentName(p.agent)}`;
                      return icon ? (
                        <img key={p.id} src={icon} alt={label} title={label} />
                      ) : (
                        <span key={p.id} title={label}>
                          {agentName(p.agent)}
                        </span>
                      );
                    })}
                  </span>
                  <span>vs {shortTeam(g.opponent)}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : view.cards.length > 0 ? (
          <ul className="five">
            {view.cards.map((c) => {
              const cls = c.gone ? "five__gone" : c.watch ? "five__watch" : undefined;
              const portrait = assets?.agentPortrait[c.agent.toLowerCase()];
              return (
                <li key={c.id} className={cls}>
                  <Stand img={portrait} />
                  <b>{agentName(c.agent)}</b>
                  <span className="five__who" data-name="">
                    {c.name}
                  </span>
                  {c.gone ? (
                    <span className="sr">not in their latest line-up</span>
                  ) : c.watch ? (
                    <span className="sr">player to watch</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="alone">{minimap ? <img src={minimap} alt={`${mapLabel} from above`} /> : null}</div>
        )}
      </div>
      <Steps back={["Maps", mapsHref]} next={next} />
    </Frame>
  );
}
