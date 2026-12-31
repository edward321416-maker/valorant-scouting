// All scrims by date (?scrims=all): newest-first table across all maps.
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { Crumb, Go, Steps, Title } from "../parts";
import { hrefOf } from "../route";
import type { ScrimBook } from "./model";
import type { ScrimPlace } from "./route";
import type { UndoScrim } from "./store";
import { scrimListRows } from "./view";
import { exampleCountLine, recordedLine, sentLine } from "./words";
import { BannerBar, ExampleNotice, ScrimListTable, type ScrimBanner } from "./ScrimParts";

export function ScrimAllPage({
  book,
  example,
  viewOnly = false,
  sentAt = null,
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
  book: ScrimBook;
  example: boolean;
  viewOnly?: boolean;
  sentAt?: string | null;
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
  const rows = scrimListRows(book);

  return (
    <Frame title="All scrims by date · Our scrims · Opponent Scout" kind="scrims" entry={entryId} viewOnly={viewOnly}>
      <Crumb items={[["Our scrims", linkTo({ view: "maps" })], ["All scrims by date", null]]} />
      <div className="scrim-head">
        <div className="scrim-head__main">
          <Title>All scrims by date</Title>
          <p className="lead">
            {viewOnly && sentAt ? sentLine(sentAt, rows.length) : example ? exampleCountLine(rows.length) : recordedLine(rows.length)}
          </p>
        </div>
        {!viewOnly ? (
          <div className="scrim-head__actions">
            <Go className="btn" href={linkTo({ view: "add", map: null })}>
              Add a scrim
            </Go>
          </div>
        ) : null}
      </div>

      {!viewOnly && example && onStartOwn ? <ExampleNotice returning={returning} unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      {viewOnly && banner && <p className="scrim-notice">{banner.text}</p>}
      {!viewOnly ? <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} /> : null}

      <section className="scrim-card" aria-label="All scrims by date">
        {rows.length > 0 ? (
          <ScrimListTable rows={rows} showMap={true} editable={!example && !viewOnly} showAll={showAll} onShowAll={onShowAll} linkTo={linkTo} assets={assets} />
        ) : (
          <p className="quiet">No scrims recorded yet.</p>
        )}
      </section>

      <Steps
        back={["All scrim maps", linkTo({ view: "maps" })]}
        next={viewOnly ? null : ["Add a scrim", linkTo({ view: "add", map: null })]}
      />
    </Frame>
  );
}
