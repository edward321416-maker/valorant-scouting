import { useEffect, useRef, useState } from "react";
import type { PrepAssets } from "../prep/assets";
import { SCRIM_AGENTS } from "./scrims/agents";
import { isScrimMap, type ScrimAgent } from "./scrims/model";
import { browserScrimStore, type LoadedScrims } from "./scrims/store";
import { blankNotes, emptyFive, noteKey, editNotes, type Notes, type Plan, type Slots, type Simulation } from "./coachPlan";
import { practiceOn } from "./coachPractice";
import { Go, Title } from "./parts";
import { agentName, mapName } from "./names";
import { hrefOf } from "./route";
import { Landscape, SetStrip, Turns } from "./CoachCards";
import type { ScreenRecord } from "./screenRecord";

function Portrait({ agent, assets }: { agent: ScrimAgent; assets: PrepAssets | null }) {
  const src = assets?.agentIcon[agent];
  const [broken, setBroken] = useState<string>();
  return src && src !== broken ? <img src={src} alt="" onError={() => setBroken(src)} />
    : <span aria-hidden="true">{agentName(agent).slice(0, 2)}</span>;
}

function SlotsRow({ team, slots, change, assets }: {
  team: string; slots: Slots; change: (slots: Slots) => void; assets: PrepAssets | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  return <>
    <div className="cc-agents">{slots.map((agent, i) =>
      <button key={i} aria-label={team + " slot " + (i + 1) + (agent ? " " + agentName(agent) : " empty")}
        onClick={() => { setIndex(i); dialog.current?.showModal(); }}>
        {agent ? <Portrait key={agent} agent={agent} assets={assets} /> : <span>+</span>}
        {agent ? agentName(agent) : "Add"}
      </button>)}</div>
    <dialog ref={dialog} className="cc-picker" aria-label={team + " agents"}>
      <div className="cc-row"><h2>{team} · Slot {index + 1}</h2><button onClick={() => dialog.current?.close()}>Cancel</button></div>
      <div>{SCRIM_AGENTS.map(({ name, key }) => <button key={key} disabled={slots.includes(key)} onClick={() => {
        change(slots.map((s, i) => i === index ? key : s));
        dialog.current?.close();
      }}>{name}</button>)}</div>
    </dialog>
  </>;
}

// Explicit opt-in to reading local saved practice for this prep view. Never loads the demo book.
function Practice({ map, slots, apply }: { map: string; slots: Slots; apply: (s: Slots) => void }) {
  const [snapshot, setSnapshot] = useState<LoadedScrims | null>();
  const read = () => {
    const result = browserScrimStore().load();
    setSnapshot(result.ok ? result.value : null);
  };
  const enabled = snapshot !== undefined;
  // A restored history entry must ask again. Never subscribe to or refresh practice records.
  useEffect(() => {
    const unload = () => setSnapshot(undefined);
    window.addEventListener("pagehide", unload);
    return () => window.removeEventListener("pagehide", unload);
  }, []);
  if (!snapshot || !isScrimMap(map)) return <div className="cc-row">
    <span>{enabled ? "Storage unavailable" : "Scrims not loaded"}</span>
    <button onClick={read}>Read local scrims</button>
  </div>;
  const book = snapshot;
  const wanted = book.wanted[map];
  const r = practiceOn(book, map, slots);
  const missing = book.unreadable.broken + book.unreadable.newer;
  return <div className="cc-row">
    <div>
      <strong>{!r ? "Choose five agents" : !r.games ? "No sample · 0 scrims" :
        r.winRate + "% · " + r.games + (r.games === 1 ? " scrim · " : " scrims · ") + r.won + "W " + r.lost + "L " + r.drawn + "D"}</strong>
      <p>{r ? `Excluded · ${r.otherMap} other map · ${r.otherFive} other five` : "Same map and five only"}
        {missing ? " · " + missing + " unreadable" : ""}</p>
    </div>
    {wanted ? <button onClick={() => apply(wanted)}>Use wanted five</button> : <Go className="link" href={hrefOf({ scrims: { view: "five", map } })}>Set wanted five</Go>}
  </div>;
}

interface Props {
  plan: Plan;
  view: Simulation;
  record: ScreenRecord | null;
  pending: boolean;
  assets: PrepAssets | null;
  opponent: string;
}
function lineup(record: ScreenRecord | null, map: string, note: Notes, pending: boolean) {
  const result = record?.opponentFive(map);
  const auto = typeof result === "string" ? null : result;
  const evidence = pending ? "Loading…" : result === "tie" ? "Tie · Manual" :
    result === "empty" ? "No history · Manual" : auto ? "Most used" : record ? "Unknown · Manual" : "Unavailable · Manual";
  const slots = note.opponent ?? auto ?? emptyFive();
  const label = note.opponent ? "Coach draft" : evidence;
  return { auto, slots, label };
}

export function CoachPrep({ plan, view, record, pending, assets, opponent, change, brief }: Props & {
  change: (p: Plan) => void; brief: string;
}) {
  const set = view.sets[plan.set];
  const map = set.map!;
  const notes = plan.notes[noteKey(plan.set, map)] ?? blankNotes();
  const patch = (value: Partial<Notes>) => change(editNotes(plan, view.pool, map, value));
  const { slots, label, auto } = lineup(record, map, notes, pending);
  const rate = record?.them.rate(map);
  const apply = (five: Slots) => patch({ [notes.tier]: five });
  return <>
    <SetStrip view={view} plan={plan} change={change} />
    <div className="cc-heading" tabIndex={-1} data-retry-target="line">
      <Title>{mapName(map)}</Title>
      <span>{!set.picker ? "Decider" : set.picker === "us" ? "Our pick" : "Their pick"} · {set.chooser === "us" ? "We" : "They"} chose {set.side}</span>
      <Go className="cc-action" href={brief}>Open brief →</Go>
    </div>
    <div className="cc-pair">
      <section>
        <div className="cc-row"><h2>{opponent} · Expected five</h2>
          <button disabled={!notes.opponent} onClick={() => patch({ opponent: undefined })}>{auto ? "Restore auto" : "Clear five"}</button></div>
        <p>Official map wins · {rate ? rate.pct + "% · " + rate.games + (rate.games === 1 ? " game" : " games") : record?.them.missing(map) ?? (pending ? "Loading…" : "Unavailable")}</p>
        <SlotsRow team="Opponent" slots={slots} assets={assets} change={(opponent) => patch({ opponent })} />
        <strong>{label}</strong>
        <p>{auto ? "Last confirmed roster · " + auto.map(agentName).join(" · ") : pending ? "Checking the official sample…" : "No verified leader available. Choose agents manually."}</p>
      </section>
      <section>
        <div className="cc-row"><h2>Our five</h2>
          {(["Main", "Sub"] as const).map((tier) => <button key={tier} aria-pressed={notes.tier === tier} onClick={() => patch({ tier })}>{tier}</button>)}
          <button disabled={!notes[notes.tier].some(Boolean)} onClick={() => apply(emptyFive())}>Clear five</button>
        </div>
        <p>Local scrims · Exact five only · All saved dates</p>
        <SlotsRow team="Our" slots={notes[notes.tier]} assets={assets} change={apply} />
        <Practice key={map} map={map} slots={notes[notes.tier]} apply={apply} />
      </section>
    </div>
    <div className="cc-calls">{(["attack", "defense"] as const).map((key) =>
      <label key={key}>{mapName(key)} call
        <input maxLength={42} value={notes[key]} placeholder="Add a key call (42 characters)" onChange={(e) => patch({ [key]: e.target.value })} />
      </label>)}</div>
  </>;
}

function names(f: Slots) {
  const filled = f.flatMap((a) => a ? [agentName(a)] : []);
  if (!filled.length) return "No agents selected";
  return filled.join(" · ") + (filled.length < 5 ? " (" + filled.length + "/5)" : "");
}
export function CoachBrief({ plan, view, record, pending, assets, opponent, label, back }: Props & { label: string; back: string }) {
  return <>
    <div className="cc-heading" tabIndex={-1} data-retry-target="line">
      <Title>{label} · vs {opponent}</Title><span>Our starting sides</span>
      <Go className="link" href={back}>Back to set prep</Go>
    </div>
    <Turns view={view} />
    <div className="cc-brief">
      {view.sets.map((s, i) => {
        const map = s.map!, n = plan.notes[noteKey(i, map)] ?? blankNotes();
        const rival = lineup(record, map, n, pending);
        return <article key={map}>
          <Landscape map={map} assets={assets} />
          <div>
            <span>Set {i + 1} · {!s.picker ? "Decider" : s.picker === "us" ? "Our pick" : "Their pick"}</span>
            <div className="cc-row"><h2>{mapName(map)}</h2><strong>{s.ours} first</strong></div>
            <p>Opponent · {rival.label}<b>{names(rival.slots)}</b></p>
            <p>Our five · {n.tier}<b>{names(n[n.tier])}</b></p>
            <p>Attack call<b>{n.attack.trim() || "No call yet"}</b></p>
            <p>Defense call<b>{n.defense.trim() || "No call yet"}</b></p>
          </div>
        </article>;
      })}
    </div>
  </>;
}
