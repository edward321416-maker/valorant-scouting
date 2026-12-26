// "Who wins more rounds on each map": the round-rate table behind a match's map plan.
import type { CSSProperties } from "react";
import type { MatchEntry } from "../matchLink";
import { mapGroups } from "../prep/groups";
import type { MatchPrep, TeamSide } from "../prep/model";
import { pickLine } from "../prep/plan";
import { Frame } from "./Frame";
import { SHELF_NAME } from "./Maps";
import { mapName, shortTeam } from "./names";
import { Crumb, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import { shelfOf, type ShelfGroup } from "./shelf";

function RateCell({ side, cls }: { side: TeamSide | undefined; cls: "us" | "them" }) {
  if (!side || side.round_rate == null || !side.maps) return <td>not played</td>;
  const pct = Math.round(side.round_rate * 100);
  return (
    <td>
      <span className={`rate ${cls}`}>
        <i style={{ "--p": pct } as CSSProperties} />
        <span>{pct}%</span>
        <small>
          {side.maps} {side.maps === 1 ? "game" : "games"}
        </small>
      </span>
    </td>
  );
}

export function WhyMaps({ entry, prep, entryId }: { entry: MatchEntry; prep: MatchPrep; entryId: string }) {
  const us = shortTeam(entry.us.name);
  const them = shortTeam(entry.them.name);
  const groups = mapGroups(prep);
  const sh = shelfOf(groups);
  const rows: ShelfGroup[] = sh.all ? [{ key: "hold", maps: sh.all }] : sh.groups;
  const byMap = new Map(prep.maps.map((m) => [m.map, m]));
  const mapsHref = hrefOf({ match: entry.series, map: null, why: false });

  const pl = pickLine(prep);
  const lead =
    pl?.pick && pl.take
      ? `If ${mapName(pl.pick)} is banned, take ${mapName(pl.take)}.`
      : pl && !pl.pick && pl.take
        ? `If you need a pick, take ${mapName(pl.take)}.`
        : null;

  return (
    <Frame title={`${them}: why these maps · Opponent Scout`} kind="rates" entry={entryId}>
      <Crumb items={[["Opponents", hrefOf({ match: null, map: null, why: false })], [them, mapsHref], ["Why we say this", null]]} />
      <Title>Who wins more rounds on each map</Title>
      {lead ? <p className="lead">{lead}</p> : null}
      <div className="sheet rates">
        <table>
          <colgroup>
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                {prep.as_of.scope.leagues.join(", ")} {prep.as_of.scope.season}
              </th>
              <th scope="col" className="us">
                {us}
              </th>
              <th scope="col" className="them">
                {them}
              </th>
            </tr>
          </thead>
          {rows.map((g) => (
            <tbody key={g.key}>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  {SHELF_NAME[g.key]}
                </th>
              </tr>
              {g.maps.map((m) => {
                const info = byMap.get(m);
                return (
                  <tr key={m}>
                    <th scope="row">{mapName(m)}</th>
                    <RateCell side={info?.us} cls="us" />
                    <RateCell side={info?.them} cls="them" />
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      <Steps back={["Maps", mapsHref]} />
    </Frame>
  );
}
