import type { PrepAssets } from "../prep/assets";
import { Portrait } from "./CoachAgents";
import type { ScrimAgent } from "./scrims/model";
import type { AgentsRow } from "./agentsRow";

/** One line under the veto cards: the opponent's agents on the selected map. Always the same box, so nothing moves. */
export function VetoAgents({ row, opponent, assets }: { row: AgentsRow; opponent: string; assets: PrepAssets | null }) {
  return <section className="cc-vagents" aria-label={opponent + " agents on the selected map"} data-kind={row.kind}>
    {row.kind === "list" ? <>
      <div className="cc-vagents__who"><b>{row.title}</b><span>{row.sub}</span></div>
      <ul className="cc-vagents__list" data-count={row.items.length}>{row.items.map((item) => <li key={item.agent}>
        <Portrait agent={item.agent as ScrimAgent} assets={assets} />
        <span><b>{item.name}</b><span>{item.count}</span></span>
      </li>)}</ul>
    </> : <p>{row.text}</p>}
    <p className="sr" role="status" aria-atomic="true">{row.say}</p>
  </section>;
}
