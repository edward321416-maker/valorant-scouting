// Match prep, step 2: which map? Every map of the pool as a picture, in the order of the plan. And, on a map's page,
// the same maps as a strip on top, so the coach can move between maps without going back. Every card is a real link.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PrepAssets } from "./assets";
import type { PrepData, PrepMap } from "./model";
import { fileUrl, isThin, leftOutNote, mapName, pctOf } from "./model";
import { inPage } from "./nav";
import { pickLine, planOrder } from "./plan";

const habitWords = (n: number) => (n ? `${n} ${n === 1 ? "habit" : "habits"}` : "no habits");
const habitsOn = (d: PrepData, map: string) => d.cands.candidates.filter((h) => h.map === map).length;

function Bar({ who, t, tone }: { who: string; t: PrepMap["us"]; tone: string }) {
  return (
    <span className="mapc__bar" title={`${who}: ${t.rounds_won} of ${t.rounds_played} rounds won on ${t.maps} ${t.maps === 1 ? "map" : "maps"}`}>
      <span className="mapc__who">{who}</span>
      <span className="rr__track" aria-hidden>
        {t.round_rate !== null ? <span className={`rr__fill rr__fill--${tone}`} style={{ width: `${t.round_rate * 100}%` }} /> : null}
      </span>
      <strong>{pctOf(t.round_rate)}</strong>
      <span className="mapc__n">
        {t.maps} {t.maps === 1 ? "map" : "maps"}
      </span>
    </span>
  );
}

/** The map's picture: the small copy next to the data (prep-data/art), else the game's full picture, else none. */
function MapArt({ map, assets, className }: { map: string; assets: PrepAssets | null; className: string }) {
  const [tries, setTries] = useState(0);
  const src = tries === 0 ? fileUrl(`art/${map}.webp`) : tries === 1 ? (assets?.maps[map]?.splash ?? null) : null;
  if (!src) return null;
  return <img className={className} src={src} alt="" loading="lazy" decoding="async" onError={() => setTries(tries + 1)} />;
}

export function MapGrid({
  d,
  hrefOf,
  onOpen,
  allHref,
  onAll,
  assets,
  lineup,
}: {
  d: PrepData;
  hrefOf: (map: string) => string;
  onOpen: (map: string) => void;
  allHref: string;
  onAll: () => void;
  assets: PrepAssets | null;
  /** "First match of the stage. ..." when the opponent's lineup may be out of date. */
  lineup: string | null;
}) {
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const byMap = new Map(d.prep.maps.map((m) => [m.map, m]));
  const line = pickLine(d.prep);
  const left = leftOutNote(d);
  // With four maps to a row and none left over, the note takes a row of its own.
  const n = d.prep.maps.length;
  const noteRow = n % 4 === 0;
  const take = line?.take ? (
    <a className="linklike" href={hrefOf(line.take)} onClick={inPage(() => onOpen(line.take!))}>
      {mapName(line.take)}
    </a>
  ) : null;
  return (
    <main className="maps" data-scroll>
      <div className="maps__top">
        <a className="strip__all" href={allHref} onClick={inPage(onAll)}>
          ‹ All opponents
        </a>
        <h2 className="maps__h" tabIndex={-1} data-step-heading>
          Choose a map
        </h2>
        {lineup ? (
          <p className="maps__warn" role="note">
            {lineup}
          </p>
        ) : null}
      </div>
      <div
        className={`maps__grid${noteRow ? " maps__grid--noterow" : ""}`}
        style={noteRow ? ({ "--rows4": n / 4, "--rows2": n / 2 } as CSSProperties) : undefined}
      >
        {planOrder(d.prep).map(({ map, cls, tag, bothBan }) => {
          const m = byMap.get(map)!;
          const v = m.veto_this_stage;
          const habits = habitsOn(d, map);
          return (
            <a key={map} className={`mapc mapc--${cls}${habits ? "" : " mapc--quiet"}`} href={hrefOf(map)} onClick={inPage(() => onOpen(map))}>
              <MapArt map={map} assets={assets} className="mapc__img" />
              <span className="mapc__top">
                <span className={`mapc__tag mapc__tag--${cls}`}>{tag}</span>
                {isThin(m) ? <span className="mapc__thin">thin</span> : null}
                {bothBan ? <span className="mapc__thin">both often ban</span> : null}
              </span>
              <span className="mapc__body">
                <span className="mapc__row">
                  <b className="mapc__name">{mapName(map)}</b>
                  <span className="mapc__habits">{habitWords(habits)}</span>
                </span>
                <Bar who={us} t={m.us} tone="us" />
                <Bar who={them} t={m.them} tone="them" />
                <span className="mapc__ban">
                  {v.them.vetoes_seen + v.us.vetoes_seen === 0
                    ? "No vetoes counted this stage"
                    : `${them} banned it ${v.them.banned} of ${v.them.vetoes_seen}, ${us} ${v.us.banned} of ${v.us.vetoes_seen}`}
                </span>
              </span>
            </a>
          );
        })}
        <aside className={`maps__note${noteRow ? " maps__note--row" : ""}`}>
          {line ? (
            line.pick ? (
              <p className="maps__if">
                If {mapName(line.pick)} is banned, take {take}.
              </p>
            ) : (
              <p className="maps__if">No map stands out.{take ? <> If you need one, take {take}.</> : null}</p>
            )
          ) : null}
          <p>
            <b>%</b> is the share of rounds won on earlier maps. <b>Banned</b> counts this stage's vetoes. <b>Thin</b>: few maps to judge from.
          </p>
          <p>
            {d.prep.pool.status === "known"
              ? `${d.prep.pool.maps.length} maps, from the latest complete map veto of ${d.prep.pool.stage} before this match, by any two teams of the league.`
              : `No complete map veto of ${d.prep.pool.stage} before this match, so there is no plan. These are the maps either team played.`}
            {left ? ` ${left}` : null}
          </p>
        </aside>
      </div>
    </main>
  );
}

export function MapStrip({
  d,
  assets,
  map,
  hrefOf,
  onOpen,
  allHref,
  onAll,
}: {
  d: PrepData;
  assets: PrepAssets | null;
  map: string;
  hrefOf: (map: string) => string;
  onOpen: (map: string) => void;
  allHref: string;
  onAll: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the strip scrolls sideways: keep the open map in sight.
  useEffect(() => {
    const el = nav.current;
    const on = el?.querySelector("[aria-current]");
    if (!el || !on) return;
    const a = el.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    el.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  }, [map]);
  return (
    <nav className="strip" aria-label="Maps" ref={nav}>
      <a className="strip__all" href={allHref} onClick={inPage(onAll)}>
        ‹ All maps
      </a>
      {planOrder(d.prep).map(({ map: m, cls, tag, bothBan }) => {
        const art = assets?.maps[m]?.strip;
        const habits = habitsOn(d, m);
        return (
          <a
            key={m}
            className={`strip__m strip__m--${cls}${m === map ? " on" : ""}${habits ? "" : " strip__m--quiet"}`}
            aria-current={m === map ? "true" : undefined}
            title={`${mapName(m)}: ${tag}${bothBan ? ", both often ban" : ""}, ${habitWords(habits)}`}
            href={hrefOf(m)}
            onClick={inPage(() => onOpen(m))}
          >
            {art ? <img src={art} alt="" loading="lazy" decoding="async" /> : null}
            <span className="strip__name">{mapName(m)}</span>
            <span className="strip__n">{habits || ""}</span>
          </a>
        );
      })}
    </nav>
  );
}
