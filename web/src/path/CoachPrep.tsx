import { useLayoutEffect, useRef } from "react";
import type { PrepAssets } from "../prep/assets";
import { leaveFor, navigate } from "../prep/nav";
import { blankNotes, emptyFive, noteKey, editNotes, type Notes, type Plan, type Book, type Slots, type Simulation } from "./coachPlan";
import { removeExamples } from "./coachPractice";
import { AgentCounts, AgentPicker, FacesRow, Portrait } from "./CoachAgents";
import { roleOrder } from "./coachPicker";
import { PracticeCard } from "./PracticeCard";
import { Go, Title } from "./parts";
import { agentName, mapName } from "./names";
import { hrefOf } from "./route";
import { Landscape, SetStrip } from "./CoachCards";
import type { ScreenRecord } from "./screenRecord";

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
  const auto = Array.isArray(result) ? result : null;
  const slots = roleOrder(note.opponent ?? auto ?? emptyFive());
  const label = note.opponent ? "Coach draft" : pending ? "Loading…" : auto ? "Most used five" :
    result === "empty" ? "No games" : "No single most used five";
  return { auto, slots, label };
}

export function OpponentCard({ opponent, assets, map, record, pending, notes = blankNotes(), open, restore, counts }: {
  opponent: string; assets: PrepAssets | null; map: string; record: ScreenRecord | null; pending: boolean;
  notes?: Notes; open?: (index: number) => void; restore?: () => void;
  /** Only the agents page asks for it: with a tie, list the agents used instead of leaving the space empty. A tie never fills a five. */
  counts?: boolean;
}) {
  const { auto, slots, label } = lineup(record, map, notes, pending);
  const rate = record?.them.rate(map);
  const used = counts && !auto && !notes.opponent && record?.opponentFive(map) === "tie" ? record.opponentAgents(map) : null;
  return <section>
    <div className="cc-row">
      <h2>{opponent} · {auto || notes.opponent ? label : "Agents"}</h2>
      {restore && <button disabled={!notes.opponent} onClick={restore}>{auto ? "Restore auto" : "Clear five"}</button>}
    </div>
    <p>Official map wins · {rate ? rate.pct + "% · " + rate.games + (rate.games === 1 ? " game" : " games") :
      record?.them.missing(map) ?? (pending ? "Loading…" : "Unavailable")}</p>
    {!auto && !notes.opponent && <p>{label}{used?.state === "list" ? " · Win rate with each agent" : ""}{open && !pending ? ". Choose agents manually." : ""}</p>}
    {(open || auto) && <FacesRow team="their" slots={slots} assets={assets} open={open} />}
    {used?.state === "list" && <AgentCounts agents={used.agents} assets={assets} />}
    <p className="footnote">{open ? "Changing agents keeps the official map record." : "From official games on " + mapName(map) + "."}</p>
  </section>;
}

