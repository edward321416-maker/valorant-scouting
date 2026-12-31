// Shared UI building blocks for the Our scrims screens.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { agentName } from "../names";
import { Go } from "../parts";
import { hrefOf } from "../route";
import type { ScrimAgent } from "./model";
import type { ScrimPlace } from "./route";
import type { UndoScrim } from "./store";
import type { ScrimOutcome, ScrimRow } from "./view";
import { DIFFERENT_FIVE_LABEL } from "./words";

interface BannerText {
  readonly text: string;
  readonly extra?: string | null;
}

export type ScrimBanner = BannerText & (
  | { readonly kind: "saved" | "copied" | "gone" | "error" }
  | { readonly kind: "deleted"; readonly undo: UndoScrim }
  | { readonly kind: "copy-blocked"; readonly url: string }
);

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
      {icon ? <img src={icon} alt={name} loading="lazy" /> : <span aria-label={name}>{name.slice(0, 2)}</span>}
    </span>
  );
}

export function ExampleNotice({
  returning,
  unavailableReason,
  onStartOwn,
}: {
  unavailableReason: string | null;
  returning?: boolean;
  onStartOwn: () => void;
}) {
  return (
    <div className="scrim-notice">
      <span>Example scrims.</span>
      {unavailableReason ? (
        <span>{unavailableReason}</span>
      ) : (
        <button type="button" className="link" onClick={onStartOwn}>
          {returning ? "Back to your own." : "Start with your own."}
        </button>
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
        <div className="scrim-notice">
          <span>{unreadableNotice}</span>
        </div>
      ) : null}
      {banner?.kind === "copy-blocked" ? <CopyFallbackBar banner={banner} /> : banner ? (
        <div className={cls}>
          <span>{banner.text}</span>
          {banner.kind === "deleted" && onUndo ? (
            <button type="button" className="link" onClick={() => onUndo(banner.undo)}>
              Undo
            </button>
          ) : null}
          {banner.extra ? <p className="scrim-banner__extra">{banner.extra}</p> : null}
        </div>
      ) : null}
    </>
  );
}

function CopyFallbackBar({ banner }: { banner: Extract<ScrimBanner, { kind: "copy-blocked" }> }) {
  const fieldRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, [banner]);
  return (
    <div className="scrim-banner scrim-copy-box">
      <label>
        <span>{banner.text}</span>
        <input ref={fieldRef} readOnly value={banner.url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      {banner.extra ? <p className="scrim-banner__extra">{banner.extra}</p> : null}
    </div>
  );
}

function ScrimMemo({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setLong(el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 2 + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return <>
    <span ref={ref} className="scrim-memo" data-expanded={expanded}>{text}</span>
    {long && <button className="link" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Show less" : "Show all"}
    </button>}
  </>;
}

const PAGE_LIMIT = 200;

export function ScrimListTable({
  rows,
  showMap,
  editable,
  showAll,
  onShowAll,
  linkTo = (place) => hrefOf({ scrims: place }),
  assets,
}: {
  rows: readonly ScrimRow[];
  showMap: boolean;
  editable: boolean;
  showAll: boolean;
  onShowAll: () => void;
  linkTo?: (place: ScrimPlace) => string;
  assets: PrepAssets | null;
}) {
  const visible = showAll || rows.length <= PAGE_LIMIT ? rows : rows.slice(0, PAGE_LIMIT);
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
          {visible.map((row) => {
            const sideParts = [
              row.scrim.attack ? `Attack ${row.attackText}` : null,
              row.scrim.defense ? `Defense ${row.defenseText}` : null,
            ].filter(Boolean);
            const hasMeta = sideParts.length > 0 || row.differentFive;
            const { memo, video } = row.scrim;
            return <Fragment key={row.scrim.id}>
              <tr>
                <td className="scrim-list__date">{row.dateText}</td>
                <td className="scrim-list__opp">{row.scrim.opponent}</td>
                {showMap ? (
                  <td className="scrim-list__map">
                    <Go className="link" href={linkTo({ view: "map", map: row.scrim.map })}>
                      {row.mapName}
                    </Go>
                  </td>
                ) : null}
                <td className="scrim-list__score">
                  <span className={OUTCOME_CLS[row.outcome]}>
                    <span aria-hidden="true">{OUTCOME_LETTER[row.outcome]}</span>
                    <span className="sr">{OUTCOME_LABEL[row.outcome]}</span>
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
                      Edit <span className="sr">{row.dateText} vs {row.scrim.opponent}</span>
                    </Go>
                  </td>
                ) : null}
                {hasMeta ? (
                  <td className="scrim-list__meta">
                    <span className="quiet">{sideParts.join(" · ")}</span>
                    {row.differentFive ? <span className="scrim-diff">{DIFFERENT_FIVE_LABEL}</span> : null}
                  </td>
                ) : null}
              </tr>
              {(memo || video) && <tr className="scrim-list__extra">
                <td colSpan={6 + Number(showMap) + Number(editable)}>
                  <div className="scrim-details">
                    {memo && <ScrimMemo text={memo} />}
                    {video && <a className="link scrim-video" href={video} target="_blank" rel="noopener noreferrer">
                      Watch video · <bdi>{new URL(video).host}</bdi><span aria-hidden="true"> ↗</span><span className="sr"> (opens a new tab)</span>
                    </a>}
                  </div>
                </td>
              </tr>}
            </Fragment>;
          })}
        </tbody>
      </table>
      {!showAll && rows.length > PAGE_LIMIT ? (
        <div className="scrim-more">
          <button type="button" className="btn btn--light" onClick={onShowAll}>
            Show all {rows.length.toLocaleString("en-US")} scrims
          </button>
        </div>
      ) : null}
    </div>
  );
}
