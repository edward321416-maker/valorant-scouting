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
import { canCopyScrimLink, type ScrimPlace } from "./route";
import type { UndoScrim } from "./store";
import { partitionMaps } from "./view";
import {
  allMapsHeadline, exampleCountLine, NO_WANTED_FIVE_LABEL, recordedLine, recordLabel, recordText, sentLine,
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
  viewOnly = false,
  sentAt = null,
  linkTo = (place) => hrefOf({ scrims: place }),
  linkCopied = false,
  unavailableReason,
  unreadableNotice,
  banner,
  onExample,
  returning,
  onStartOwn,
  onUndo,
  onExport,
  onImportText,
  onCopyLink,
  assets,
  entryId,
}: {
  book: ScrimBook;
  example: boolean;
  viewOnly?: boolean;
  sentAt?: string | null;
  linkTo?: (place: ScrimPlace) => string;
  linkCopied?: boolean;
  unavailableReason: string | null;
  unreadableNotice: string | null;
  banner: ScrimBanner | null;
  onExample?: () => void;
  returning?: boolean;
  onStartOwn?: () => void;
  onUndo?: (undo: UndoScrim) => void;
  onExport?: () => void;
  onImportText?: (text: string) => void;
  onCopyLink?: () => void;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const rows = countMaps(book);
  const { lines, empty } = partitionMaps(rows);
  const headline = allMapsHeadline(rows, viewOnly);
  const subOnly = lines.length === 0 && Object.values(book.choices ?? {}).some(choice => choice?.sub);
  const nothingWritten = !example && !subOnly && lines.length === 0;
  const hasWinRate = lines.some((row) => row.winRate !== null);
  const showCopyButton = canCopyScrimLink({ example, viewOnly, hasContent: !nothingWritten }) && Boolean(onCopyLink);

  const onFileChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onImportText) return;
    try {
      const text = await file.text();
      onImportText(text);
    } catch {
      onImportText("{");
    }
  };

  return (
    <Frame title="Our scrims · Opponent Scout" kind="scrims" entry={entryId} viewOnly={viewOnly}>
      <Crumb items={[["Our scrims", null]]} />
      <div className="scrim-head">
        <div className="scrim-head__main">
          <Title>{headline}</Title>
          {viewOnly && sentAt ? (
            <p className="lead">{sentLine(sentAt, book.scrims.length)}</p>
          ) : !nothingWritten ? (
            <p className="lead">{example ? exampleCountLine(book.scrims.length) : recordedLine(book.scrims.length)}</p>
          ) : null}
        </div>
        {!viewOnly ? (
          <div className="scrim-head__actions">
            {showCopyButton ? (
              <>
                <span className="scrim-share-note" id="scrim-share-note">Anyone with this link can see results, memos, videos and player names.</span>
                <button type="button" className="btn btn--light" aria-describedby="scrim-share-note" onClick={onCopyLink}>
                  {linkCopied ? "Link copied" : "Copy view-only link"}
                </button>
              </>
            ) : null}
            <Go className="btn" href={linkTo({ view: "add", map: null })}>
              Add a scrim
            </Go>
          </div>
        ) : null}
      </div>

      {!viewOnly && example && onStartOwn ? <ExampleNotice returning={returning} unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      {!viewOnly && nothingWritten && onExample && <div className="scrim-notice">
        <span>Nothing written yet.</span>
        <button type="button" className="link" onClick={onExample}>See the example again</button>
        <span className="quiet">Only a view. Your own scrims stay unchanged.</span>
      </div>}
      {viewOnly && banner && <p className="scrim-notice">{banner.text}</p>}
      {!viewOnly ? <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} /> : null}
      {!viewOnly ? (
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr" tabIndex={-1} onChange={onFileChosen} aria-label="Choose a scrim backup file" />
      ) : null}

      {nothingWritten ? (
        viewOnly ? null : (
        <section className="scrim-empty-start" aria-label="Choose the five we want on a map first">
          <p className="quiet">Or choose the five we want on a map first:</p>
          <div className="scrim-empty-grid">
            {SCRIM_MAPS.map((map) => (
              <Go key={map} className="scrim-map-btn" href={linkTo({ view: "five", map })}>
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
          </div>
        </section>
        )
      ) : (
        <>
          {!subOnly && <section className="scrim-card" aria-label="Scrims by map">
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
                      <Go className="scrim-map-link" href={linkTo({ view: "map", map: row.map })}>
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
          </section>}

          {empty.length > 0 ? (
            <p className="scrim-empty-maps">
              <span>No scrims yet: </span>
              {empty.map((map, idx) => (
                <Fragment key={map}>
                  {idx > 0 ? ", " : null}
                  <Go className="link" href={linkTo({ view: "map", map })}>
                    {mapName(map)}{book.choices?.[map]?.sub && " (Sub)"}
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
                <Go className="link" href={linkTo({ view: "all" })}>
                  All scrims by date
                </Go>
              ) : null}
              {!viewOnly && !example && onExport ? (
                <button type="button" className="link" onClick={onExport}>
                  Save a copy to a file
                </button>
              ) : null}
              {!viewOnly ? (
                <button type="button" className="link" onClick={() => fileRef.current?.click()}>
                  Load a file
                </button>
              ) : null}
              {!viewOnly && !example && onExample &&
                <button type="button" className="why" onClick={onExample}>See the example</button>}
            </div>
          </div>
        </>
      )}
    </Frame>
  );
}
