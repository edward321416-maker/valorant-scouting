// Maps screen: the veto plan as a shelf of map groups, with watched player counts and usual-ban notes.
import type { CSSProperties } from "react";
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import type { MatchPrep } from "../prep/model";
import { Frame } from "./Frame";
import { watchedOn } from "./five.ts";
import type { MatchPath } from "./matchPath";
import { modelSrc } from "./MapPicture";
import { hasModel } from "./models";
import { mapName, playersToWatch, shortTeam } from "./names";
import { Crumb, Go, Title } from "./parts";
import { hrefOf, type AfterView } from "./route";
import { mapsTitle, shelfOf, type ShelfGroup, type ShelfKey } from "./shelf";

export const SHELF_NAME: Record<ShelfKey, string> = {
  pick: "Pick",
  practice: "Practice",
  ban: "Ban",
  hold: "Can't tell yet",
};

const SHELF_CLS: Record<ShelfKey, string> = {
  pick: "group--first",
  practice: "group--do",
  ban: "group--ban",
  hold: "group--wait",
};

export function Maps({
  entry,
  prep,
  path,
  hasSheet,
  after,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  path: MatchPath | null;
  hasSheet: boolean;
  after: AfterView | null;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const groups = mapGroups(prep);
  const sh = shelfOf(groups);
  const home: [string, string] = ["Opponents", hrefOf({})];

  const renderMap = (m: string) => {
    const watched = watchedOn(path?.maps[m]);
    const line = sh.usualBans.includes(m) ? "our usual ban" : watched > 0 ? playersToWatch(watched) : "";
    const model = hasModel(m);
    const icon = model ? modelSrc(m, true) : (assets?.maps[m]?.minimap ?? null);
    return (
      <li key={m}>
        <Go className="map" href={hrefOf({ match: entry.series, map: m })}>
          <span className={model ? "map__pic" : "map__pic map__pic--flat"}>{icon ? <img src={icon} alt="" /> : null}</span>
          <b className="map__name">{mapName(m)}</b>
          <span className="map__line">{line}</span>
        </Go>
      </li>
    );
  };

  const renderGroup = (g: ShelfGroup) => (
    <section key={g.key} className={`group ${SHELF_CLS[g.key]}`} style={{ "--n": g.maps.length } as CSSProperties}>
      <h2>{SHELF_NAME[g.key]}</h2>
      <ul className="maps">{g.maps.map(renderMap)}</ul>
    </section>
  );

  return (
    <Frame title={`${them} · Opponent Scout`} kind="maps" entry={entryId}>
      <Crumb items={[home, [them, null]]} />
      <Title>{mapsTitle(groups)}</Title>
      {groups.length > 0 ? (
        <>
          {sh.all ? (
            <div className="shelf shelf--all">
              <section className="group">
                <h2>{SHELF_NAME.hold}</h2>
                <ul className="maps maps--all">{sh.all.map(renderMap)}</ul>
              </section>
            </div>
          ) : (
            <div className={sh.one ? "shelf shelf--one" : "shelf"}>
              {sh.one ? renderGroup(sh.one) : null}
              {[sh.top, sh.bottom]
                .filter((row) => row.length > 0)
                .map((row, i) => (
                  <div key={i} className="shelf__row">
                    {row.map(renderGroup)}
                  </div>
                ))}
            </div>
          )}
          <div className="doors">
            {hasSheet ? (
              <Go className="door" href={hrefOf({ match: entry.series, view: "sheet" })}>
                Sheet for the players
              </Go>
            ) : null}
            {after ? (
              <Go className="door" href={hrefOf({ match: entry.series, view: after })}>
                Did it come true?
              </Go>
            ) : null}
            <Go className="why" href={hrefOf({ match: entry.series, show: "why" })}>
              Why we say this
            </Go>
          </div>
        </>
      ) : null}
    </Frame>
  );
}