export function CoachPrep({ plan, view, record, pending, assets, opponent, change, brief, slot, series, book, save }: Props & {
  change: (p: Plan) => void; brief: string; series: string; slot?: string; book: Book; save: (b: Book) => void;
}) {
  const set = view.sets[plan.set];
  const map = set.map!;
  const notes = plan.notes[noteKey(plan.set, map)] ?? blankNotes();
  const patch = (value: Partial<Notes>, source?: "ours" | "example") => change(editNotes(plan, view.pool, map, value, source));
  const { slots } = lineup(record, map, notes, pending);
  const apply = (five: Slots, source?: "ours" | "example") => patch({ [notes.tier]: five }, source);
  const prep = hrefOf({ match: series, coach: "prep" });
  const open = (team: string) => (index: number) => navigate(prep + "&slot=" + team + "-" + (index + 1));
  const lastSlot = useRef(slot);
  useLayoutEffect(() => {
    const target = lastSlot.current;
    lastSlot.current = slot;
    if (slot || !target) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-slot="${target}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [slot]);
  if (slot) {
    const ours = slot.startsWith("our-");
    const index = Number(slot.slice(-1)) - 1;
    if (!ours && pending && !notes.opponent) return <Title>Loading agents…</Title>;
    return <AgentPicker key={slot} slots={ours ? notes[notes.tier] : slots} assets={assets} index={index}
      team={ours ? "Our five" : opponent} label={ours ? notes.tier : "Opponent"} map={map}
      close={value => {
        if (value) {
          if (ours) apply(value);
          else patch({ opponent: roleOrder(value) });
        }
        leaveFor(prep);
      }} />;
  }
  return <>
    <SetStrip view={view} plan={plan} change={change} />
    <div className="cc-heading" tabIndex={-1} data-retry-target="line">
      <Title>{mapName(map)}</Title>
      <span>{!set.picker ? "Decider" : set.picker === "us" ? "Our pick" : "Their pick"} · We start {set.ours}</span>
      <Go className={notes[notes.tier].some(Boolean) ? "cc-action" : "cc-outline"} href={brief}>Open brief →</Go>
    </div>
    <div className="cc-pair">
      <OpponentCard opponent={opponent} assets={assets} map={map} record={record} pending={pending}
        notes={notes} open={open("their")} restore={() => patch({ opponent: undefined })} />
      <PracticeCard key={map + notes.tier} map={map} tier={notes.tier} assets={assets} switchTier={tier => patch({ tier })}
        useOurs={() => save(removeExamples(book))}
        edit={{ slots: notes[notes.tier], example: !!notes.example?.[notes.tier], open: open("our"), apply }} />
    </div>
    <div className="cc-calls">{(["attack", "defense"] as const).map((key) =>
      <label key={key}>{mapName(key)} call
        <input data-call={key} maxLength={42} data-long={notes[key].length > 36} value={notes[key]} placeholder="Add a key call (42 characters)" onChange={(e) => patch({ [key]: e.target.value })} />
      </label>)}</div>
  </>;
}

export function CoachBrief({ plan, view, record, pending, assets, opponent, us, label, back, change }: Props & {
  label: string; us: string; back: string; change: (plan: Plan) => void;
}) {
  function add(set: number, key: string) {
    change({ ...plan, set });
    navigate(back);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-call="${key}"]`)?.focus());
  }
  return <>
    <div className="cc-heading" tabIndex={-1} data-retry-target="line">
      <Title>{label} · vs {opponent}</Title><span>Our starting sides</span>
      <Go className="link" href={back}>Back to set prep</Go>
    </div>
    <div className="brief" data-sets={view.sets.length}>
      {view.sets.map((set, index) => {
        const map = set.map!, notes = plan.notes[noteKey(index, map)] ?? blankNotes();
        const rival = lineup(record, map, notes, pending);
        return <article key={map}>
          <Landscape map={map} assets={assets} />
          <div className="setname">
            <span>Set {set.number} · {!set.picker ? "Decider" : set.picker === "us" ? "Our pick" : "Their pick"}</span>
            <h2>{mapName(map)}</h2><strong>We start {set.ours}</strong>
          </div>
          {[notes[notes.tier], rival.slots].map((slots, i) => <div key={i}>
            <b className={i ? "rival" : "ours"}>{i ? opponent : us}</b>
            {!i && notes.example?.[notes.tier] && <strong className="cc-example">Example</strong>}
            <div className="mini">{slots.map((agent, j) =>
              agent ? <Portrait key={j} agent={agent} assets={assets} /> : <span key={j} aria-hidden="true">—</span>)}</div>
            <span>{slots.some(Boolean) ? slots.map(a => a ? agentName(a) : "—").join(" · ") : i ? rival.label : "No agents selected"}</span>
          </div>)}
          {(["attack", "defense"] as const).map(key => <div key={key}>
            <b>{mapName(key)}</b>
            <p data-long={notes[key].length > 34}>{notes[key].trim() || <button className="cc-quiet" onClick={() => add(index, key)}>+ Add {key} call</button>}</p>
          </div>)}
        </article>;
      })}
    </div>
  </>;
}
