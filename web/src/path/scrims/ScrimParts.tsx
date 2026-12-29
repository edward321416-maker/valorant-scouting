// Shared UI building blocks for the Our scrims screens.
import type { PrepAssets } from "../../prep/assets";
import { agentName } from "../names";
import { Go } from "../parts";
import { hrefOf } from "../route";
import type { ScrimAgent } from "./model";
import type { UndoScrim } from "./store";
import type { ScrimOutcome, ScrimRow } from "./view";
import { DIFFERENT_FIVE_LABEL } from "./words";

export interface ScrimBanner {
  readonly kind: "saved" | "gone" | "deleted" | "error";
  readonly text: string;
  readonly undo?: UndoScrim;
}

const OUTCOME_LETTER: Record<ScrimOutcome, string> = { win: "W", loss: "L", draw: "D" };
const OUTCOME_LABEL: Record<ScrimOutcome, string> = { win: "Won", loss: "Lost", draw: "Draw" };
const OUTCOME_CLS: Record<ScrimOutcome, string> = {
  win: "scrim-mark scrim-mark--win",
  loss: "scrim-mark scrim-mark--loss",
  draw: "scrim-mark scrim-mark--draw",
};

export function AgentFace({
  agent,
  assets,
  ringed = false,
  size = "list",
}: {
  agent: ScrimAgent;
  assets: PrepAssets | null;
  ringed?: boolean;
  size?: "list" | "map" | "side";
}) {
  const name = agentName(agent);
  const icon = assets?.agentIcon[agent];
  const cls = `scrim-face scrim-face--${size}${ringed ? " scrim-face--ring" : ""}`;
  return (
    <span className={cls} title={ringed ? `${name} (outside the five we want)` : name}>
      {icon ? <img src={icon} alt={name} /> : <span aria-label={name}>{name.slice(0, 2)}</span>}
    </span>
  );
}

export function ExampleNotice({
  unavailableReason,
  onStartOwn,
}: {
  unavailableReason: string | null;
  onStartOwn: () => void;
}) {
  return (
    <div className="scrim-notice" role="status">
      {unavailableReason ? (
        <span>{unavailableReason}</span>
      ) : (
        <>
          <span>Example scrims.</span>
          <button type="button" className="link" onClick={onStartOwn}>
            Start with your own.
          </button>
        </>
      )}
    </div>
  );
}

export function BannerBar({
  banner,
  unreadableNotice,
  onUndo,
}: {
  banner: ScrimBanner | null;
  unreadableNotice?: string | null;
  onUndo?: (undo: UndoScrim) => void;
}) {
  if (!banner && !unreadableNotice) return null;
  const isError = banner?.kind === "error";
  const cls = isError ? "scrim-banner scrim-banner--error" : "scrim-banner";
  return (
    <>
      {unreadableNotice ? (
        <div className="scrim-notice" role="status">
          <span>{unreadableNotice}</span>
        </div>
      ) : null}
      {banner ? (
        <div className={cls} role="status" aria-live="polite">
          <span>{banner.text}</span>
          {banner.undo && onUndo ? (
            <button type="button" className="link" onClick={() => onUndo(banner.undo!)}>
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function ScrimListTable({
  rows,
  showMap,
  editable,
  assets,
}: {
  rows: readonly ScrimRow[];
  showMap: boolean;
  editable: boolean;
  assets: PrepAssets | null;
}) {
  const listCls = showMap ? "scrim-list scrim-list--all" : "scrim-list";
  return (
    <div className="scrim-table-wrap">
      <table className={listCls}>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Opponent</th>
            {showMap ? <th scope="col">Map</th> : null}
            <th scope="col">Score</th>
            <th scope="col">Attack</th>
            <th scope="col">Defense</th>
            <th scope="col">Our five</th>
            {editable ? <th scope="col" className="scrim-list__act"><span className="sr">Edit</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.scrim.id}>
              <td className="scrim-list__date">{row.dateText}</td>
              <td className="scrim-list__opp">{row.scrim.opponent}</td>
              {showMap ? (
                <td className="scrim-list__map">
                  <Go className="link" href={hrefOf({ scrims: { view: "map", map: row.scrim.map } })}>
                    {row.mapName}
                  </Go>
                </td>
              ) : null}
              <td className="scrim-list__score">
                <span className={OUTCOME_CLS[row.outcome]} aria-label={OUTCOME_LABEL[row.outcome]}>
                  {OUTCOME_LETTER[row.outcome]}
                </span>
                <span className="scrim-score-num">{row.scoreText}</span>
              </td>
              <td className="scrim-list__side">{row.attackText}</td>
              <td className="scrim-list__side">{row.defenseText}</td>
              <td className="scrim-list__five">
                <span className="scrim-five-inline">
                  {row.agents.map((cell) => (
                    <AgentFace key={cell.agent} agent={cell.agent} assets={assets} ringed={cell.ringed} />
                  ))}
                  {row.differentFive ? <span className="scrim-diff">{DIFFERENT_FIVE_LABEL}</span> : null}
                </span>
              </td>
              {editable ? (
                <td className="scrim-list__act">
                  <Go className="link" href={hrefOf({ scrims: { view: "edit", id: row.scrim.id } })}>
                    Edit
                  </Go>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
