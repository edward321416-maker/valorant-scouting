// All maps screen (?scrims=): headline, map summary table (or empty first-visit view), empty maps sentence, key and links.
import { Fragment, useRef, type ChangeEvent } from "react";
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { MapThumb } from "../MapPicture";
import { mapName } from "../names";
import { Crumb, Go, Title } from "../parts";
import { hrefOf } from "../route";
import { countMaps, type MapLevel } from "./counts";
import { SCRIM_MAPS, type ScrimBook } from "./model";
import type { UndoScrim } from "./store";
import { partitionMaps } from "./view";
import {
  allMapsHeadline, exampleCountLine, LOAD_RETRY_HINT, NO_WANTED_FIVE_LABEL, recordedLine, recordLabel, recordText,
} from "./words";
import { AgentFace, BannerBar, ExampleNotice, type ScrimBanner } from "./ScrimParts";

const RATE_CLS: Record<MapLevel, string> = {
  strong: "scrim-rate scrim-rate--strong",
  even: "scrim-rate scrim-rate--even",
  weak: "scrim-rate scrim-rate--weak",
  few: "scrim-rate scrim-rate--few",
};

export function ScrimMaps({
  book,
  example,
  unavailableReason,
  unreadableNotice,
  banner,
  onStartOwn,
  onUndo,
  onExport,
  onImportText,
  assets,
  entryId,
}: {
  book: ScrimBook;
  example: boolean;
  unavailableReason: string | null;
  unreadableNotice: string | null;
  banner: ScrimBanner | null;
  onStartOwn: () => void;
  onUndo: (undo: UndoScrim) => void;
  onExport: () => void;
  onImportText: (text: string) => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const rows = countMaps(book);
  const { lines, empty } = partitionMaps(rows);
  const headline = allMapsHeadline(rows);
  const nothingWritten = !example && lines.length === 0;
  const hasWinRate = lines.some((row) => row.winRate !== null);

  const onFileChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      onImportText(text);
    } catch {
      onImportText("{");
    }
  };

  return (
    <Frame title="Our scrims · Opponent Scout" kind="scrims" entry={entryId}>
      <Crumb items={[["Our scrims", null]]} />
      <div className="scrim-head">
        <div className="scrim-head__main">
          <Title>{headline}</Title>
          {!nothingWritten ? (
            <p className="lead">{example ? exampleCountLine(book.scrims.length) : recordedLine(book.scrims.length)}</p>
          ) : null}
        </div>
        <div className="scrim-head__actions">
          <Go className="btn" href={hrefOf({ scrims: { view: "add", map: null } })}>
            Add a scrim
          </Go>
        </div>
      </div>

      {example ? <ExampleNotice unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} />
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr" tabIndex={-1} onChange={onFileChosen} aria-label="Choose a scrim backup file" />

      {nothingWritten ? (
        <section className="scrim-empty-start" aria-label="Choose the five we want on a map first">
          <p className="quiet">Or choose the five we want on a map first:</p>
          <div className="scrim-empty-grid">
            {SCRIM_MAPS.map((map) => (
              <Go key={map} className="scrim-map-btn" href={hrefOf({ scrims: { view: "five", map } })}>
                <span className="scrim-map-btn__pic">
                  <MapThumb map={map} kind="board" assets={assets} local={false} />
                </span>
                <span className="scrim-map-btn__name">{mapName(map)}</span>
              </Go>
            ))}
          </div>
          <div className="scrim-empty-load">
            <button type="button" className="link" onClick={() => fileRef.current?.click()}>
              Load a file
            </button>
            <span className="quiet scrim-load-hint">{LOAD_RETRY_HINT}</span>
          </div>
        </section>
      ) : (
        <>
          <section className="scrim-card" aria-label="Scrims by map">
            <table className="scrim-maps">
              <thead>
                <tr>
                  <th scope="col">Map</th>
                  <th scope="col">Win rate</th>
                  <th scope="col">Record</th>
                  <th scope="col">The five we want</th>
                  <th scope="col">With this five</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((row) => (
                  <tr key={row.map}>
                    <th scope="row" className="scrim-maps__map">
                      <Go className="scrim-map-link" href={hrefOf({ scrims: { view: "map", map: row.map } })}>
                        <span className="scrim-map-thumb">
                          <MapThumb map={row.map} kind="board" assets={assets} local={false} />
                        </span>
                        <span className="scrim-map-body">
                          <span className="scrim-map-title">
                            <span className="scrim-map-name">{mapName(row.map)}</span>
                            <span className="scrim-map-arrow" aria-hidden="true">›</span>
                          </span>
                          <span className="scrim-maps__phone-five">
                            {row.wanted ? (
                              <span className="scrim-five-inline">
                                {row.wanted.map((agent) => (
                                  <AgentFace key={agent} agent={agent} assets={assets} size="list" />
                                ))}
                              </span>
                            ) : (
                              <span className="quiet">{NO_WANTED_FIVE_LABEL}</span>
                            )}
                          </span>
                        </span>
                      </Go>
                    </th>
                    <td className="scrim-maps__rate">
                      {row.winRate === null ? (
                        <span className="quiet">—</span>
                      ) : (
                        <span className="scrim-rate-cell">
                          <span className={RATE_CLS[row.level]}>{row.winRate}%</span>
                          {row.level === "few" ? <span className="scrim-few-note">Few games</span> : null}
                        </span>
                      )}
                    </td>
                    <td className="scrim-maps__rec">
                      {row.games > 0 ? (
                        <span aria-label={recordLabel(row)}>{recordText(row)}</span>
                      ) : (
                        <span className="quiet">—</span>
                      )}
                      <span className="scrim-maps__phone-sub">
                        {row.level === "few" && row.games > 0 ? (
                          <span className="quiet">Few games</span>
                        ) : row.withWantedFive && row.withWantedFive.games > 0 ? (
                          <span className="quiet">{recordText(row.withWantedFive)} with this five</span>
                        ) : row.games === 0 ? (
                          <span className="quiet">No scrims</span>
                        ) : null}
                      </span>
                    </td>
                    <td className="scrim-maps__five">
                      {row.wanted ? (
                        <span className="scrim-five-inline">
                          {row.wanted.map((agent) => (
                            <AgentFace key={agent} agent={agent} assets={assets} size="map" />
                          ))}
                        </span>
                      ) : (
                        <span className="quiet">{NO_WANTED_FIVE_LABEL}</span>
                      )}
                    </td>
                    <td className="scrim-maps__with">
                      {row.withWantedFive && row.withWantedFive.games > 0 ? (
                        <span aria-label={recordLabel(row.withWantedFive)}>{recordText(row.withWantedFive)}</span>
                      ) : (
                        <span className="quiet">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {empty.length > 0 ? (
            <p className="scrim-empty-maps">
              <span>No scrims yet: </span>
              {empty.map((map, idx) => (
                <Fragment key={map}>
                  {idx > 0 ? ", " : null}
                  <Go className="link" href={hrefOf({ scrims: { view: "map", map } })}>
                    {mapName(map)}
                  </Go>
                </Fragment>
              ))}
            </p>
          ) : null}

          <div className="scrim-foot">
            {hasWinRate ? (
              <ul className="scrim-key" aria-label="Win rate colours">
                <li><span className="scrim-key__swatch scrim-key__swatch--strong" aria-hidden="true" /> Strong ≥60%</li>
                <li><span className="scrim-key__swatch scrim-key__swatch--even" aria-hidden="true" /> Even</li>
                <li><span className="scrim-key__swatch scrim-key__swatch--weak" aria-hidden="true" /> Weak ≤40%</li>
                <li><span className="scrim-key__swatch scrim-key__swatch--few" aria-hidden="true" /> Fewer than 3 scrims</li>
              </ul>
            ) : <span />}
            <div className="scrim-foot__links">
              {book.scrims.length > 0 ? (
                <Go className="link" href={hrefOf({ scrims: { view: "all" } })}>
                  All scrims by date
                </Go>
              ) : null}
              <button type="button" className="link" onClick={onExport}>
                Save a copy to a file
              </button>
              <button type="button" className="link" onClick={() => fileRef.current?.click()}>
                Load a file
              </button>
              <span className="quiet scrim-load-hint">{LOAD_RETRY_HINT}</span>
            </div>
          </div>
        </>
      )}
    </Frame>
  );
}
