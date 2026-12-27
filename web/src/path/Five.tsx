// Five-agents screen and its "Why we say this" recent-games view for one map.
import { useEffect } from "react";
import { dayOf } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { habitId } from "../prep/noteSync";
import { Frame } from "./Frame";
import { closeSrc } from "./CloseUp";
import { BareMap, modelSrc } from "./MapPicture";
import { fiveOf } from "./five.ts";
import { doesLine } from "./habitWords";
import { loadClose } from "./load";
import type { PathParts } from "./matchPath";
import { hasModel } from "./models";
import { agentName, dayKey, mapName, shortTeam } from "./names";
import { Crumb, Faces, Go, Stand, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import { stepAfter, type Walk } from "./walk";

export function Five({
  walk,
  path,
  map,
  why,
  mapHabits,
  extraHabits,
  firstOfStage,
  assets,
  entryId,
}: {
  walk: Walk;
  path: PathParts | null;
  map: string;
  why: boolean;
  mapHabits: readonly Habit[];
  extraHabits: readonly Habit[];
  firstOfStage: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = walk.them;
  const mapLabel = mapName(map);
  const mapData = path ? (path.maps[map] ?? null) : null;
  const view = fiveOf(map, them, mapData, firstOfStage);
  const showWhy = why && view.cards.length > 0 && mapData !== null;

  const nextMapStep = stepAfter(walk, map);
  const next: [string, string] | null = mapHabits.length
    ? [`Next: ${mapHabits[0].player.name}`, hrefOf({ ...walk.at, map, habit: mapHabits[0].player.id })]
    : nextMapStep;

  const mapsHref = walk.above[walk.above.length - 1][1];
  const model = hasModel(map);

  // Preload the large model picture while the five are on screen so the first habit screen does not start empty.
  useEffect(() => {
    if (showWhy || view.cards.length === 0 || mapHabits.length === 0) return;
    if (model) new Image().src = modelSrc(map);
    void loadClose(map).then((close) => {
      if (close?.own) new Image().src = closeSrc(map);
    });
  }, [showWhy, view.cards.length, mapHabits.length, model, map]);

  const pageTitle = showWhy
    ? `${mapLabel}: why these five · ${them} · Opponent Scout`
    : `${mapLabel}: the five · ${them} · Opponent Scout`;

  return (
    <Frame title={pageTitle} kind="five" entry={entryId}>
      <div className="split">
        <div className="say">
          <Crumb items={[...walk.above, [mapLabel, null]]} />
          <div className="say__mid">
            <p className="say__when">When {them} choose their agents</p>
            <Title>{view.title}</Title>
            {view.fact ? <p className="say__fact">{view.fact}</p> : null}
            {view.more ? <p className="say__more">{view.more}</p> : null}
            {view.note ? <p className="say__more">{view.note}</p> : null}
            {view.cards.length > 0 ? (
              <Go className="why" href={hrefOf({ ...walk.at, map, show: showWhy ? null : "why" })}>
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
                  {habit ? <Go href={hrefOf({ ...walk.at, map, habit: habit.player.id })}>{inner}</Go> : inner}
                </li>
              );
            })}
          </ul>
        ) : (
          <BareMap map={map} assets={assets} />
        )}
      </div>
      <Steps
        back={["Maps", mapsHref]}
        next={next}
        faces={<Faces at={walk.at} map={map} habits={mapHabits} current={null} assets={assets} />}
      />
    </Frame>
  );
}
