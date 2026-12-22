// The match sheet: one printed page (two when there are many lines) for the match coach, who may keep paper but no
// devices from agent select to the last round. Shown on screen as it will print; printing from this view prints only
// the paper. What goes on it comes from ./sheet.ts.
import { useEffect, useMemo, useState } from "react";
import { title } from "../data";
import type { Side } from "../types";
import type { PrepAssets } from "./assets";
import type { MapGroup } from "./groups";
import type { PrepData } from "./model";
import { C9_PLAYERS, abilityName, mapName, pctOf, ptDate, ptDateTime, stageLabel } from "./model";
import type { NotesState } from "./notes";
import { CARDS_PER_ROW, buildSheet, leftOutWords, placeLetters, type SheetBlock, type SheetCard, type SheetEntry } from "./sheet";
import { windowLabel } from "./windows";

const GROUP_LABEL = (g: MapGroup, us: string): string =>
  ({ pick: "Pick", practice: "Practice", ban: "Ban", our_usual_bans: `${us} usually bans`, hold: "Not enough data", no_recommendation: "Not enough data" })[g];

export function MatchSheet({ d, notes, assets }: { d: PrepData; notes: NotesState; assets: PrepAssets | null }) {
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  // Which maps stay on the paper: all maps with lines at first. Not saved: it is decided after the veto.
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const all = useMemo(
    () => buildSheet({ prep: d.prep, habits: d.cands.candidates, notes: Object.values(notes.book), teamId: d.cands.team_id, players: C9_PLAYERS, chosen: null }),
    [d, notes.book],
  );
  const chosen = useMemo(() => new Set(all.withLines.filter((m) => !dropped.has(m))), [all, dropped]);
  const s = useMemo(() => ({ ...all, blocks: all.blocks.filter((b) => chosen.has(b.map)) }), [all, chosen]);

  useEffect(() => {
    const before = document.title;
    document.title = `${us} vs ${them} match sheet`; // a saved PDF gets this name
    return () => {
      document.title = before;
    };
  }, [us, them]);

  const toggle = (m: string) => setDropped((x) => (x.has(m) ? new Set([...x].filter((y) => y !== m)) : new Set([...x, m])));
  const groupOf = (map: string) => {
    for (const g of all.groups) {
      const c = g.cards.find((x) => x.map === map);
      if (c) return `${GROUP_LABEL(g.group, us)}${c.rank ? ` ${c.rank}` : ""}`;
    }
    return "";
  };
  // Up to seven cards share one row; more (an unknown pool) wrap to further rows of seven, no narrower than that.
  const wrapCards = all.groups.reduce((n, g) => n + g.cards.length, 0) > CARDS_PER_ROW;
  const example = s.blocks.some((b) => b.entries.some((e) => notes.isExample(e.id)));

  return (
    <div className="sheet-wrap">
      <div className="sheet-tools">
        <button type="button" className="primary" onClick={() => window.print()}>
          Print
        </button>
        {all.withLines.length ? (
          <fieldset className="sheet-tools__maps">
            <legend>Maps on the sheet</legend>
            {all.withLines.map((m) => (
              <label key={m}>
                <input type="checkbox" checked={chosen.has(m)} onChange={() => toggle(m)} /> {mapName(m)}
              </label>
            ))}
          </fieldset>
        ) : null}
        <span className="small muted">Only the white page prints. Landscape, US Letter or A4.</span>
        {leftOutWords(all.leftOut, mapName) ? (
          <p className="sheet-tools__warn" role="status">
            ⚠ {leftOutWords(all.leftOut, mapName)}
          </p>
        ) : null}
      </div>

      <article className="paper" aria-label="Match sheet as it prints">
        <header className="ps__head">
          <h1>
            {us} vs {them}
          </h1>
          <p>
            <b>{stageLabel(d)}</b> · Match day {ptDate(d.prep.as_of.cutoff_utc)} (PT)
          </p>
          <p className="ps__asof">
            From matches finished before {ptDateTime(d.prep.as_of.cutoff_utc)} PT · Printed {ptDate(new Date().toISOString())}
          </p>
          {example ? <p className="ps__note">Example: the lines on this sheet were written for the demo, not by a coach.</p> : null}
        </header>

        <section className={wrapCards ? "ps__maps ps__maps--rows" : "ps__maps"} aria-label="Maps">
          {all.groups.map((g) => (
            <div key={g.group} className="ps__group" style={{ flexGrow: g.cards.length }}>
              <h2>{GROUP_LABEL(g.group, us)}</h2>
              <div className="ps__cards" style={{ gridTemplateColumns: `repeat(${wrapCards ? CARDS_PER_ROW : g.cards.length}, minmax(0, 1fr))` }}>
                {g.cards.map((c) => (
                  <Card key={c.map} c={c} us={us} them={them} />
                ))}
              </div>
            </div>
          ))}
        </section>

        {all.withLines.length === 0 ? (
          <p className="ps__note">No approved lines yet. Approve a line for a Cloud9 player in Preparation, and it appears here under its map and side.</p>
        ) : s.blocks.length === 0 ? (
          <p className="ps__note">No map is chosen. Tick the maps that will be played under “Maps on the sheet”.</p>
        ) : null}

        {s.blocks.map((b) => (
          <Block key={b.map} b={b} them={them} label={groupOf(b.map)} assets={assets} />
        ))}

        <footer className="ps__foot">
          <p>Each number on a map, and “at” in a line, is where the {them} player stood when using the ability, not where the ability landed.</p>
          <p className="ps__legal">
            Match data: GRID hackathon dataset, as of the match cutoff. Game art and map callouts: valorant-api.com. valorant-scouting isn't endorsed by
            Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games
            properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
          </p>
        </footer>
      </article>
    </div>
  );
}

