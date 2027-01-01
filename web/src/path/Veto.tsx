import { useLayoutEffect, useRef } from "react";
import { navigate, stayAt } from "../prep/nav";
import { copyToOther, formatOf, playable, simulate, vetoActionLabel, type Plan } from "./coachPlan";
import { planOf, withEdits, type SheetBook } from "./coachSheet";
import { shownSheet, stillOpen, type CountOf } from "./coachSheetView";
import { removeExamples } from "./coachPractice";
import { Cards } from "./CoachCards";
import { CoachBrief, CoachPrep } from "./CoachPrep";
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import type { MatchPrep } from "../prep/model";
import { Frame } from "./Frame";
import { mapName, shortTeam } from "./names";
import { MatchHeader } from "./MatchHeader";
import { Go, Retry, Title, Way } from "./parts";
import { MapVeto } from "./MapVeto";
import { useScreenRecord } from "./recordAdapter";
import { hrefOf, type Place, type AfterView } from "./route";
import type { ScreenRecord } from "./screenRecord";
import { adviceOf, titleOf, vetoCounts, vetoesSeen } from "./veto.ts";
import { RecordPanel } from "./CoachStats";
import { momentOf } from "./eligible";
import { useCoachSheets } from "./useCoachDraft";


const formats = { bo3: "Bo3", bo5: "Bo5", "upper-bo5": "Upper-bracket Bo5" };

