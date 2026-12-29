// All scrims by date (?scrims=all): newest-first table across all maps.
import type { PrepAssets } from "../../prep/assets";
import { Frame } from "../Frame";
import { Crumb, Go, Steps, Title } from "../parts";
import { hrefOf } from "../route";
import type { ScrimBook } from "./model";
import type { UndoScrim } from "./store";
import { scrimListRows } from "./view";
import { exampleCountLine, recordedLine } from "./words";
import { BannerBar, ExampleNotice, ScrimListTable, type ScrimBanner } from "./ScrimParts";

export function ScrimAllPage({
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
  const rows = scrimListRows(book);

  return (
    <Frame title="All scrims by date · Our scrims · Opponent Scout" kind="scrims" entry={entryId}>
      <Crumb items={[["Our scrims", hrefOf({ scrims: { view: "maps" } })], ["All scrims by date", null]]} />
      <div className="scrim-head">
        <div className="scrim-head__main">
          <Title>All scrims by date</Title>
          <p className="lead">{example ? exampleCountLine(rows.length) : recordedLine(rows.length)}</p>
        </div>
        <div className="scrim-head__actions">
          <Go className="btn" href={hrefOf({ scrims: { view: "add", map: null } })}>
            Add a scrim
          </Go>
        </div>
      </div>

      {example ? <ExampleNotice unavailableReason={unavailableReason} onStartOwn={onStartOwn} /> : null}
      <BannerBar banner={banner} unreadableNotice={unreadableNotice} onUndo={onUndo} />

      <section className="scrim-card" aria-label="All scrims by date">
        {rows.length > 0 ? (
          <ScrimListTable rows={rows} showMap={true} editable={!example} showAll={showAll} onShowAll={onShowAll} assets={assets} />
        ) : (
          <p className="quiet">No scrims recorded yet.</p>
        )}
      </section>

      <Steps
        back={["All scrim maps", hrefOf({ scrims: { view: "maps" } })]}
        next={["Add a scrim", hrefOf({ scrims: { view: "add", map: null } })]}
      />
    </Frame>
  );
}
