// Map veto as an answer sheet: an answer for every map the opponent can ban or pick. What it shows and what a press does come
// from coachSheetView.ts; this file draws it and keeps what is asked, which is not saved.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { PrepAssets } from "../prep/assets";
import type { MatchPrep } from "../prep/model";
import { Go, Title, Way } from "./parts";
import { Landscape } from "./CoachCards";
import { RecordPanel } from "./CoachStats";
import { useAgentPreviews, VetoAgents } from "./VetoAgents";
import { agentsRow } from "./agentsRow";
import { mapName } from "./names";
import { hrefOf } from "./route";
import type { ScreenRecord } from "./screenRecord";
import { vetoesSeen } from "./veto.ts";
import { answerAt, chooseRow, setSide, setsOf, shapeOf, walk, type Settings, type Sheet, type SheetBook } from "./coachSheet";
import {
  answeredText, before, canAsk, columnHead, columnsOf, countsText, defaultAsked, fill, fillTargets, firstTurns, lastHead,
  lastPart, openPart, pressCard, pressRow, pressed, shownSheet, titleText, type Column, type CountOf, type Row,
} from "./coachSheetView";
import { formatOf, type Format, type Team } from "./coachPlan";

const FORMATS: Record<Format, string> = { bo3: "Bo3", bo5: "Bo5", "upper-bo5": "Upper-bracket Bo5" };
const ORDINAL = ["First", "Second", "First"];

export interface MapVetoProps {
  series: string;
  prep: MatchPrep;
  pool: readonly string[];
  countOf: CountOf;
  book: SheetBook;
  /** The saved status of the draft, and how often another tab replaced it. */
  status: string;
  revision: number;
  canUndo: boolean;
  us: string;
  them: string;
  fullNames: Record<Team, string>;
  record: ScreenRecord | null;
  pending: boolean;
  assets: PrepAssets | null;
  /** The map whose record is open in the place of the sheet. */
  panel: string | null;
  link: (map: string | null) => string;
  /** One press on the open plan, taken back as one. */
  press: (change: (sheet: Sheet) => Sheet) => void;
  configure: (patch: Partial<Settings>, finish: (sheet: Sheet) => Sheet) => void;
  undo: () => void;
  reset: () => void;
  openPlan: (plan: "A" | "B") => void;
  copyPlan: () => void;
  retryAs: (slot: "line" | "panel") => ReactNode;
  announce: string;
  /** Detail mode: the recent games under the record, and the step line when the map has a habit. */
  meetings: ReactNode;
  firstHabit: string | null;
}

