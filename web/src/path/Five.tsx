// Five-agents screen and its "Why we say this" recent-games view for one map.
import { MapAgents } from "./MapAgents";
import { useEffect, useSyncExternalStore } from "react";
import { dayOf } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { habitId } from "../prep/noteSync";
import { Composition, type MatchContext } from "./Composition";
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
import { eligibleFive } from "./eligible";
import { hrefOf } from "./route";
import { stepAfter, type Walk } from "./walk";

const desktop = window.matchMedia("(min-width: 1001px)");
function subscribe(change: () => void) {
  desktop.addEventListener("change", change);
  return () => desktop.removeEventListener("change", change);
}

export function Five({
  walk,
  match,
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
  match?: MatchContext;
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
  const candidate = path?.maps[map];
  const mapData = candidate && (!match || Array.isArray(candidate.recent) && candidate.recent.every((g) =>
    eligibleFive(g, match.entry.series, match.prep.as_of.cutoff_utc))) ? candidate : null;
  const view = fiveOf(map, them, mapData, firstOfStage);
  const showWhy = why && view.cards.length > 0 && mapData !== null;

  const nextMapStep = stepAfter(walk, map);
  const next: [string, string] | null = mapHabits.length
    ? [`Next: ${mapHabits[0].player.name}`, hrefOf({ ...walk.at, map, habit: mapHabits[0].player.id })]
    : nextMapStep;

  const model = hasModel(map);

  // Preload the large model picture while the five are on screen so the first habit screen does not start empty.
  useEffect(() => {
    if (showWhy || view.cards.length === 0 || mapHabits.length === 0) return;
    if (model) new Image().src = modelSrc(map);
    void loadClose(map).then((close) => {
      if (close?.own) new Image().src = closeSrc(map);
    });
  }, [showWhy, view.cards.length, mapHabits.length, model, map]);

  const wide = useSyncExternalStore(subscribe, () => desktop.matches);
  const coach = match && !showWhy && wide;
  const pageTitle = showWhy
    ? `${mapLabel}: why these five · ${them} · Opponent Scout`
    : `${mapLabel}: the five · ${them} · Opponent Scout`;

  return (
    <Frame title={pageTitle} kind="five" entry={entryId}>
      {coach ? <MapAgents key={map} match={match} map={map} assets={assets} recent={!!mapData?.recent.length} />
      : match && !showWhy ? (
        <Composition match={match} map={map} pathFive={mapData?.recent[0]?.five} assets={assets} links={mapHabits} note={view.note} />
      ) : <div className="split">
        <div className="say">
          <Crumb items={match ? [["Opponents", hrefOf({})], [them, hrefOf({ ...walk.at, open: map })], [mapLabel, null]] : [...walk.above, [mapLabel, null]]} />
          <div className="say__mid">
            <p className="say__when">When {them} choose their agents</p>
            <Title>{match ? `${them} on ${mapLabel}` : view.title}</Title>
            {!match && view.fact ? <p className="say__fact">{view.fact}</p> : null}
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
      </div>}
      {(!coach || !!next) && <Steps
        back={["Maps", hrefOf({ ...walk.at, open: map })]}
        restoreBack
        next={next}
        faces={<Faces at={walk.at} map={map} habits={mapHabits} current={null} assets={assets} />}
      />}
    </Frame>
  );
}
