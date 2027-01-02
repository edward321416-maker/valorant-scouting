import { useId, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import type { PrepAssets } from "../prep/assets";
import { Portrait } from "./CoachAgents";
import type { ScrimAgent } from "./scrims/model";
import { agentsRow, type AgentsRow, type AgentLine } from "./agentsRow";
import type { ScreenRecord } from "./screenRecord";
import { mapName } from "./names";

// Sizes in px at the 15 px text of a 1366 px screen; the box is in em, so they scale with the text around it.
const EM = 15;
const GAP_FROM = (n: number) => (n <= 6 ? 40 : 18);
const GAP_MIN = 8;
const PIC = 34;
const PIC_MIN = 28;

/** The approved sizes whenever the agents fit; otherwise the space between agents shrinks first (to 8 px), then the portraits (to 28 px).
 *  If even that does not fit on one line, no agent is hidden: the list wraps and the box grows, at 8 px and 34 px. */
function fit(section: HTMLElement, list: HTMLElement) {
  section.removeAttribute("data-wrap"); // measure on one line (a window up to 1000 px wraps by itself and always fits)
  const n = list.children.length;
  const set = (gap: number, pic: number) => {
    list.style.setProperty("--gap", gap / EM + "em");
    list.style.setProperty("--pic", pic / EM + "em");
    return list.scrollWidth <= list.clientWidth + 0.5;
  };
  for (let gap = GAP_FROM(n); gap >= GAP_MIN; gap -= 2) if (set(gap, PIC)) return;
  for (let pic = PIC - 1; pic >= PIC_MIN; pic -= 1) if (set(GAP_MIN, pic)) return;
  set(GAP_MIN, PIC);
  section.setAttribute("data-wrap", "true");
}

function AgentItems({ items, assets }: { items: AgentLine[]; assets: PrepAssets | null }) {
  return items.map(item => <li key={item.agent}>
    <Portrait agent={item.agent as ScrimAgent} assets={assets} />
    <span>
      <b><span aria-hidden="true">{item.name}</span><span className="sr">{item.name}, {item.spoken}</span></b>
      <span aria-hidden="true"><b>{item.rate}</b>{item.games}</span>
    </span>
  </li>);
}

/** Measure all possible previews in one grid cell before the pointer arrives. The grid is detached
 * except during synchronous layout and uses the portrait placeholders, so it loads no extra art. */
export function useAgentPreviews(record: ScreenRecord | null, opponent: string, maps: readonly { map: string }[]) {
  return useMemo(() => {
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr);align-items:start;flex:none;visibility:hidden";
    const titles = maps.map(({ map }) => opponent + " on " + mapName(map));
    const previews = maps.map(({ map }) => agentsRow(opponent, map, record?.opponentAgents(map) ?? null));
    const content = createPortal(previews.map((row, i) => row.kind === "list" &&
      <div key={i} className="cc-vagents" style={{ gridArea: "1 / 1" }}>
        <div className="cc-vagents__who">
          {titles.map(t => <b key={t} className="cc-vagents__ghost">{t}</b>)}
          <div><span>{row.sub}</span></div>
        </div>
        <ul className="cc-vagents__list"><AgentItems items={row.items} assets={null} /></ul>
      </div>), grid);
    const measure = (live: HTMLElement | null, run: () => void) => {
      if (!live || !grid.childElementCount) return run();
      live.before(grid);
      live.style.display = "none";
      try {
        // Only the smallest one-line size matters here. Wrap at full portrait size, just as fit() does.
        const lists = grid.querySelectorAll<HTMLElement>("ul");
        for (const list of lists) {
          list.parentElement!.removeAttribute("data-wrap");
          list.style.setProperty("--gap", GAP_MIN / EM + "em");
          list.style.setProperty("--pic", PIC_MIN / EM + "em");
        }
        const wrapped = [...lists].filter(list => list.scrollWidth > list.clientWidth + .5);
        for (const list of wrapped) {
          list.style.setProperty("--pic", PIC / EM + "em");
          list.parentElement!.setAttribute("data-wrap", "true");
        }
        run();
      } finally {
        live.style.removeProperty("display");
        grid.remove();
      }
    };
    return { content, measure };
  }, [record, opponent, maps]);
}

/** One line under the veto cards: the opponent's agents on the selected map. Always the same box, so nothing moves.
 *  `titles` are the labels of every map of the match: the label column is as wide as the longest, so the list never shifts. */
export function VetoAgents({ row, opponent, assets, titles }: { row: AgentsRow; opponent: string; assets: PrepAssets | null; titles: readonly string[] }) {
  const section = useRef<HTMLElement>(null);
  // What is measured: the agents and their counts. A new row object with the same agents does not restart the effect.
  const measured = row.kind === "list" ? row.items.map((i) => i.agent + " " + i.name + " " + i.rate + i.games).join("|") : "";
  useLayoutEffect(() => {
    const box = section.current;
    const list = box?.querySelector<HTMLElement>(".cc-vagents__list");
    if (!box || !list) { box?.removeAttribute("data-wrap"); return; }
    let gone = false;
    const run = () => { if (!gone) fit(box, list); };
    run();
    const observer = new ResizeObserver(run);
    observer.observe(list);
    void document.fonts?.ready.then(run);
    return () => { gone = true; observer.disconnect(); };
  }, [measured]);
  const titleId = useId();
  // The live region is one element that stays mounted; only its content changes, so each choice is announced once.
  // The label copies and the list are outside it.
  return <section ref={section} className="cc-vagents" aria-label={opponent + " agents on the selected map"} data-kind={row.kind}>
    <div className="cc-vagents__who">
      <div role="status" aria-atomic="true">
        {row.kind === "list" ? <><b id={titleId}>{row.title}</b><span>{row.sub}</span></>
          : <p>{row.hidden && <span className="sr">{row.hidden}</span>}{row.text}</p>}
      </div>
      {titles.map((t) => <b key={t} className="cc-vagents__ghost" aria-hidden="true">{t}</b>)}
    </div>
    {row.kind === "list" && <ul className="cc-vagents__list" aria-labelledby={titleId} data-count={row.items.length}>
      <AgentItems items={row.items} assets={assets} />
    </ul>}
  </section>;
}
