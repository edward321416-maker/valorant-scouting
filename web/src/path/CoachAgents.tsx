import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Players, ScrimAgent } from "./scrims/model";
import { SCRIM_AGENTS, countRoles } from "./scrims/agents";
import { agentName, mapName } from "./names";
import { Title } from "./parts";
import { pickAgent, roles } from "./coachPicker";
import type { Slots } from "./coachPlan";

interface Faces {
  slots: Slots;
  assets: PrepAssets | null;
}

export function Portrait({ agent, assets }: { agent: ScrimAgent; assets: PrepAssets | null }) {
  const src = assets?.agentIcon[agent];
  const [broken, setBroken] = useState<string>();
  return src && src !== broken ? <img src={src} alt="" onError={() => setBroken(src)} />
    : <span aria-hidden="true">{agentName(agent).slice(0, 2)}</span>;
}

function Counts({ slots }: Pick<Faces, "slots">) {
  const counts = countRoles(slots);
  return <div className="counts" aria-live="polite">
    {roles.map(role => <span key={role}><b>{counts[role]}</b> {role}{counts[role] === 1 ? "" : "s"}</span>)}
    {!!counts.unknown && <span>{counts.unknown} unknown</span>}
  </div>;
}

export function FacesRow({ team, slots, assets, players, open }: Faces & {
  team: string; players?: Players; open?: (index: number) => void;
}) {
  return <>
    <div className="cc-agents" data-long-names={players && Object.values(players).some(name => name.length > 12)}>{slots.map((agent, index) => {
      const body = <>{agent ? <Portrait agent={agent} assets={assets} /> : <span>+</span>}{agent ? agentName(agent) : "Add"}</>;
      return <div key={index}>
        {open ? <button data-slot={team + "-" + (index + 1)}
          aria-label={team + " slot " + (index + 1) + (agent ? " " + agentName(agent) : " empty")}
          onClick={() => open(index)}>{body}</button> : <div className="cc-static">{body}</div>}
        {agent && players?.[agent] && <strong>{players[agent]}</strong>}
      </div>;
    })}</div>
    <Counts slots={slots} />
  </>;
}

export function AgentPicker({ slots, assets, index, team, map, label, close }: Faces & {
  index: number; team: string; map: string; label: string; close: (result?: Slots) => void;
}) {
  const [preview, setPreview] = useState(slots);
  const original = slots[index];
  const current = preview[index];
  const changed = slots.some((a, i) => a !== preview[i]);
  const heading = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { heading.current?.querySelector("h1")?.focus(); }, []);
  useEffect(() => {
    function cancel(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("#about:popover-open")) close();
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [close]);
  return <>
    <div className="cc-heading picktitle" ref={heading}>
      <Title>{mapName(map)} · {team}</Title>
      <span>{label} · {original ? "Replace " + agentName(original) : "Fill empty slots"}</span>
      <button onClick={() => close()}>Cancel</button>
      <button className="cc-action" disabled={!changed} onClick={() => close(preview)}>
        {original ? changed && current ? "Use " + agentName(current) : "Choose a replacement" : "Use these agents"}
      </button>
    </div>
    <div className="selection">
      <div className="mini">{preview.map((agent, i) => <span key={i} data-new={slots[i] !== agent}>
        {agent ? <><Portrait agent={agent} assets={assets} />{agentName(agent)}</> : "Empty"}
      </span>)}</div>
      <Counts slots={preview} />
    </div>
    <div className="picker">{roles.map(role => <section key={role}>
      <h2>{role}s</h2>
      <div>{SCRIM_AGENTS.filter(a => a.role === role).map(({ key, name }) => {
        const added = preview.includes(key) && !slots.includes(key);
        return <button key={key} aria-label={name} disabled={slots.includes(key) || (!original && !added && !preview.includes(null))}
          aria-pressed={added} onClick={() => setPreview(p => pickAgent(slots, p, index, key))}>
          <Portrait agent={key} assets={assets} />{name}{preview.includes(key) && " ✓"}
        </button>;
      })}</div>
    </section>)}</div>
  </>;
}
