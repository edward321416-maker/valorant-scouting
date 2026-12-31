// One map screen (?scrims=map&map=<map>): wanted five sidebar + scrim list for that map.
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { MapThumb } from "../MapPicture";
import { agentName, mapName } from "../names";
import { Crumb, Go, Steps, Title } from "../parts";
import { hrefOf } from "../route";
import { countMaps, wantedLineup } from "./counts";
import type { Lineup, ScrimBook, ScrimMap } from "./model";
import type { ScrimPlace } from "./route";
import type { UndoScrim } from "./store";
import { scrimListRows } from "./view";
import { LINEUP_STATUS, mapHeadline, mapSummaryLine, NO_WANTED_FIVE_LABEL, recordLabel, recordText } from "./words";
import { AgentFace, BannerBar, ExampleNotice, ScrimListTable, type ScrimBanner } from "./ScrimParts";

function LineupFaces({ lineup, assets }: { lineup: Lineup; assets: PrepAssets | null }) {
  return <ul className="scrim-wanted-grid">
    {lineup.five.map(agent => <li key={agent}>
      <AgentFace agent={agent} assets={assets} size="side" />
      <span>{agentName(agent)}</span>
      {lineup.players?.[agent] && <bdi>{lineup.players[agent]}</bdi>}
    </li>)}
  </ul>;
}

export function ScrimMapPage({
  map,
  book,
  example,
  viewOnly = false,
  linkTo = (place) => hrefOf({ scrims: place }),
  unavailableReason,
  unreadableNotice,
  banner,
  showAll,
  onShowAll,
  returning,
  onStartOwn,
  onUndo,
  assets,
  entryId,
}: {
  map: ScrimMap;
  book: ScrimBook;
  example: boolean;
  viewOnly?: boolean;
  linkTo?: (place: ScrimPlace) => string;
  unavailableReason: string | null;
  unreadableNotice: string | null;
  banner: ScrimBanner | null;
  showAll: boolean;
  onShowAll: () => void;
  returning?: boolean;
  onStartOwn?: () => void;
  onUndo?: (undo: UndoScrim) => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const row = countMaps(book).find((r) => r.map === map)!;
  const rows = scrimListRows(book, { map });
  const main = wantedLineup(book, map, "Main");
  const sub = wantedLineup(book, map, "Sub");
  const summary = mapSummaryLine(row);
  const title = mapName(map);

  return (
    <Frame title={`${title} · Our scrims · Opponent Scout`} kind="scrims" entry={entryId} viewOnly={viewOnly}>
      <Crumb items={[["Our scrims", linkTo({ view: "maps" })], [title, null]]} />
      <Title>{mapHeadline(row)}</Title>
      {summary ? <p className="lead">{summary}</p> : null}

      {!viewOnly && example && onStartOwn ? <ExampleNotice returning={returning} unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      {viewOnly && banner && <p className="scrim-notice">{banner.text}</p>}
      {!viewOnly ? <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} /> : null}

      <div className="scrim-map-layout">
        <aside className="scrim-side" aria-label={`The five we want on ${title}`}>
          <div className="scrim-side__pic">
            <MapThumb key={map} map={map} kind="map" assets={assets} local />
          </div>
          <div className="scrim-side__rule" />
          <div className="scrim-side__head">
            <h2>The five we want</h2>
            {!example && !viewOnly ? (
              <Go className="link" href={linkTo({ view: "five", map })}>
                {main || sub ? "Change" : "Choose"}
              </Go>
            ) : null}
          </div>
          {main ? (
            <>
              {(main.status || main.players || sub) && <p className="quiet">
                {example && "Example · "}Main{main.status && " · " + LINEUP_STATUS[main.status]}
              </p>}
              <LineupFaces lineup={main} assets={assets} />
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
            <p className="quiet">{sub ? "No Main five chosen" : NO_WANTED_FIVE_LABEL}</p>
          )}
          {sub && <>
            <p className="quiet">{example && "Example · "}Sub{sub.status && " · " + LINEUP_STATUS[sub.status]}</p>
            <LineupFaces lineup={sub} assets={assets} />
          </>}
        </aside>

        <section className="scrim-card scrim-map-list" aria-label={`Scrims on ${title}`}>
          <h2 className="scrim-card__title">Scrims on {title}</h2>
          {rows.length > 0 ? (
            <ScrimListTable rows={rows} showMap={false} editable={!example && !viewOnly} showAll={showAll} onShowAll={onShowAll} linkTo={linkTo} assets={assets} />
          ) : (
            <p className="quiet">No scrims on {title} yet.</p>
          )}
        </section>
      </div>

      <Steps
        back={["All scrim maps", linkTo({ view: "maps" })]}
        next={viewOnly ? null : ["Add a scrim", linkTo({ view: "add", map })]}
      />
    </Frame>
  );
}
