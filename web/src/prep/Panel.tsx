// Right panel: one thing at a time. The habits of the chosen side and time, or one open habit with its evidence
// and the coach's note (the note sits at the bottom of the panel, so Approve is always in view).
import { useEffect, useState } from "react";
import { title } from "../data";
import type { PrepAssets } from "./assets";
import { abilityIconOf } from "./assets";
import type { Habit, PrepData, PrepMap, Win } from "./model";
import {
  C9_PLAYERS, KIND_LABEL, abilityName, classCaveats, classWhy, habitId, mapTag, howOften, kindWords, ptDate, ptDateTime, sideWords, teamName,
  winLabel,
} from "./model";
import type { NotesState } from "./notes";
import { REVIEWER } from "./notes";
import { CopyLink } from "./PlayerPage";
import { MAX_LINE } from "./link";
import { MAX_PER_PLAYER_MAP, drillOrNull } from "../reminders/approval";

function Portrait({ agent, assets, size = 30 }: { agent: string; assets: PrepAssets | null; size?: number }) {
  const icon = assets?.agentIcon[agent];
  return icon ? <img className="portrait" src={icon} alt={title(agent)} width={size} height={size} /> : <span className="portrait portrait--none">{title(agent)[0]}</span>;
}

function HabitRow(p: { h: Habit; assets: PrepAssets | null; notes: NotesState; hover: boolean; setHover: (id: string | null) => void; onOpen: () => void }) {
  const { h } = p;
  const id = habitId(h);
  const to = p.notes.live(id) ? p.notes.book[id].forPlayer : null;
  return (
    <li>
      <button
        className={`hr hr--${h.kind}${p.hover ? " on" : ""}`}
        onClick={p.onOpen}
        onPointerEnter={() => p.setHover(id)}
        onPointerLeave={() => p.setHover(null)}
        onFocus={() => p.setHover(id)}
        onBlur={() => p.setHover(null)}
      >
        <Portrait agent={h.agent} assets={p.assets} />
        <span className="hr__main">
          <span className="hr__who">
            <b>{h.player.name}</b> · {abilityName(h.ability.name)} <span className="muted">at {h.area}</span>
          </span>
          <span className="hr__kind">
            <span className={`kind kind--${h.kind}`}>{KIND_LABEL[h.kind]}</span> {kindWords(h)}
          </span>
        </span>
        <span className="hr__n">
          <b>{h.rounds_seen}</b>
          <span className="muted"> of {h.eligible_rounds}</span>
          <span className="hr__games">{h.games} games</span>
          {to ? <span className="hr__to">✓ {to}</span> : null}
        </span>
      </button>
    </li>
  );
}

export interface PanelProps {
  d: PrepData;
  m: PrepMap;
  side: "attack" | "defense";
  win: Win;
  list: Habit[];
  open: Habit | null;
  setOpen: (id: string | null) => void;
  hoverId: string | null;
  setHover: (id: string | null) => void;
  showCommon: boolean;
  setShowCommon: (v: boolean) => void;
  notes: NotesState;
  assets: PrepAssets | null;
  emptyWhy: string | null;
}

export function Panel(p: PanelProps) {
  if (p.open) return <Detail {...p} h={p.open} />;
  const main = p.list.filter((h) => h.kind !== "common");
  const common = p.list.filter((h) => h.kind === "common");
  const them = p.d.prep.teams.them.name;
  const row = (h: Habit) => (
    <HabitRow key={habitId(h)} h={h} assets={p.assets} notes={p.notes} hover={p.hoverId === habitId(h)} setHover={p.setHover} onOpen={() => p.setOpen(habitId(h))} />
  );
  return (
    <aside className="panel" aria-label="Habits">
      <section className="why">
        <h2>
          {title(p.m.map)} <span className={`cls cls--${mapTag(p.m, p.d).cls}`}>{mapTag(p.m, p.d).label}</span>
        </h2>
        <p>{classWhy(p.m, p.d)}</p>
        {classCaveats(p.m, p.d).map((c) => (
          <p key={c} className="muted small">
            {c}
          </p>
        ))}
      </section>
      {p.emptyWhy ? null /* the map itself says why, in one sentence */ : (
        <section className="habits">
          <h3 className="panel__h">
            {sideWords(p.side, them)} · {winLabel(p.win, p.d)} <span className="muted">{p.list.length}</span>
          </h3>
          {p.list.length === 0 ? <p className="muted small">Nothing here for this side and time. Try the other switch above the map.</p> : null}
          {main.length || !common.length ? <ul className="hl">{main.map(row)}</ul> : null}
          {common.length && !main.length ? (
            <>
              <p className="muted small">Only common habits here: most players on that agent do it.</p>
              <ul className="hl hl--quiet">{common.map(row)}</ul>
            </>
          ) : common.length ? (
            <>
              <button className="fold" onClick={() => p.setShowCommon(!p.showCommon)} aria-expanded={p.showCommon}>
                {p.showCommon ? "Hide" : "Show"} {common.length} common {common.length === 1 ? "habit" : "habits"}
                <span className="muted"> · most players on that agent do it</span>
              </button>
              {p.showCommon ? <ul className="hl hl--quiet">{common.map(row)}</ul> : null}
            </>
          ) : null}
        </section>
      )}
    </aside>
  );
}

