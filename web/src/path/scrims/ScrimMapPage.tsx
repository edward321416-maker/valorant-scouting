// One map screen (?scrims=map&map=<map>): wanted five sidebar + scrim list for that map.
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { MapThumb } from "../MapPicture";
import { agentName, mapName } from "../names";
import { Crumb, Go, Steps, Title } from "../parts";
import { hrefOf } from "../route";
import { countMaps } from "./counts";
import type { ScrimBook, ScrimMap } from "./model";
import type { UndoScrim } from "./store";
import { scrimListRows } from "./view";
import { mapHeadline, mapSummaryLine, NO_WANTED_FIVE_LABEL, recordLabel, recordText } from "./words";
import { AgentFace, BannerBar, ExampleNotice, ScrimListTable, type ScrimBanner } from "./ScrimParts";

export function ScrimMapPage({
  map,
  book,
  example,
  unavailableReason,
  unreadableNotice,
  banner,
  showAll,
  onShowAll,
  onStartOwn,
  onUndo,
  assets,
  entryId,
}: {
  map: ScrimMap;
  book: ScrimBook;
  example: boolean;
  unavailableReason: string | null;
  unreadableNotice: string | null;
  banner: ScrimBanner | null;
  showAll: boolean;
  onShowAll: () => void;
  onStartOwn: () => void;
  onUndo: (undo: UndoScrim) => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const row = countMaps(book).find((r) => r.map === map)!;
  const rows = scrimListRows(book, { map });
  const summary = mapSummaryLine(row);
  const title = mapName(map);

  return (
    <Frame title={`${title} · Our scrims · Opponent Scout`} kind="scrims" entry={entryId}>
      <Crumb items={[["Our scrims", hrefOf({ scrims: { view: "maps" } })], [title, null]]} />
      <Title>{mapHeadline(row)}</Title>
      {summary ? <p className="lead">{summary}</p> : null}

      {example ? <ExampleNotice unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} />

      <div className="scrim-map-layout">
        <aside className="scrim-side" aria-label={`The five we want on ${title}`}>
          <div className="scrim-side__pic">
            <MapThumb map={map} kind="map" assets={assets} local={false} />
          </div>
          <div className="scrim-side__rule" />
          <div className="scrim-side__head">
            <h2>The five we want</h2>
            {!example ? (
              <Go className="link" href={hrefOf({ scrims: { view: "five", map } })}>
                {row.wanted ? "Change" : "Choose"}
              </Go>
            ) : null}
          </div>
          {row.wanted ? (
            <>
              <ul className="scrim-wanted-grid">
                {row.wanted.map((agent) => (
                  <li key={agent}>
                    <AgentFace agent={agent} assets={assets} size="side" />
                    <span>{agentName(agent)}</span>
                  </li>
                ))}
              </ul>
              <div className="scrim-side__stats">
                <div className="scrim-stat">
                  <strong aria-label={row.withWantedFive && row.withWantedFive.games > 0 ? recordLabel(row.withWantedFive) : "None"}>
                    {row.withWantedFive && row.withWantedFive.games > 0 ? recordText(row.withWantedFive) : "—"}
                  </strong>
                  <span>With this five</span>
                </div>
                <div className="scrim-stat">
                  <strong aria-label={row.withAnotherFive && row.withAnotherFive.games > 0 ? recordLabel(row.withAnotherFive) : "None"}>
                    {row.withAnotherFive && row.withAnotherFive.games > 0 ? recordText(row.withAnotherFive) : "—"}
                  </strong>
                  <span>With other fives</span>
                </div>
              </div>
            </>
          ) : (
            <p className="quiet">{NO_WANTED_FIVE_LABEL}</p>
          )}
        </aside>

        <section className="scrim-card scrim-map-list" aria-label={`Scrims on ${title}`}>
          <h2 className="scrim-card__title">Scrims on {title}</h2>
          {rows.length > 0 ? (
            <ScrimListTable rows={rows} showMap={false} editable={!example} showAll={showAll} onShowAll={onShowAll} assets={assets} />
          ) : (
            <p className="quiet">No scrims on {title} yet.</p>
          )}
        </section>
      </div>

      <Steps
        back={["All scrim maps", hrefOf({ scrims: { view: "maps" } })]}
        next={["Add a scrim", hrefOf({ scrims: { view: "add", map } })]}
      />
    </Frame>
  );
}
