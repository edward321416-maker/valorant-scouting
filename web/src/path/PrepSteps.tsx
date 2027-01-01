import type { ReactNode } from "react";
import type { MatchEntry } from "../matchLink";
import type { MatchPrep } from "../prep/model";
import { playable, simulate } from "./coachPlan";
import { momentOf } from "./eligible";
import { shortTeam } from "./names";
import { Go } from "./parts";
import { hrefOf } from "./route";
import { useCoachSheets } from "./useCoachDraft";
import { planOf } from "./coachSheet";

type Step = "opponent" | "scout" | "veto" | "prep" | "brief";
type Back = [label: string, href: string];
type Props = { step: Step; series?: string; them?: string; ready?: boolean; known?: boolean; done?: boolean; back?: Back; reason?: ReactNode };

export function PrepSteps({ step, series, them, ready, known, done, back, reason }: Props) {
  const labels = ["Opponent", "Scout", "Map veto", "Set prep", "Brief"];
  const current = ["opponent", "scout", "veto", "prep", "brief"].indexOf(step);
  const links = [
    hrefOf({}), series && hrefOf({ match: series }),
    ready && hrefOf({ match: series, coach: "veto" }),
    ready && done && hrefOf({ match: series, coach: "prep" }),
    ready && done && hrefOf({ match: series, coach: "brief" }),
  ];
  const previous = back ?? [current === 1 ? "Opponents" : labels[current - 1], links[current - 1]];
  const next = links[current + 1];
  return <nav className="prep-steps" aria-label="Match prep">
    <div>{previous[1] && <Go className="prep-button" href={previous[1]} restore>← {previous[0]}</Go>}</div>
    <ol>{labels.map((label, index) => {
      const href = links[index];
      const state = index === current ? "now" : index < current ? "done" : href ? "can" : "later";
      const content = <>
        <i aria-hidden="true">{index < current ? "✓" : index + 1}</i>
        {index === 0 && them ? <span>Opponent: <span title={them}>{them.length > 13 ? them.slice(0, 13) + "…" : them}</span></span> : label}
      </>;
      return <li key={label} data-state={state} aria-current={index === current ? "step" : undefined}>
        {href && (index !== current || back) ? <Go href={href}>{content}</Go> : <span>{content}</span>}
      </li>;
    })}</ol>
    <div>{current > 0 && current < labels.length - 1 && (next
      ? <Go className="prep-button prep-next" href={next}>{labels[current + 1]} →</Go>
      : <><small>{ready ? reason : known ? "Needs a seven-map pool" : "Map pool unknown"}</small>
        <span className="prep-button" aria-disabled="true">{labels[current + 1]} →</span></>)}</div>
  </nav>;
}

/** Scout detail screens use the same live draft as Scout, including changes from another tab. */
export function ScoutSteps({ entry, prep, back }: { entry: MatchEntry; prep: MatchPrep; back: Back }) {
  const pool = prep.maps.map(m => m.map);
  const ready = playable(prep.pool, pool);
  const { book } = useCoachSheets({
    series: entry.series, us: entry.us.id, them: entry.them.id, cutoff: momentOf(entry.cutoff_utc), pool: ready ? pool : [],
  });
  return <PrepSteps step="scout" series={entry.series} them={shortTeam(entry.them.name)} ready={ready}
    known={prep.pool.status === "known"} done={simulate(planOf(book[book.active], pool), pool).done} back={back} />;
}