function Detail(p: PanelProps & { h: Habit }) {
  const { h, d } = p;
  const id = habitId(h);
  const them = d.prep.teams.them.name;
  const ab = abilityIconOf(p.assets, h.agent, h.ability.name);
  return (
    <aside className="panel panel--detail" aria-label="Habit evidence">
      <div className="dt__scroll">
        <button className="linklike dt__back" onClick={() => p.setOpen(null)}>
          ← All habits <span className="muted">(Esc)</span>
        </button>
        <header className="dt__head">
          <Portrait agent={h.agent} assets={p.assets} size={40} />
          <div>
            <h2>
              {h.player.name} · {abilityName(h.ability.name)} {ab ? <img className="dt__ab" src={ab} alt="" /> : null}
            </h2>
            <p className="muted small">
              {title(h.agent)} on {title(h.map)} · {sideWords(h.side, them)} · {winLabel(p.win, d)} · stood at {h.area}
            </p>
          </div>
        </header>
        <dl className="dt__facts">
          <div>
            <dt>How often</dt>
            <dd>{howOften(h)}</dd>
          </div>
          <div>
            <dt>Last seen</dt>
            <dd>{ptDate(h.last_seen)}</dd>
          </div>
          <div className="dt__wide">
            <dt>How particular</dt>
            <dd>
              <span className={`kind kind--${h.kind}`}>{KIND_LABEL[h.kind]}</span> {kindWords(h)}
            </dd>
          </div>
        </dl>
        <h3 className="panel__h">Find it in the recordings</h3>
        <table className="ev">
          <thead>
            <tr>
              <th>Played (PT)</th>
              <th>Opponent</th>
              <th>Map</th>
              <th>Rounds</th>
            </tr>
          </thead>
          <tbody>
            {h.evidence.map((e) => (
              <tr key={`${e.date}-${e.game_number}`}>
                <td className="nowrap">{ptDateTime(e.date)}</td>
                <td>{teamName(e.opponent)}</td>
                <td className="nowrap">{e.game_number}</td>
                <td>
                  <b className="rounds">{e.rounds.join(", ")}</b>{" "}
                  <span className="muted nowrap">
                    · {e.rounds.length} of {e.eligible_rounds}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Approval key={id} d={p.d} h={h} notes={p.notes} />
    </aside>
  );
}

function Approval({ d, h, notes }: { d: PrepData; h: Habit; notes: NotesState }) {
  const id = habitId(h);
  const note = notes.book[id];
  const [text, setText] = useState(note?.reminderText ?? "");
  const [player, setPlayer] = useState(note?.forPlayer ?? "");
  const [drill, setDrill] = useState(note?.scrimDrill ?? "");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setErr(null), [text, player, drill]);
  const live = notes.live(id);
  const dirty = !!note && (text !== note.reminderText || player !== note.forPlayer || drillOrNull(drill) !== note.scrimDrill);
  // An edit takes the approval back at once: the player no longer sees the old line.
  const change = (f: () => void) => {
    if (live) notes.withdraw(id);
    f();
  };
  const status = live ? `Approved for ${note.forPlayer}` : note?.approvedAt === null && dirty ? "Changed: not sent" : note ? "Not sent" : "Not reviewed";
  return (
    <form
      className="ap"
      onSubmit={(e) => {
        e.preventDefault();
        setErr(notes.approveFor(h, text, player, drillOrNull(drill)));
      }}
    >
      <div className="ap__head">
        <h3>Coach's note</h3>
        <span className={`st${live ? " st--live" : ""}`}>{status}</span>
      </div>
      <label className="ap__field">
        <span className="small muted">
          One line for the player{notes.isExample(id) && !dirty ? <span className="ex">Example text</span> : null}
        </span>
        <textarea rows={2} value={text} maxLength={MAX_LINE} placeholder="What to expect, and what to do about it" onChange={(e) => change(() => setText(e.target.value))} />
      </label>
      <label className="ap__field">
        <span className="small muted">
          Drill for the next scrim (optional){notes.isExample(id) && !dirty && note?.scrimDrill ? <span className="ex">Example text</span> : null}
        </span>
        <textarea rows={drill ? 2 : 1} value={drill} maxLength={MAX_LINE} placeholder="One practice task" onChange={(e) => change(() => setDrill(e.target.value))} />
      </label>
      <div className="ap__row">
        <label className="small muted">
          For{" "}
          <select value={player} onChange={(e) => change(() => setPlayer(e.target.value))}>
            <option value="">Cloud9 player…</option>
            {C9_PLAYERS.map((pl) => (
              <option key={pl} value={pl}>
                {pl} ({notes.remindersFor(pl, h.map).length} of {MAX_PER_PLAYER_MAP} on {title(h.map)})
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="primary">
          {live ? "Approve again" : "Approve"}
        </button>
        {live ? (
          <>
            <button type="button" className="ghost ghost--inline" onClick={() => notes.withdraw(id)}>
              Withdraw
            </button>
            {!err ? <CopyLink d={d} notes={notes} player={note.forPlayer} compact /> : null}
          </>
        ) : null}
      </div>
      {err ? (
        <p className="ap__err" role="alert">
          ⚠ {err}
        </p>
      ) : notes.numbersChanged(id) ? (
        <p className="ap__err" role="status">
          The numbers changed since you approved this. Check them and approve again.
        </p>
      ) : live ? null : (
        <p className="small muted">A player sees a line only after you approve it and send their link. Changing the line, the drill or the player takes the approval back. Approving as {REVIEWER}.</p>
      )}
    </form>
  );
}
