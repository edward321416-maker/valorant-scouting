// Right panel: one thing at a time. The habits of the chosen side and time, or one open habit with its evidence
// and the coach's note (the note sits at the bottom of the panel, so Approve is always in view).
import { useEffect, useState, type KeyboardEvent } from "react";
import { title } from "../data";
import type { PrepAssets } from "./assets";
import { abilityIconOf } from "./assets";
import type { Habit, PrepData, PrepMap, Win } from "./model";
import {
  C9_PLAYERS, KIND_LABEL, abilityName, classCaveats, classWhy, habitId, mapTag, howOften, kindWords, otherTeamWords, ptDate, ptDateTime, sideWords,
  winLabel,
} from "./model";
import type { NotesState } from "./notes";
import { REVIEWER } from "./notes";
import { CopyLink } from "./PlayerPage";
import { MAX_LINE } from "./link";
import { MAX_PER_PLAYER_MAP, drillOrNull, sameScene, type NoteScene } from "../reminders/approval";
import { watchTime, type Scene } from "./scenes";
import { sceneWords } from "./SceneViewer";
import { areaLetter, spikeWords, stepsBack, type StartGroup } from "./starts";

/** Who else was at the habit's site when its rounds started. Absent when the page has no round starts for this habit. */
export interface TeamUi {
  groups: StartGroup[];
  /** Key of the selected group. */
  sel: string;
  pick: (key: string) => void;
  /** The group a round is in, or null when the round has no start. */
  of: (series: string, game: number, round: number) => StartGroup | null;
  attack: boolean;
  /** Evidence rounds in no group: no start entry for them. */
  missing: number;
}

