// Match prep, step 1: who is next? One card per team the scouting team met, with the game's own team art.
import { useState } from "react";
import type { MatchEntry } from "../matchLink";
import { dayOf, lineupNote } from "../matchLink";
import { inPage } from "./nav";
import { teamArt } from "./teamArt";

export function Opponents({ list, hrefOf, onOpen }: { list: MatchEntry[]; hrefOf: (m: MatchEntry) => string; onOpen: (m: MatchEntry) => void }) {
  const us = list[0].us.name;
  const scope = [...new Set(list.map((m) => `${m.league} ${m.season}`))].join(", ");
  return (
    <main className="opps" data-scroll>
      <header className="opps__head">
        <h1 tabIndex={-1} data-step-heading>
          Choose an opponent
        </h1>
        <p className="muted">
          {us}'s latest {scope} match against each team. Everything you open uses only the matches finished before it.
        </p>
      </header>
      <ol className="opps__grid">
        {list.map((m) => {
          const note = lineupNote(m);
          return (
            <li key={m.series}>
              <a className="opp" href={hrefOf(m)} onClick={inPage(() => onOpen(m))}>
                <TeamPicture id={m.them.id} name={m.them.name} />
                <span className="opp__row">
                  <b className="opp__name">{m.them.name}</b>
                  <span className="opp__day">{dayOf(m.cutoff_utc)}</span>
                </span>
                <span className="opp__facts">
                  {m.stage} · <b>{m.them.maps}</b> maps before · <b>{m.habits}</b> habits
                </span>
                {note ? <span className="opp__note">{note}</span> : null}
              </a>
            </li>
          );
        })}
      </ol>
    </main>
  );
}

/** The team's art in a fixed box; without art (or when it does not load) the box shows the team's name. */
function TeamPicture({ id, name }: { id: string; name: string }) {
  const art = teamArt(id);
  const [failed, setFailed] = useState(false);
  return (
    <span className={`opp__art${art && !failed ? "" : " opp__art--plain"}`}>
      {art && !failed ? <img src={art.wide} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span aria-hidden>{name}</span>}
    </span>
  );
}