function Meetings({ record, map, team }: { record: ScreenRecord; map: string; team: string }) {
  const rows = record.meetings(map);
  return (
    <div>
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

export function Veto({ entry, prep, open, firstHabit, hasSheet, after, assets, entryId, coach, slot }: {
  entry: MatchEntry;
  prep: MatchPrep;
  open: string | null;
  firstHabit: string | null;
  hasSheet: boolean;
  after: AfterView | null;
  assets: PrepAssets | null;
  entryId: string;
  coach?: Place["coach"];
  slot?: string;
}) {
  const them = shortTeam(entry.them.name);
  const us = shortTeam(entry.us.name);
  const { record, notice, retry, busy, announce } = useScreenRecord(entry.series, prep);
  const pool = prep.maps.map((m) => m.map);
  const ready = playable(prep.pool, pool);
  const sheets = useCoachSheets({
    series: entry.series, us: entry.us.id, them: entry.them.id, cutoff: momentOf(entry.cutoff_utc), pool: ready ? pool : [],
  });
  const { book, status, save, revision } = sheets;
  const focusTurn = useRef(false);
  useLayoutEffect(() => {
    if (!focusTurn.current) return;
    focusTurn.current = false;
    document.querySelector<HTMLElement>(".cc [data-step-heading]")?.focus();
  });
  // Set prep, Brief and the bar read only the saved line of the sheet, as a Plan.
  const planIn = (b: SheetBook) => planOf(b[b.active], pool);
  const plan = planIn(book);
  const view = simulate(plan, pool);
  const step = !ready || !coach ? "scout" : view.done ? coach : "veto";
  const inVeto = step === "veto";
  const scouting = step === "scout";
  const panel = (inVeto || scouting) ? open : null;
  const link = (to?: Place["coach"], map?: string | null) => hrefOf({ match: entry.series, coach: to, open: map });
  // An old prep link can no longer be entered after a reset, undo or a change in another tab.
  useLayoutEffect(() => {
    if (coach && coach !== step) stayAt(hrefOf({ match: entry.series, coach: step === "scout" ? undefined : step }), true);
  }, [coach, step, entry.series]);
  const countOf: CountOf = (map, action) => {
    const v = vetoCounts(prep, map, "them");
    return v && { n: action === "Pick" ? v.picked : v.banned, of: v.vetoes_seen };
  };
  const change = (value: Plan) => save({ ...book, [book.active]: withEdits(book[book.active], value) });
  const switchPlan = (next: SheetBook, apply: () => void) => {
    if (!inVeto) focusTurn.current = true;
    apply();
    const done = simulate(planIn(next), pool).done;
    if (slot && done) navigate(link("prep"));
    else if (panel || (!inVeto && !done)) navigate(link("veto"));
  };
  const openPlan = (active: "A" | "B") => switchPlan({ ...book, active }, () => save({ ...book, active }));
  const copyPlan = () => switchPlan(copyToOther(book), sheets.copy);
  const retryAs = (slot: "line" | "panel") => notice ?
    <Retry text={notice.text} retry={notice.retry || busy ? retry : null} busy={busy} role={notice.role} slot={slot} series={entry.series} /> : null;
  const pending = notice?.role === "status";
  const seen = vetoesSeen(prep);
  const announcement = prep.pool.announced ? "Announced pool" + (seen ? "" : " · No vetoes yet this stage") : "";
  const advice = ready && seen && record ? adviceOf(prep, new Map(prep.maps.map(({ map }) => [map, record.word(map)]))) : null;
  const other = book.active === "A" ? "B" : "A";
  const label = "Plan " + book.active;
  const team = { us, them };
  const missing = inVeto && !view.done ? stillOpen(shownSheet(book[book.active], pool, countOf), pool) : null;
  const meetings = panel && record ? <Meetings record={record} map={panel} team={them} /> : null;

  return <Frame title={them + (panel ? " · " + mapName(panel) : "") + " · Opponent Scout"} kind="veto" entry={entryId}>
    <div className="cc" data-panel={!!panel && !inVeto} data-page={step}>
      <MatchHeader us={us} them={them} series={entry.series} step={step} ready={ready} known={prep.pool.status === "known"} done={view.done} status={status}
        reason={missing ? <>Still open:<br />{missing}</> : undefined} />
      {!scouting && !inVeto && <div className="cc-toolbar" data-wide={Math.max(us.length, them.length) > 14}>
        {(["A", "B"] as const).map((active) =>
          <button key={active} aria-pressed={book.active === active} onClick={() => openPlan(active)}>Plan {active}</button>)}
        <button onClick={() => {
          if (window.confirm(`Replace Plan ${other} with a copy of ${label}, including agents and calls? This cannot be undone.`)) copyPlan();
        }}>Copy to Plan {other}</button>
        <span className="prep-save" role="status">{status}</span>
        <span className="prep-legacy">Riot veto order</span>
        <b>{formats[formatOf(plan)]}</b>
      </div>}
      {inVeto && <MapVeto series={entry.series} prep={prep} pool={pool} countOf={countOf} book={book} status={status} revision={revision}
        canUndo={sheets.canUndo} us={us} them={them} fullNames={{ us: entry.us.name, them: entry.them.name }} record={record}
        pending={pending} assets={assets} panel={panel} link={(m) => link("veto", m)} press={sheets.press}
        configure={sheets.configure} undo={sheets.undo} reset={sheets.reset} openPlan={openPlan} copyPlan={copyPlan}
        retryAs={retryAs} announce={announce} meetings={meetings} firstHabit={firstHabit} />}
      {scouting && <div className="cc-heading">
        <div aria-live="polite">
          <Title>{them}</Title>
          {announcement && <p>{announcement}</p>}
          {advice && (advice.pick.length || advice.ban.length) ? <p className="cc-advice">
            {advice.text} <Go className="why" href={hrefOf({ match: entry.series, open: panel, show: "why" })}>Why we say this</Go>
          </p> : <p>{titleOf(prep, them)}</p>}
        </div>
        {ready ?
          <Go className="cc-action" href={link("veto")}>{vetoActionLabel(plan, book.active)} →</Go>
          : <strong>Simulation needs a confirmed seven-map pool.</strong>}
      </div>}
      {step === "prep" && <CoachPrep key={book.active + revision} plan={plan} view={view} record={record} pending={pending} assets={assets}
        opponent={them} change={change} brief={link("brief")} series={entry.series} slot={slot}
        useOurs={() => save(removeExamples(book))} />}
      {step === "brief" && <CoachBrief plan={plan} view={view} record={record} pending={pending} assets={assets}
        opponent={them} us={us} change={change} label={label} back={link("prep")} />}
      {scouting && <Cards prep={prep} record={record} pending={pending} assets={assets} open={panel} href={(m) => link(undefined, m)} />}
      {scouting && panel && <section className="vpanel" key={panel} id="vpanel" data-scroll="" aria-label={them + " on " + mapName(panel)}>
        <RecordPanel record={record} map={panel} names={team} next={hrefOf({ match: entry.series, map: panel })} />
        {record ? meetings : retryAs("panel")}
      </section>}
      {!inVeto && <p className="sr" role="status">{record && panel ? record.them.headline(panel, them) : announce}</p>}
      {scouting && !panel && <div className="cc-links">
        <span>Press a map to inspect its record</span>
        {hasSheet && <Go className="link" href={hrefOf({ match: entry.series, view: "sheet" })}>Sheet for the players</Go>}
        {after && <Go className="link" href={hrefOf({ match: entry.series, view: after })}>Did it come true?</Go>}
      </div>}
      {scouting && panel && firstHabit && <Way at={0} reach={[null, hrefOf({ match: entry.series, map: panel }),
          hrefOf({ match: entry.series, map: panel, habit: firstHabit })]} />}
      {(scouting || (!inVeto && !record)) && <div className="vline">
        <div className="vline__for">
          {record ? <>
            <p className="vfor" tabIndex={-1} data-retry-target="line">
              Official map wins · {record.mode === "summary" ? "Public summary" : "Last confirmed five"} · 0–100% · G = games
            </p>
          </> : panel && prep.pool.status !== "known" ? null : retryAs("line")}
        </div>
        {scouting && <span>{prep.pool.status === "known" ? announcement || "Picks & bans / observed vetoes this stage" : "Season maps · Pool unknown"}</span>}
      </div>}
    </div>
  </Frame>;
}
