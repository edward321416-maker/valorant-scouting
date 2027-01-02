// After the match: what became of the maps we advised (view=after-maps) and the whole list (&show=why).
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { resultLine, type Advice, type After } from "./after";
import type { MatchPrep } from "../prep/model";
import { ScoutSteps } from "./PrepSteps";
import { Frame } from "./Frame";
import { BareMap } from "./MapPicture";
import { SHELF_NAME } from "./Maps";
import { mapName, shortTeam } from "./names";
import { Crumb, Go, Steps, Title } from "./parts";
import { hrefOf } from "./route";

export function AfterMaps({
  entry,
  prep,
  after,
  advice,
  why,
  hasHabits,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  after: After;
  advice: Advice;
  why: boolean;
  hasHabits: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const us = shortTeam(entry.us.name);
  const them = shortTeam(entry.them.name);
  const mapsHref = hrefOf({ match: entry.series });
  const afterMapsHref = hrefOf({ match: entry.series, view: "after-maps" });

  if (why) {
    return (
      <Frame title={`Did it come true? The maps, why · ${them} · Opponent Scout`} kind="after" entry={entryId}>
        <ScoutSteps entry={entry} prep={prep} back={["Did it come true?", afterMapsHref]} />
        <Crumb
          items={[
            ["Opponents", hrefOf({})],
            [them, mapsHref],
            ["After the match", afterMapsHref],
            ["Why we say this", null],
          ]}
        />
        <Title>Our list and what happened</Title>
        <p className="lead">{resultLine(after, us, them)}</p>
        <div className="sheet rates">
          <table>
            <colgroup>
              <col />
              <col />
              <col className="rates__score" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr">Map</span>
                </th>
                <th scope="col">What happened</th>
                <th scope="col" className="us">
                  {us}&apos;s score
                </th>
              </tr>
            </thead>
            {advice.groups.map((g) => (
              <tbody key={g.key}>
                <tr>
                  <th scope="rowgroup" colSpan={3}>
                    {g.key === "other" ? "Not on our list" : SHELF_NAME[g.key]}
                  </th>
                </tr>
                {g.rows.map((r) => (
                  <tr key={r.map}>
                    <th scope="row">{mapName(r.map)}</th>
                    <td>{r.happened}</td>
                    <td>{r.score ? <b>{r.score}</b> : "–"}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <Steps back={["Back", afterMapsHref]} />
      </Frame>
    );
  }

  const back: [string, string] = hasHabits ? ["Habits", hrefOf({ match: entry.series, view: "after" })] : ["Maps", mapsHref];

  return (
    <Frame title={`Did it come true? The maps · ${them} · Opponent Scout`} kind="after" entry={entryId}>
      <ScoutSteps entry={entry} prep={prep} back={["Scout", mapsHref]} />
      <div className="split">
        <div className="say">
          <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], ["After the match", null]]} />
          <div className="say__mid">
            <Title>{advice.title}</Title>
            {advice.score ? <p className="score">{advice.score}</p> : null}
            <p className="say__more">{advice.text}</p>
            <Go className="why" href={hrefOf({ match: entry.series, view: "after-maps", show: "why" })}>
              Why we say this
            </Go>
          </div>
        </div>
        <BareMap map={advice.map} assets={assets} />
      </div>
      <Steps back={back} next={["Next opponent", hrefOf({})]} />
    </Frame>
  );
}
