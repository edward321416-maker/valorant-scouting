// What one Cloud9 player sees: map first, then at most three approved lines. Built only from playerView output.
import { title } from "../data";
import type { PrepAssets } from "./assets";
import { SpotMap } from "./MapView";
import type { PrepData } from "./model";
import { WINDOW_SETUP, abilityName, earlyLabel, mapName } from "./model";
import type { NotesState } from "./notes";

export function PlayerPage(p: { d: PrepData; notes: NotesState; assets: PrepAssets | null; player: string; map: string; setMap: (m: string) => void; onBack: () => void }) {
  const { d, notes, player, map } = p;
  const them = d.prep.teams.them.name;
  const all = notes.remindersFor(player);
  const maps = [...new Set([map, ...all.map((r) => r.map)])];
  const rs = notes.remindersFor(player, map);
  const when = (side: string, w: number | null) =>
    `${side === "attack" ? `You defend, ${them} attack` : `You attack, ${them} defend`}${w === null ? "" : ` · ${w === WINDOW_SETUP ? "before the round" : earlyLabel(d).toLowerCase()}`}`;
  return (
    <main className="pp">
      <div className="pp__top">
        <button className="linklike pp__back" onClick={p.onBack}>
          ← Coach view
        </button>
        <span className="muted small">
          vs {them} · {d.cands.context.stage}
        </span>
      </div>
      <h1 className="pp__name">
        {player} <span className="muted">on {mapName(map)}</span>
      </h1>
      {maps.length > 1 ? (
        <nav className="tabs pp__tabs" aria-label="Map">
          {maps.map((m) => (
            <button key={m} className={m === map ? "tab on" : "tab"} onClick={() => p.setMap(m)}>
              {title(m)} <span className="muted">{notes.remindersFor(player, m).length}</span>
            </button>
          ))}
        </nav>
      ) : null}
      <div className="pp__body">
        <SpotMap map={map} assets={p.assets} spots={rs.flatMap((r, i) => (r.spot ? [{ n: i + 1, u: r.spot.u, v: r.spot.v, side: r.side }] : []))} />
        {rs.length === 0 ? (
          <p className="muted">No approved reminders for {mapName(map)} yet.</p>
        ) : (
          <ol className="pp__list">
            {rs.map((r, i) => (
              <li key={r.id} className={`pp__item pp__item--${r.side}`}>
                <span className="pp__n">{i + 1}</span>
                <div>
                  <p className="pp__when">{when(r.side, r.windowIndex)}</p>
                  <p className="pp__text">{r.text}</p>
                  <p className="pp__whose">
                    {r.opponentPlayer}
                    {r.agent ? ` (${title(r.agent)})` : ""}, {abilityName(r.ability)}
                    {r.area ? ` at ${r.area}` : ""}
                    {notes.isExample(r.id) ? <span className="ex">Example text</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </main>
  );
}
