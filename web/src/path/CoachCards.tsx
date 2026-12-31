import type { PrepAssets } from "../prep/assets";
import type { MatchPrep } from "../prep/model";
import { MapArt } from "../components/MapArt";
import { Track } from "./MapRate";
import { Go } from "./parts";
import { mapName } from "./names";
import { vetoCounts } from "./veto";
import type { ScreenRecord } from "./screenRecord";
import type { Plan, Simulation, Team } from "./coachPlan";

const peaks = [
  "M0 46L31 33 59 46V68H70V27H73L80 5 87 27H90V66H120V53L136 44 154 53V70H180V35H200V100H0",
  "M0 33H30V60H46V28H60V23H70V70H87V39H90L95 17 101 39V75H119V60Q135 35 151 60V70H178V40H200V100H0",
  "M0 38L49 55 92 75H109V55H91L113 43H100L123 30H112L134 10 156 30H145L168 43H154L177 55H162V75L200 54V100H0",
  "M0 31H23V52H45V36H63V65H99V33H121V18L143 4V64H161V22H180V40H200V100H0",
  "M0 27L30 49 48 18 67 34 78 58H89Q120 21 151 58H165L187 27 200 22V100H0",
  "M0 23L26 32 40 76H53V59L95 43V63H113V25H159V73L200 42V100H0",
  "M0 42H23V62H37V37H59V62H69V25H80V13H87V25H93V69H111V51H134V73H169V55H200V100H0",
];
const landscape: Record<string, number> = { ascent: 0, bind: 1, haven: 2, split: 3, lotus: 4, icebox: 5, sunset: 6, pearl: 3, corrode: 1, abyss: 5, breeze: 6, summit: 5, fracture: 4 };

export function Landscape({ map, assets }: { map: string; assets: PrepAssets | null }) {
  const i = landscape[map] ?? 0;
  return <span className="cc-art" data-land={i} data-map={map} aria-hidden="true">
    <MapArt key={map} map={map} assets={assets} className="" fallback={
      <svg viewBox="0 0 200 100" preserveAspectRatio="xMidYMid slice">
        <circle cx={i % 2 ? 58 : 139} cy="36" r="23" fill="var(--cc-sun)" />
        <path fill="var(--page)" opacity=".48" d="M0 20H35L50 24H0M110 29H160L151 25H122ZM48 40H91L78 37H60Z" />
        <path fill="var(--cc-ridge)" opacity=".45" d="M0 56L55 22 80 56 120 31 149 55 200 25V100H0" />
        <path fill="var(--cc-ridge)" d={peaks[i]} />
        <path fill="var(--cc-sun)" d="M7 57H21V61H7ZM38 71H55V74H38ZM116 58H144V62H116ZM72 51H87V54H72ZM163 79H191V82H163Z" />
        <path fill="var(--plan)" opacity=".7" d="M0 35L24 49V74H58V82L108 90 151 73 174 68V43L200 30V100H0" />
        {map === "pearl" && <path fill="var(--cc-ice)" d="M10 89Q44 30 100 30T190 89H175Q150 42 100 42T25 89Z" />}
        <path fill="none" stroke="var(--plan)" d={i % 2 ? "M90 0Q140 55 210 19M90 0Q140 45 210 20" : "M0 10Q54 62 119 2M0 12Q70 64 119 2"} />
      </svg>
    } />
  </span>;
}

export function Turns({ view }: { view: Simulation }) {
  return <ol className="cc-turns" aria-label="Riot veto order">
    {view.turns.map((t, i) => <li key={i} aria-current={view.current === i ? "step" : undefined}>
      <span>{i + 1} &nbsp; {i === 6 ? "Decider" : (t.team === "us" ? "Our " : "Their ") + t.action.toLowerCase()}</span>
      <b>{t.map ? mapName(t.map) : view.current === i ? "Choosing…" : "—"}</b>
    </li>)}
  </ol>;
}

export function SetStrip({ view, plan, change }: { view: Simulation; plan: Plan; change?: (p: Plan) => void }) {
  return <div className="cc-sets" data-sets={view.sets.length}>{view.sets.map((s, i) => {
    const content = <><span>Set {i + 1}</span><b>{s.map ? mapName(s.map) : !s.picker ? "Decider" : s.picker === "us" ? "Our pick" : "Their pick"}</b>
      <span>{s.ours ? "We start " + s.ours : s.map ? "Side pending" : "Open"}</span></>;
    return change ? <button key={i} aria-pressed={plan.set === i} onClick={() => change({ ...plan, set: i })}>{content}</button>
      : <div key={i}>{content}</div>;
  })}</div>;
}

interface Source {
  prep: MatchPrep;
  record: ScreenRecord | null;
  pending: boolean;
  assets: PrepAssets | null;
}
function SideStats({ prep, map, record, pending, team }: Omit<Source, "assets"> & { map: string; team: Team }) {
  const rate = record?.[team].rate(map);
  const counts = vetoCounts(prep, map, team);
  return <span className="cc-rate" data-team={team}>
    <span><b>{team === "us" ? "Us" : "Them"}</b>
      {rate ? <><strong>{rate.pct}%</strong><span>· {rate.games} G</span></> : <small>{record?.[team].missing(map) ?? (pending ? "Loading…" : "Unavailable")}</small>}
    </span>
    {rate ? <Track rate={rate} /> : <span className="cc-empty" />}
    {counts ? <span><span>Pick <b>{counts.picked}/{counts.vetoes_seen}</b></span><span>Ban <b>{counts.banned}/{counts.vetoes_seen}</b></span></span>
      : <span>No veto data</span>}
  </span>;
}

export function Cards({ prep, record, pending, assets, view, open, selected, select, href }: Source & {
  view: Simulation | null;
  open: string | null;
  selected: string | null;
  select: (map: string) => void;
  href: (map: string | null) => string;
}) {
  return <ul className="cc-deck">{prep.maps.map(({ map }) => {
    const used = view?.turns.find((t) => t.map === map);
    const can = view && !used && view.waiting === -1 && !view.done && !open;
    const show = open === map;
    const chosen = selected === map;
    const body = <><Landscape map={map} assets={assets} />
      <span className="cc-name">{mapName(map)} <small>{chosen ? "✓" : used?.action}</small></span>
      <SideStats map={map} team="them" record={record} pending={pending} prep={prep} />
      <SideStats map={map} team="us" record={record} pending={pending} prep={prep} /></>;
    const link = href(show ? null : map);
    return <li key={map} data-used={!!used} data-selected={chosen || show}>
      {can ? <button className="cc-face" aria-label={"Select " + mapName(map)} aria-pressed={chosen} onClick={() => select(map)}>{body}</button>
        : <Go className="vcard cc-face" href={link} stay={open ? "replace" : "push"}
            aria-current={show ? "true" : undefined} aria-controls={show ? "vpanel" : undefined}>{body}</Go>}
      <Go className="cc-stats" href={link} stay={open ? "replace" : "push"} aria-label={mapName(map) + (show ? " close stats" : " stats")}
        aria-expanded={show} aria-controls={show ? "vpanel" : undefined} data-step-focus={show ? "" : undefined}>
        {show ? "Close stats" : "Stats"}</Go>
    </li>;
  })}</ul>;
}