function Card({ c, us, them }: { c: SheetCard; us: string; them: string }) {
  return (
    <div className="pc">
      <p className="pc__name">
        {c.rank ? <span className="pc__rank">{c.rank}</span> : null}
        {mapName(c.map)}
        {c.ifBanned ? <span className="pc__if">If banned: {mapName(c.ifBanned)}</span> : null}
      </p>
      <p>
        {us} {pctOf(c.us.round_rate)} <span className="pc__n">({c.us.maps} {c.us.maps === 1 ? "map" : "maps"})</span>
      </p>
      <p>
        {them} {pctOf(c.them.round_rate)} <span className="pc__n">({c.them.maps} {c.them.maps === 1 ? "map" : "maps"})</span>
      </p>
      <p className="pc__ban">{c.themVetoes ? `${them} banned it ${c.themBanned} of ${c.themVetoes}` : `No ${them} vetoes this stage`}</p>
    </div>
  );
}

/** The opponent's side decides the number's look: we defend = filled, we attack = outlined. Black and white only. */
const Num = ({ n, side }: { n: number | string; side: Side }) => <span className={`snum snum--${side}`}>{n}</span>;

function Column({ side, entries, them }: { side: Side; entries: SheetEntry[]; them: string }) {
  return (
    <div className={`pb__col pb__col--${side}`}>
      <h3>
        <Num n="" side={side} /> {side === "attack" ? `WE DEFEND · ${them} attacks` : `WE ATTACK · ${them} defends`}
      </h3>
      {entries.length ? (
        <ol>
          {entries.map((e) => (
            <li key={e.id} className="pe">
              <Num n={e.n} side={side} />
              <div>
                <p className="pe__line">
                  <b>{e.player}</b> {e.text}
                </p>
                <p className="pe__meta">
                  {e.opponentPlayer} ({title(e.agent)}) · {abilityName(e.ability)} · at {e.area} · {e.rounds} of {e.eligible} rounds ·{" "}
                  {(windowLabel(e.windowIndex) ?? "").toLowerCase()}
                </p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="pe__none">No approved line for this side.</p>
      )}
    </div>
  );
}

function Block({ b, them, label, assets }: { b: SheetBlock; them: string; label: string; assets: PrepAssets | null }) {
  const geo = assets?.maps[b.map];
  const pct = (x: number) => `${x * 100}%`;
  return (
    <section className="pb" aria-label={mapName(b.map)}>
      <Column side="attack" entries={b.entries.filter((e) => e.side === "attack")} them={them} />
      <div className="pb__map">
        <h2>
          {mapName(b.map)} <span>{label}</span>
        </h2>
        <div className="pb__frame">
          {geo?.minimap ? <img src={geo.minimap} alt="" /> : <span className="pb__nomap">{mapName(b.map)}</span>}
          {placeLetters(geo?.sites ?? [], b.points).map((s) => (
            <span key={s.letter} className="pb__site" style={{ left: pct(s.u), top: pct(s.v) }}>
              {s.letter}
            </span>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {b.points
              .filter((p) => Math.hypot(p.u - p.at.u, p.v - p.at.v) > 0.01)
              .map((p) => (
                <g key={p.n}>
                  <line x1={p.at.u * 100} y1={p.at.v * 100} x2={p.u * 100} y2={p.v * 100} />
                  <circle cx={p.at.u * 100} cy={p.at.v * 100} r={0.9} />
                </g>
              ))}
          </svg>
          {b.points.map((p) => (
            <span key={p.n} className="pb__pt" style={{ left: pct(p.u), top: pct(p.v) }}>
              <Num n={p.n} side={p.side} />
            </span>
          ))}
        </div>
      </div>
      <Column side="defense" entries={b.entries.filter((e) => e.side === "defense")} them={them} />
    </section>
  );
}
