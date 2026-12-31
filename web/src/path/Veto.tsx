import { useLayoutEffect, useRef, useState } from "react";
import { navigate, stayAt } from "../prep/nav";
import { advance, copyToOther, configure, formatOf, reset, undo, type Format, playable, simulate, type Book, type Move, type Plan } from "./coachPlan";
import { Cards, SetStrip, Turns } from "./CoachCards";
import { CoachBrief, CoachPrep } from "./CoachPrep";
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import type { MatchPrep } from "../prep/model";
import { Frame } from "./Frame";
import { mapName, shortTeam } from "./names";
import { Crumb, Go, Retry, Title, Way } from "./parts";
import { useScreenRecord } from "./recordAdapter";
import { hrefOf, type Place, type AfterView } from "./route";
import type { ScreenRecord } from "./screenRecord";
import { adviceOf, titleOf } from "./veto.ts";
import { MapRate } from "./MapRate";
import { momentOf } from "./eligible";
import { useCoachDraft } from "./useCoachDraft";

import "./coachExtras.css";

const formats = { bo3: "Bo3", bo5: "Bo5", "upper-bo5": "Upper-bracket Bo5" };

function RecordPanel({ record, map, team, us }: { record: ScreenRecord; map: string; team: string; us: string }) {
  const rows = record.meetings(map);
  return (
    <div className={rows === null ? "vpanel__body vpanel__body--summary" : "vpanel__body"}>
      <div className="vpanel__head">
        <h2 className="vpanel__title" tabIndex={-1} data-retry-target="panel">{mapName(map)} record</h2>
        <p className="win-label">{record.mode === "summary" ? "Map win rate · Public summary" : "Map win rate · Last confirmed five for each team"}</p>
        <div className="win-pair">
          <MapRate team={us} side={record.us} map={map} />
          <MapRate team={team} side={record.them} map={map} />
        </div>
      </div>
      {rows !== null ? (
        <div>
          <h3>{team} · Recent {mapName(map)} games</h3>
          {!rows.length ? <p>{record.them.headline(map, team)}</p> : (
            <ul className="vgames">
              {rows.map((row) => (
                <li key={row.id} className={row.won ? "vgame vgame--won" : "vgame vgame--lost"}>
                  <span className="vgame__name">{row.opponent}</span>
                  {row.direct ? <strong>Head-to-head{row.counted ? "" : " · Other roster"}</strong> : null}
                  <span className="vgame__score">{row.won ? "W" : "L"} · {row.score[0]}–{row.score[1]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function Veto({ entry, prep, open, firstHabit, hasSheet, after, assets, entryId, coach }: {
  entry: MatchEntry;
  prep: MatchPrep;
  open: string | null;
  firstHabit: string | null;
  hasSheet: boolean;
  after: AfterView | null;
  assets: PrepAssets | null;
  entryId: string;
  coach?: Place["coach"];
}) {
  const them = shortTeam(entry.them.name);
  const us = shortTeam(entry.us.name);
  const { record, notice, retry, busy, announce } = useScreenRecord(entry.series, prep);
  const pool = prep.maps.map((m) => m.map);
  const ready = playable(prep.pool, pool);
  const { book, status, save, revision } = useCoachDraft({
    series: entry.series, us: entry.us.id, them: entry.them.id, cutoff: momentOf(entry.cutoff_utc), pool: ready ? pool : [],
  });
  const [selected, select] = useState<string | null>(null);
  const focusTurn = useRef(false);
  useLayoutEffect(() => {
    if (!focusTurn.current) return;
    focusTurn.current = false;
    document.querySelector<HTMLElement>(".cc [data-step-heading]")?.focus();
  });
  const plan = book[book.active];
  const view = simulate(plan, pool);
  const step = !ready || !coach ? "scout" : view.done ? coach : "veto";
  const inVeto = step === "veto";
  const scouting = step === "scout";
  const panel = (inVeto || scouting) ? open : null;
  const link = (to?: Place["coach"], map?: string | null) => hrefOf({ match: entry.series, coach: to, open: map });
  // An old prep link can no longer be entered after a reset, undo or a change in another tab.
  useLayoutEffect(() => {
    if (coach && coach !== step) stayAt(hrefOf({ match: entry.series, coach: step === "scout" ? undefined : step }), true);
    if (!inVeto) select(null);
  }, [coach, step, entry.series, inVeto]);
  useLayoutEffect(() => select(null), [revision]);
  const change = (value: Plan) => save({ ...book, [book.active]: value });
  const switchPlan = (next: Book) => {
    select(null);
    focusTurn.current = true;
    save(next);
    if (panel || (!inVeto && !simulate(next[next.active], pool).done)) navigate(link("veto"));
  };
  const move = (value: Move) => {
    if (!inVeto || panel) return;
    focusTurn.current = true;
    change(advance(plan, pool, value));
    select(null);
  };
  const retryAs = (slot: "line" | "panel") => notice ?
    <Retry text={notice.text} retry={notice.retry || busy ? retry : null} busy={busy} role={notice.role} slot={slot} series={entry.series} /> : null;
  const pending = notice?.role === "status";
  const advice = ready && record ? adviceOf(prep, new Map(prep.maps.map(({ map }) => [map, record.word(map)]))) : null;
  const turn = view.turns[view.current];
  const side = view.sets[view.waiting];
  const other = book.active === "A" ? "B" : "A";
  const label = "Plan " + book.active;
  const format = formatOf(plan);
  const locked = !!plan.moves.length;
  const team = { us, them };
  const chooser = (turn?.team === "us" ? them : us);
  const title = view.done ? "Veto complete" : side ? "Starting side on " + mapName(side.map!) :
    (turn.team === "us" ? "Our " : "Their ") + (turn.action === "Pick" ? "pick · Set " + (view.current - 1) :
      view.current < 2 && !(plan.upper && view.current === 1) ? "first ban" : "second ban");
  const description = view.done ? "Starting sides below are ours." :
    turn.action === "Pick" ? team[turn.team] + " picks the map. " + chooser + " chooses the side." :
    plan.upper ? team[plan.upper] + " bans twice. " + team[plan.first] + " picks first as Team A." :
    team[turn.team] + " bans a map. Select a map, then confirm.";
  const settings = (patch: Partial<Pick<Plan, "format" | "upper" | "first">>) => {
    select(null);
    save(configure(book, patch));
  };
  const teamSelect = (field: "first" | "upper") =>
    <label>{field === "first" ? "Team A" : "Upper bracket"}
      <select value={plan[field]} disabled={locked || !!panel} aria-describedby={locked ? "locked" : undefined}
        onChange={e => settings({ [field]: e.target.value })}>
        <option value="us">{us}</option><option value="them">{them}</option>
      </select>
    </label>;

  return <Frame title={them + (panel ? " · " + mapName(panel) : "") + " · Opponent Scout"} kind="veto" entry={entryId}>
    <div className="cc" data-panel={!!panel} data-page={step}>
      <div className="cc-top">
        <Crumb items={[["Opponents", hrefOf({})], [us + " vs " + them, null]]} />
        <nav aria-label="Match prep">
          <Go href={link()} aria-current={scouting ? "page" : undefined}>Scout</Go>
          {([["veto", "Map veto"], ["prep", "Set prep"], ["brief", "Brief"]] as const).map(([to, name]) =>
            ready && (to === "veto" || view.done) ?
              <Go key={to} href={link(to)} aria-current={step === to ? "page" : undefined}>{name}</Go> :
              <span key={to} aria-disabled="true">{name}</span>)}
        </nav>
        <span role="status">{status}</span>
      </div>
      {!scouting && <div className="cc-toolbar">
        {(["A", "B"] as const).map((active) =>
          <button key={active} aria-pressed={book.active === active} onClick={() => switchPlan({ ...book, active })}>Plan {active}</button>)}
        <button onClick={() => {
          if (window.confirm(`Replace Plan ${other} with a copy of ${label}, including agents and calls? This cannot be undone.`))
            switchPlan(copyToOther(book));
        }}>Copy to Plan {other}</button>
        <span>Riot veto order{locked && inVeto && <small id="locked">Reset the plan to change the format</small>}</span>
        {inVeto ? <>
          <select aria-label="Format" disabled={locked || !!panel} value={format}
            aria-describedby={locked ? "locked" : undefined}
            onChange={e => settings({ format: e.target.value as Format })}>
            {Object.entries(formats).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select>
          {plan.upper && teamSelect("upper")}
          {teamSelect("first")}
          <button disabled={!plan.moves.length || !!panel} onClick={() => {
            select(null);
            focusTurn.current = true;
            change(undo(plan));
          }}>Undo</button>
          <button disabled={!!panel} onClick={() => {
            if (window.confirm("Clear " + label + " on this browser, including saved agents and calls? The other plan stays intact.")) {
              select(null);
              focusTurn.current = true;
              change(reset(plan));
            }
          }}>Reset plan</button>
        </> : <b>{formats[format]}</b>}
      </div>}
      {inVeto && !panel && <Turns view={view} />}
      {(scouting || inVeto) && <div className="cc-heading">
        <div aria-live="polite">
          <Title>{scouting ? them : title}</Title>
          <p>{scouting ? titleOf(prep, them) : panel ? "Inspecting only. Close stats to resume." :
            description}</p>
          {scouting && advice && (advice.pick.length || advice.ban.length) ? <p className="cc-advice">
            {advice.text} <Go className="why" href={hrefOf({ match: entry.series, open: panel, show: "why" })}>Why we say this</Go>
          </p> : null}
        </div>
        {scouting ? ready ?
          <Go className="cc-action" href={link("veto")}>{plan.moves.length ? "Review" : "Start"} {label} veto →</Go>
          : <strong>Simulation needs a confirmed seven-map pool.</strong>
          : panel ? <Go className="link" href={link("veto")} stay="replace">Close record</Go>
          : view.done ? <Go className="cc-action" href={link("prep")}>Prepare sets →</Go>
          : side ? <div className="cc-row">{(["Attack", "Defense"] as const).map((s) =>
            <button key={s} onClick={() => move({ side: s })}>{side.chooser === "us" ? "We" : "They"} start {s}</button>)}</div>
          : <button className="cc-action" disabled={!selected} onClick={() => selected && move({ map: selected })}>
            {turn.action} {selected ? mapName(selected) : "a map"} →</button>}
      </div>}
      {step === "prep" && <CoachPrep key={book.active + revision} plan={plan} view={view} record={record} pending={pending} assets={assets}
        opponent={them} change={change} brief={link("brief")} />}
      {step === "brief" && <CoachBrief plan={plan} view={view} record={record} pending={pending} assets={assets}
        opponent={them} label={label} back={link("prep")} />}
      {(scouting || inVeto || !record) && <div className="vline">
        <div className="vline__for">
          {record ? <>
            <p className="vfor" tabIndex={-1} data-retry-target="line">
              Official map wins · {record.mode === "summary" ? "Public summary" : "Last confirmed five"} · 0–100% · G = games
            </p>
          </> : panel && prep.pool.status !== "known" ? null : retryAs("line")}
        </div>
        {(scouting || inVeto) && <span>{prep.pool.status === "known" ? "Picks & bans / observed vetoes this stage" : "Season maps · Pool unknown"}</span>}
      </div>}
      {(scouting || inVeto) && <Cards prep={prep} record={record} pending={pending} assets={assets} selected={inVeto ? selected : null}
        view={inVeto ? view : null} open={panel} select={select} href={(m) => link(inVeto ? "veto" : undefined, m)} />}
      {panel && <section className="vpanel" key={panel} id="vpanel" data-scroll="" aria-label={them + " on " + mapName(panel)}>
        {record ? <RecordPanel record={record} map={panel} team={them} us={us} /> : retryAs("panel")}
      </section>}
      <p className="sr" role="status">{record && panel ? record.them.headline(panel, them) : announce}</p>
      {inVeto && !panel && <SetStrip view={view} plan={plan} />}
      {scouting && !panel && <div className="cc-links">
        <span>Press a map to inspect its record</span>
        {hasSheet && <Go className="link" href={hrefOf({ match: entry.series, view: "sheet" })}>Sheet for the players</Go>}
        {after && <Go className="link" href={hrefOf({ match: entry.series, view: after })}>Did it come true?</Go>}
      </div>}
      {panel && <div className="cc-links">
        <Go className="link" href={hrefOf({})}>‹ Opponents</Go>
        <Way at={0} reach={[null, hrefOf({ match: entry.series, map: panel }),
          firstHabit ? hrefOf({ match: entry.series, map: panel, habit: firstHabit }) : null]} />
        <Go className="link" href={hrefOf({ match: entry.series, map: panel })}>Next: agents on {mapName(panel)} ›</Go>
      </div>}
    </div>
  </Frame>;
}