export function MapVeto({
  series, prep, pool, countOf, book, status, revision, canUndo, us, them, fullNames, record, pending, assets, panel, link,
  press, configure, undo, reset, openPlan, copyPlan, retryAs, announce, meetings, firstHabit,
}: MapVetoProps) {
  const sheet = book[book.active];
  const shown = shownSheet(sheet, pool, countOf);
  const shape = shapeOf(sheet);
  const { line } = walk(shown);
  const [askedFor, ask] = useState<number | null>(null);
  const [filling, setFilling] = useState<{ turn: number; map: string } | null>(null);
  const [part, setPart] = useState<number | "last" | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const asked = askedFor !== null && canAsk(shown, askedFor) ? askedFor : defaultAsked(shown);

  const clear = () => {
    ask(null);
    setFilling(null);
    setPart(null);
  };
  useLayoutEffect(clear, [revision]);
  useLayoutEffect(() => {
    if (panel) setFilling(null);
    setOver(null);
  }, [panel]);
  // After a press the focus stays on the pressed control while it can still be pressed, else it goes to the title.
  const pressedOn = useRef<Element | null>(null);
  const remember = () => { pressedOn.current = document.activeElement; };
  useLayoutEffect(() => {
    const el = pressedOn.current;
    if (!el) return;
    pressedOn.current = null;
    if (!el.isConnected || (el as HTMLButtonElement).disabled) document.querySelector<HTMLElement>(".cc [data-step-heading]")?.focus();
  });

  const apply = (change: (sheet: Sheet) => Sheet) => {
    remember();
    press((current) => pressed(current, pool, countOf, change));
  };
  const answer = (map: string) => {
    const next = pressCard(sheet, pool, countOf, asked, map);
    apply(() => next.sheet);
    ask(next.asked);
    setFilling(shape.turns[asked - 1]?.team === "them" ? { turn: asked, map } : null);
  };
  const row = (turn: number, map: string) => {
    const next = pressRow(sheet, shown, turn, map);
    apply(() => next.sheet);
    ask(next.asked);
    if (filling && filling.turn - 1 !== turn) setFilling(null);
  };
  const targets = filling ? fillTargets(shown, pool, filling.turn, filling.map) : [];

  const columns = columnsOf(shown, pool, countOf);
  const firsts = firstTurns(shape);
  const big = columns.length <= 2;
  const sets = setsOf(shown, pool);
  const last = lastPart(shown, pool, countOf);
  const open = openPart(shown, pool, countOf, part);
  // A manual choice expires as soon as its map disappears, even if the next answer restores that set.
  useLayoutEffect(() => { if (part !== null && open !== part) setPart(null); }, [open, part]);
  const current = line[asked]?.map;
  const count = answeredText(shown, columns);
  const seen = vetoesSeen(prep);
  const firstAction = shape.turns.find((t) => t.team === "them")!.action;
  const counted = countsText(pool, countOf, firstAction, them);
  const pointed = over ?? current ?? null;
  const agents = record && !panel ? record.opponentAgents(pointed ?? pool[0]) : null;
  const other = book.active === "A" ? "B" : "A";
  const label = "Plan " + book.active;
  const format = formatOf(sheet);
  const titleStr = titleText(shown, asked, them);
  const toolRef = useRef<HTMLDivElement>(null);
  const previews = useAgentPreviews(record, them, prep.maps);
  const layout = useRef<{ width: number; height: number; title: number } | null>(null);
  useLayoutEffect(() => {
    const cc = toolRef.current?.closest(".cc");
    return () => {
      cc?.removeAttribute("data-tight");
      cc?.removeAttribute("data-tight-title");
    };
  }, []);
  // Point 18: where the page would exceed the window on desktop, take room in the approved order without touching rows, cards or agents.
  useLayoutEffect(() => {
    const cc = toolRef.current?.closest<HTMLElement>(".cc");
    if (!cc) return;
    const title = cc.querySelector<HTMLElement>(".vtitle")!;
    const fit = () => {
      // Stats replaces only the sheet. Keep its compression and the title's space even without Fill.
      const lastFit = layout.current;
      if (panel && lastFit?.width === window.innerWidth && lastFit.height === window.innerHeight) {
        title.style.minHeight = lastFit.title + "px";
        return;
      }
      layout.current = null;
      title.style.removeProperty("min-height");
      cc.removeAttribute("data-tight");
      cc.removeAttribute("data-tight-title");
      if (window.innerWidth <= 1000) return;
      previews.measure(cc.querySelector(".cc-vagents"), compact);
      layout.current = { width: window.innerWidth, height: window.innerHeight, title: title.getBoundingClientRect().height };
    };
    const compact = () => {
      const fits = () => document.documentElement.scrollHeight <= window.innerHeight;
      const steps: string[] = [];
      const take = (step: string) => {
        if (fits()) return true;
        steps.push(step);
        cc.setAttribute("data-tight", steps.join(" "));
        return fits();
      };
      if (!take("1") && !take("2")) {
        const h1 = cc.querySelector<HTMLElement>(".vtitle .title");
        if (h1) {
          const lh = parseFloat(getComputedStyle(h1).lineHeight) || parseFloat(getComputedStyle(h1).fontSize) * 1.2;
          if (h1.getBoundingClientRect().height > lh * 1.5) cc.setAttribute("data-tight-title", "true");
        }
        for (const step of ["4", "5", "6", "7", "8"]) if (take(step)) break;
      }
    };
    fit();
    window.addEventListener("resize", fit);
    let gone = false;
    void document.fonts?.ready.then(() => { if (!gone) fit(); });
    return () => {
      gone = true;
      window.removeEventListener("resize", fit);
    };
  }, [panel, format, sheet.first, sheet.upper, open, titleStr, filling, targets.length, previews, seen, status]);
  const settings = (patch: Partial<Settings>) => {
    remember();
    configure(patch, (next) => shownSheet(next, pool, countOf));
    clear();
  };
  const teamSelect = (field: "first" | "upper") => {
    const team = sheet[field] as Team;
    return <label>{field === "first" ? "Team A" : "Upper bracket"}
      <select value={team} title={fullNames[team]} disabled={!!panel} onChange={(e) => settings({ [field]: e.target.value as Team })}>
        <option value="us">{us}</option><option value="them">{them}</option>
      </select>
    </label>;
  };

  function firstColumn() {
    return <section className="vfirst">
      <header><h2>We {firsts.length > 1 ? "start" : "ban first"}</h2></header>
      <div className="vfirst__list">
        {firsts.map((turn, i) => {
          const { map, state } = answerAt(shown, turn, [], before(shown, turn).used);
          const name = turn === 0 ? "first ban" : `${ORDINAL[i].toLowerCase()} ${shape.turns[turn].action.toLowerCase()}`;
          return <button key={turn} className="vfirst__pick" aria-current={asked === turn ? "true" : undefined}
            aria-label={`Our ${name}: ${map ? mapName(map) : "choose"}`}
            onClick={() => { remember(); ask(turn); setFilling(null); }}>
            {firsts.length === 1 ? map ? <Landscape map={map} assets={assets} /> : <span className="vfirst__none" />
              : <small>{ORDINAL[i]} {shape.turns[turn].action.toLowerCase()}</small>}
            <span data-open={!map || state === "taken" || undefined}>{!map ? "Choose" : state === "taken" ? <s>{mapName(map)}</s> : mapName(map)}</span>
          </button>;
        })}
        {firsts.length === 1 && <p>Press to try another first ban</p>}
      </div>
    </section>;
  }

  function sentence(column: Column, r: Row) {
    const act = column.action.toLowerCase();
    const next = column.answerTurn === null ? "" : shape.turns[column.answerTurn].action.toLowerCase();
    const ours = !r.answer ? "" : r.answer.state === "given" ? ` We ${next} ${mapName(r.answer.map)}.` :
      r.answer.state === "taken" ? ` ${mapName(r.answer.map)} is taken, choose another.` : ` Choose our ${next}.`;
    return `${them} ${act}s ${mapName(r.map)}, ${r.count ? `${r.count.n} of ${r.count.of}` : "not counted"}.${ours}`;
  }

  function theirColumn(column: Column, i: number) {
    const next = column.answerTurn === null ? null : shape.turns[column.answerTurn].action.toLowerCase();
    const head = columnHead(column, i, them);
    return <section key={column.turn} className={next === null ? "vcol vcol--blind" : "vcol"}>
      <header>
        <h2 data-long={head.length > 22 || undefined}>{head}</h2>
        {big && next !== null && <span>{column.action === "Ban" ? "banned" : "picked"}</span>}
        {next !== null && column.reached && <h2>we {next}</h2>}
      </header>
      {column.reached ? <ol className="vrows">
        {column.rows.map((r) => <li key={r.map} data-on={r.on || undefined}>
          <button className="vrow" aria-label={sentence(column, r)} aria-current={r.on ? "true" : undefined}
            onClick={() => row(column.turn, r.map)}>
            <span className="vrow__map">{big && next !== null && <Landscape map={r.map} assets={assets} />}<b>{mapName(r.map)}</b></span>
            <span className="vrow__count">{r.count ? <><b>{r.count.n}</b> of {r.count.of}</> : "-"}</span>
            {r.answer && <span className="vrow__answer" data-state={r.answer.state}
              data-asked={r.on && asked === column.answerTurn || undefined}>
              {r.answer.state === "given" ? mapName(r.answer.map) : r.answer.state === "taken" ? <s>{mapName(r.answer.map)}</s> : "Choose"}
            </span>}
          </button>
        </li>)}
      </ol> : <p className="vwait">Choose our {line.length ? "answer" : "first ban"} first.</p>}
    </section>;
  }

  const rounds = (team: Team, map: string, side: "attack" | "defense") => {
    if (!record) return pending ? "Loading…" : "Unavailable";
    const r = record[team].sideRounds(map)?.[side];
    return r && r.pct !== null ? <>{r.pct}% <em>· {r.played} R</em></> : <em>No round data</em>;
  };

  /** Their last ban or pick: the two maps left. */
  function lastLine() {
    if (!last) return null;
    const head = lastHead(last.action, them);
    const isOpen = open === "last";
    return <li key="last" data-open={isOpen || undefined}>
      <button className="vln" aria-expanded={isOpen} onClick={() => setPart("last")}>
        {isOpen ? <b>{head}</b> : <>
          <i>{head}</i>
          <b>{last.chosen ? mapName(last.chosen) : ""}</b>
          <span>{last.chosen ? "" : last.maps.map(mapName).join(" or ")}</span>
        </>}
      </button>
      {isOpen && <div className="vopen">
        <p>The other map is set {last.other}</p>
        <div className="vtwo">{last.maps.map((map) => <button key={map} aria-pressed={last.chosen === map}
          onClick={() => {
            apply((s) => chooseRow(s, last.turn, before(shown, last.turn).theirs, map));
            setPart(null);
            setFilling(null);
          }}>{mapName(map)}</button>)}</div>
      </div>}
    </li>;
  }

  function setLine(i: number) {
    const set = sets[i], map = set.map;
    const title = `Set ${set.number}`;
    const name = map ? mapName(map) : set.picker === "us" ? "Our pick" : set.picker ? "Their pick" : "Decider";
    const isOpen = open === i && !!map;
    const closed = <><i>{title}</i><b>{name}</b><span>{set.ours ? "We start " + set.ours : map ? "Side open" : ""}</span></>;
    return <li key={i} data-open={isOpen || undefined}>
      {!map ? <div className="vln">{closed}</div> :
        <button className="vln" aria-expanded={isOpen} onClick={() => setPart(i)}>{isOpen ? <b>{title} · {name}</b> : closed}</button>}
      {isOpen && <div className="vopen">
        <p>{set.chooser === "us" ? "We" : "They"} choose the side. We start</p>
        <div className="vtwo">{(["Attack", "Defense"] as const).map((start) => {
          const mine = start === "Attack" ? "attack" : "defense", theirs = start === "Attack" ? "defense" : "attack";
          return <div key={start}>
            <button aria-pressed={set.ours === start} onClick={() => { apply((s) => setSide(s, i, map, start)); setPart(null); }}>{start}</button>
            <p>
              <span className="vtwo__us">Our {mine}</span><span>{rounds("us", map, mine)}</span>
              <span className="vtwo__them">Their {theirs}</span><span>{rounds("them", map, theirs)}</span>
            </p>
          </div>;
        })}</div>
      </div>}
    </li>;
  }

  const grid = [
    ...(firsts.length ? ["158px"] : []),
    ...columns.map((c) => c.answerTurn === null ? "182px" : "minmax(0,1fr)"),
    "15.8em",
  ].join(" ");

  return <>
    <div ref={toolRef} className="cc-toolbar vtool">
      {(["A", "B"] as const).map((key) => <button key={key} aria-pressed={book.active === key}
        onClick={() => { remember(); openPlan(key); clear(); }}>Plan {key}</button>)}
      <button onClick={() => {
        if (window.confirm(`Replace Plan ${other} with a copy of ${label}, including agents and calls? This cannot be undone.`)) {
          remember();
          copyPlan();
          clear();
        }
      }}>Copy to Plan {other}</button>
      <span className="prep-save" role="status" data-long={status.length > 24 || undefined}>{status}</span>
      <select aria-label="Format" value={format} disabled={!!panel} onChange={(e) => settings({ format: e.target.value as Format })}>
        {Object.entries(FORMATS).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
      </select>
      {sheet.upper && teamSelect("upper")}
      {teamSelect("first")}
      <button disabled={!canUndo || !!panel} onClick={() => { remember(); undo(); clear(); }}>Undo</button>
      <button disabled={!!panel} onClick={() => {
        if (window.confirm(`Clear ${label} on this browser, including its answers, sides, agents and calls? The other plan stays intact.`)) {
          remember();
          reset();
          clear();
        }
      }}>Reset plan</button>
    </div>

    <div className="vslot" data-panel={!!panel || undefined}>
      <div className="vsheet" data-big={big || undefined}
        style={{ "--cols": grid, "--row": firsts.length ? "42px" : "38px" } as CSSProperties}>
        {!!firsts.length && firstColumn()}
        {columns.map(theirColumn)}
        <section className="vif">
          <header><h2>If this happens</h2></header>
          <ol>{sets.map((_, i) => [last?.decides === i ? lastLine() : null, setLine(i)])}</ol>
        </section>
      </div>
      {panel && <section className="vpanel" key={panel} id="vpanel" data-scroll="" aria-label={them + " on " + mapName(panel)}>
        <RecordPanel record={record} map={panel} names={{ us, them }} next={hrefOf({ match: series, map: panel })} />
        {record ? meetings : retryAs("panel")}
      </section>}
    </div>

    <div className="vtitle">
      <div aria-live="polite"><Title>{titleStr}</Title></div>
      {panel ? <Go className="link vtitle__end" href={link(null)} stay="replace">Close record</Go> : <>
        {filling && targets.length > 0 && <button className="vfill" onClick={() => {
          apply((s) => fill(s, shown, pool, filling.turn, filling.map));
          setFilling(null);
        }}>Use {mapName(filling.map)} for the other open rows ({targets.length})</button>}
        {count && <span className="vtitle__end">{count}</span>}
        {line.length === 6 && sets.every((s) => s.ours) &&
          <Go className="cc-action cc-legacy" href={hrefOf({ match: series, coach: "prep" })}>Prepare sets →</Go>}
      </>}
    </div>

    <ul className="vcards">{prep.maps.map(({ map }) => {
      const taken = line.slice(0, asked).find((t) => t.map === map);
      const mine = current === map;
      const showing = panel === map;
      const word = taken ? (taken.team === "us" ? "Our " : "Their ") + taken.action.toLowerCase() : mine ? "✓" : "";
      const rates = (["them", "us"] as const).map((team) => {
        const rate = record?.[team].rate(map);
        return <span className="vmap__rate" data-team={team} key={team}>
          <span>{team === "us" ? "Us" : "Them"}</span>
          {rate ? <span><b>{rate.pct}%</b> · {rate.games} G</span>
            : <span>{record?.[team].missing(map) ?? (pending ? "Loading…" : "Unavailable")}</span>}
        </span>;
      });
      const body = <><span className="vmap__name">{mapName(map)}<small>{word}</small></span>{rates}</>;
      const href = link(showing ? null : map);
      return <li key={map} data-out={taken ? "true" : undefined} data-current={mine && !taken ? "true" : undefined}
        onPointerEnter={() => setOver(map)} onPointerLeave={() => setOver(null)}
        onFocus={() => setOver(map)} onBlur={() => setOver(null)}>
        {panel ? <Go className="vmap__face" href={href} stay="replace" aria-current={showing ? "true" : undefined} aria-controls={showing ? "vpanel" : undefined}>{body}</Go>
          : <button className="vmap__face" disabled={!!taken} aria-pressed={mine && !taken} aria-label={"Choose " + mapName(map)}
              aria-describedby={"vmap-" + map} onClick={() => answer(map)}>{body}</button>}
        <span className="sr" id={"vmap-" + map}>{(["them", "us"] as const).map((team) => {
          const rate = record?.[team].rate(map);
          return `${team === "us" ? us : them} ${rate ? `${rate.pct}% in ${rate.games} games. ` : record?.[team].missing(map) ?? ""} `;
        })}{word === "✓" ? "Our answer." : word}</span>
        <Go className="vmap__stats" href={href} stay={panel ? "replace" : "push"} aria-label={mapName(map) + (showing ? " close stats" : " stats")}
          aria-expanded={showing} aria-controls={showing ? "vpanel" : undefined} data-step-focus={showing ? "" : undefined}>
          {showing ? "Close stats" : "Stats"}
        </Go>
      </li>;
    })}</ul>
    {previews.content}
    {agents !== null && <VetoAgents row={agentsRow(them, pointed, pointed ? agents : null)} opponent={them} assets={assets}
      titles={pool.map((m) => them + " on " + mapName(m))} />}

    <p className="sr" role="status">{record && panel ? record.them.headline(panel, them) : announce}</p>
    {panel && firstHabit && <Way at={0} reach={[null, hrefOf({ match: series, map: panel }),
      hrefOf({ match: series, map: panel, habit: firstHabit })]} />}

    <div className="vline vfoot">
      <div className="vline__for">
        {record ? <p className="vfor" tabIndex={-1} data-retry-target="line">
          Official map wins · {record.mode === "summary" ? "Public summary" : "Last confirmed five"} · G = games, R = rounds
        </p> : retryAs("line")}
      </div>
      {prep.pool.announced && !seen ? <span>Announced pool · No vetoes yet this stage</span> : <span className="vfoot__say">
        {prep.pool.announced && <span>Announced pool</span>}<span>{counted}</span>
      </span>}
    </div>
  </>;
}
