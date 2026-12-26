// Five-agents screen and its "Why we say this" recent-games view for one map.
import { useEffect } from "react";
import { dayOf, lineupNote, type MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import type { Habit } from "../prep/habit";
import type { MatchPrep } from "../prep/model";
import { habitId } from "../prep/noteSync";
import { Frame } from "./Frame";
import { MapGround, modelSrc } from "./MapPicture";
import { fiveOf, watchedOn } from "./five.ts";
import { doesLine } from "./habitWords";
import type { MatchPath } from "./matchPath";
import { hasModel } from "./models";
import { agentName, dayKey, mapName, shortTeam } from "./names";
import { Crumb, Faces, Go, Stand, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import { nextMap } from "./shelf";

export function Five({
  entry,
  prep,
  path,
  map,
  why,
  mapHabits,
  extraHabits,
  hasSheet,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  path: MatchPath | null;
  map: string;
  why: boolean;
  mapHabits: readonly Habit[];
  extraHabits: readonly Habit[];
  hasSheet: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const mapLabel = mapName(map);
  const mapData = path ? (path.maps[map] ?? null) : null;
  const view = fiveOf(map, them, mapData, lineupNote(entry) !== null);
  const showWhy = why && view.cards.length > 0 && mapData !== null;

  const following = nextMap(mapGroups(prep), (m) => watchedOn(path?.maps[m]), map);
  const nextMapStep: [string, string] | null = following
    ? [`Next map: ${mapName(following)}`, hrefOf({ match: entry.series, map: following })]
    : hasSheet
      ? ["Sheet for the players", hrefOf({ match: entry.series, view: "sheet" })]
      : null;
  const next: [string, string] | null = mapHabits.length
    ? [`Next: ${mapHabits[0].player.name}`, hrefOf({ match: entry.series, map, habit: mapHabits[0].player.id })]
    : nextMapStep;

  const mapsHref = hrefOf({ match: entry.series });
  const minimap = assets?.maps[map]?.minimap ?? null;
  const model = hasModel(map);

  // Preload the large model picture while the five are on screen so the first habit screen does not start empty.
  useEffect(() => {
    if (showWhy || view.cards.length === 0 || mapHabits.length === 0 || !model) return;
    new Image().src = modelSrc(map);
  }, [showWhy, view.cards.length, mapHabits.length, model, map]);

  const pageTitle = showWhy
    ? `${mapLabel}: why these five · ${them} · Opponent Scout`
    : `${mapLabel}: the five · ${them} · Opponent Scout`;

  return (
    <Frame title={pageTitle} kind="five" entry={entryId}>
      <div className="split">
        <div className="say">
          <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], [mapLabel, null]]} />
          <div className="say__mid">
            <p className="say__when">When {them} choose their agents</p>
            <Title>{view.title}</Title>
            {view.fact ? <p className="say__fact">{view.fact}</p> : null}
            {view.more ? <p className="say__more">{view.more}</p> : null}
            {view.note ? <p className="say__more">{view.note}</p> : null}
            {view.cards.length > 0 ? (
              <Go className="why" href={hrefOf({ match: entry.series, map, show: showWhy ? null : "why" })}>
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
            {extraHabits.length > 0 ? (
              <>
                <h2>Also seen here</h2>
                <ul className="games__also">
                  {extraHabits.map((h) => (
                    <li key={habitId(h)}>
                      <b data-name="">{h.player.name}</b> {doesLine(h)} ({h.side})
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : view.cards.length > 0 ? (
          <ul className="five">
            {view.cards.map((c) => {
              const cls = c.gone ? "five__gone" : c.watch ? "five__watch" : undefined;
              const portrait = assets?.agentPortrait[c.agent.toLowerCase()];
              const habit = c.watch ? mapHabits.find((h) => h.player.id === c.id) : undefined;
              const inner = (
                <>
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
                </>
              );
              return (
                <li key={c.id} className={cls}>
                  {habit ? <Go href={hrefOf({ match: entry.series, map, habit: habit.player.id })}>{inner}</Go> : inner}
                </li>
              );
            })}
          </ul>
        ) : model ? (
          <MapGround map={map} ariaLabel={`${mapLabel} from above`} />
        ) : (
          <div className="alone">{minimap ? <img src={minimap} alt={`${mapLabel} from above`} /> : null}</div>
        )}
      </div>
      <Steps
        back={["Maps", mapsHref]}
        next={next}
        faces={<Faces series={entry.series} map={map} habits={mapHabits} current={null} assets={assets} />}
      />
    </Frame>
  );
}