/** What the habit panel needs to offer the recordings. Absent when the page has no scene file. */
export interface ScenesUi {
  of: (h: Habit) => Scene[];
  /** The match has its rounds in the scene file, so a recording can be linked. */
  linkable: (series: string) => boolean;
  hasRecording: (series: string) => boolean;
  /** Index (among the scenes with a clip) of the one playing, for this habit. */
  playing: (id: string) => number | null;
  watch: (h: Habit, at: number, auto: boolean) => void;
  addRecording: (series: string) => void;
  chosen: (id: string) => NoteScene | null;
  choose: (h: Habit, s: NoteScene | null) => void;
}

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
  scenes: ScenesUi | null;
  team: TeamUi | null;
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
    <aside className="panel" aria-label="Habits" data-scroll>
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
            {sideWords(p.side, them)} · {winLabel(p.win)} <span className="muted">{p.list.length}</span>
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
      <div className="dt__scroll" data-scroll>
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
              {title(h.agent)} on {title(h.map)} · {sideWords(h.side, them)} · {winLabel(p.win)} · stood at {h.area}
            </p>
          </div>
        </header>
        <dl className="dt__facts">
          <div>
            <dt>How often</dt>
            <dd>{howOften(h)}</dd>
          </div>
          {otherTeamWords(h) ? (
            <div className="dt__wide">
              <dt>Other team</dt>
              <dd>{otherTeamWords(h)}</dd>
            </div>
          ) : null}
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
          {p.team ? <Team h={h} t={p.team} /> : null}
        </dl>
        <h3 className="panel__h">Find it in the recordings</h3>
        <Watch h={h} ui={p.scenes} />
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
            {h.evidence.map((e, k) => (
              <tr key={`${e.date}-${e.game_number}`}>
                <td className="nowrap">{ptDateTime(e.date)}</td>
                <td>
                  {e.opponent}
                  {e.team ? <span className="muted small"> · played for {e.team.name ?? "another team"}</span> : null}
                </td>
                <td className="nowrap">{e.game_number}</td>
                <td>
                  {p.scenes ? <Rounds h={h} e={e} ui={p.scenes} team={p.team} /> : <PlainRounds e={e} team={p.team} />}{" "}
                  <span className="muted nowrap">
                    · {e.rounds.length} of {e.eligible_rounds}
                  </span>
                  {p.scenes && p.scenes.linkable(e.series_id) && h.evidence.findIndex((x) => x.series_id === e.series_id) === k ? (
                    <button
                      type="button"
                      className="linklike ev__rec"
                      onClick={() => p.scenes!.addRecording(e.series_id)}
                      title={p.scenes.hasRecording(e.series_id) ? "Change the recording of this match" : "Link the recording of this match"}
                    >
                      {p.scenes.hasRecording(e.series_id) ? "Change" : "+ Add a recording"}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Approval key={id} d={p.d} h={h} notes={p.notes} scene={p.scenes?.chosen(id) ?? null} setScene={(s) => p.scenes?.choose(h, s)} />
    </aside>
  );
}

/** "▶ Watch 15 rounds · 3 min": every round of this habit that has a recording, one after another. */
function Watch({ h, ui }: { h: Habit; ui: ScenesUi | null }) {
  if (!ui) return null;
  const all = ui.of(h);
  const n = all.filter((s) => s.clip).length;
  if (!all.length) return null;
  if (!n) return <p className="small muted">No recording of these matches is linked yet. Add one in the table below.</p>;
  return (
    <button type="button" className="watch" onClick={() => ui.watch(h, 0, true)}>
      <i aria-hidden>▶</i> Watch {n} {n === 1 ? "round" : "rounds"} · {watchTime(n)}
    </button>
  );
}

/** Was the team there? The rounds in groups by how many teammates stood at the habit's site; on attack, where the spike went. */
function Team({ h, t }: { h: Habit; t: TeamUi }) {
  const g = t.groups.find((x) => x.key === t.sel) ?? t.groups[0];
  const letter = areaLetter(h.area);
  const heading = h.side === "attack" ? "Was the team there?" : letter ? `Who else was at ${letter}?` : "Who else was there?";
  const n = (k: number) => `${k} ${k === 1 ? "round" : "rounds"}`;
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const i = ((from >= 0 ? from : t.groups.indexOf(g)) + d + t.groups.length) % t.groups.length;
    t.pick(t.groups[i].key);
    buttons[i]?.focus();
  };
  const spike = t.attack ? spikeWords(g.rounds) : "";
  return (
    <div className="dt__wide dt__team">
      <dt id="team-h">{heading}</dt>
      <dd>
        {t.groups.length > 1 ? (
          <div className="segmented team" role="radiogroup" aria-labelledby="team-h" onKeyDown={move}>
            {t.groups.map((x) => (
              <button
                key={x.key}
                type="button"
                role="radio"
                aria-checked={x.key === g.key}
                aria-label={`${x.label}: ${n(x.rounds.length)}`}
                className={x.key === g.key ? "on" : ""}
                onClick={() => t.pick(x.key)}
              >
                {x.label} <span className="muted">{x.rounds.length}</span>
              </button>
            ))}
          </div>
        ) : g.key === "all" ? (
          <p className="team__one">The map shows the other four in all {n(g.rounds.length)}.</p>
        ) : (
          <p className="team__one">
            {g.words[0].toUpperCase() + g.words.slice(1)} in all {n(g.rounds.length)}
          </p>
        )}
        {t.missing ? <p className="team__miss small muted">{n(t.missing)} without positions.</p> : null}
        {spike ? (
          <p className="team__spike">
            Spike after:{" "}
            {spike.split(" · ").map((part, k) => (
              <span key={part}>
                {k ? " · " : ""}
                {/^[ABC] /.test(part) ? <b>{part}</b> : part}
              </span>
            ))}
          </p>
        ) : null}
      </dd>
    </div>
  );
}

/** The round numbers as text (no scene file). With round starts, rounds outside the selected group step back; the text stays "4, 7, 9". */
function PlainRounds({ e, team }: { e: Habit["evidence"][number]; team: TeamUi | null }) {
  if (!team) return <b className="rounds">{e.rounds.join(", ")}</b>;
  return (
    <b className="rounds">
      {e.rounds.map((n, k) => (
        <span key={n} className={stepsBack(team.groups, team.sel, e.series_id, e.game_number, n) ? "rounds__out" : undefined}>
          {k ? ", " : ""}
          {n}
        </span>
      ))}
    </b>
  );
}

/** Each round is a button that plays it; a round without a recording is dashed and says why. Rounds outside the selected group step back. */
function Rounds({ h, e, ui, team }: { h: Habit; e: Habit["evidence"][number]; ui: ScenesUi; team: TeamUi | null }) {
  const all = ui.of(h);
  const playable = all.filter((s) => s.clip);
  const on = ui.playing(habitId(h));
  return (
    <span className="rds">
      {e.rounds.map((n) => {
        const s = all.find((x) => x.series === e.series_id && x.game === e.game_number && x.round === n);
        const at = s?.clip ? playable.indexOf(s) : -1;
        const g = team?.of(e.series_id, e.game_number, n) ?? null;
        const out = team && stepsBack(team.groups, team.sel, e.series_id, e.game_number, n) ? " rd--out" : "";
        const with_ = g?.words ? `, ${g.words}` : "";
        if (at < 0) {
          const why = !s ? "This round was not found in the match data" : "No recording of this match yet";
          return (
            <span key={n} className={`rd rd--none${out}`} title={why} aria-label={`Round ${n}${with_}: ${why.toLowerCase()}`}>
              {n}
            </span>
          );
        }
        return (
          <button key={n} type="button" className={`rd${on === at ? " on" : ""}${out}`} onClick={() => ui.watch(h, at, false)} aria-label={`Watch round ${n}${with_}`}>
            {n}
          </button>
        );
      })}
    </span>
  );
}

function Approval({ d, h, notes, scene, setScene }: { d: PrepData; h: Habit; notes: NotesState; scene: NoteScene | null; setScene: (s: NoteScene | null) => void }) {
  const id = habitId(h);
  const note = notes.book[id];
  const [text, setText] = useState(note?.reminderText ?? "");
  const [player, setPlayer] = useState(note?.forPlayer ?? "");
  const [drill, setDrill] = useState(note?.scrimDrill ?? "");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setErr(null), [text, player, drill]);
  const live = notes.live(id);
  const dirty = !!note && (text !== note.reminderText || player !== note.forPlayer || drillOrNull(drill) !== note.scrimDrill || !sameScene(scene, note.scene));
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
        setErr(notes.approveFor(h, text, player, drillOrNull(drill), scene));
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
        <textarea rows={text.length > 80 ? 3 : 2} value={text} maxLength={MAX_LINE} placeholder="What to expect, and what to do about it" onChange={(e) => change(() => setText(e.target.value))} />
      </label>
      <label className="ap__field">
        <span className="small muted">
          Drill for the next scrim (optional){notes.isExample(id) && !dirty && note?.scrimDrill ? <span className="ex">Example text</span> : null}
        </span>
        <textarea rows={drill ? 2 : 1} value={drill} maxLength={MAX_LINE} placeholder="One practice task" onChange={(e) => change(() => setDrill(e.target.value))} />
      </label>
      {scene ? (
        <p className="ap__scene small">
          <span className="muted">Scene for the player:</span> {sceneWords(scene)}{" "}
          <button type="button" className="linklike" onClick={() => setScene(null)}>
            Remove
          </button>
        </p>
      ) : null}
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
      ) : notes.sceneMoved(id) ? (
        <p className="ap__err" role="status">
          The recording changed since you approved this, so the scene moved. Check it and approve again.
        </p>
      ) : live ? null : (
        <p className="small muted">A player sees a line only after you approve it and send their link. Changing the line, the drill, the scene or the player takes the approval back. Approving as {REVIEWER}.</p>
      )}
    </form>
  );
}
