// Cards, minimap and panels shared by the three directions. Written once; the views only arrange them.
import { useEffect, useState } from "react";
import type { Side } from "../types";
import type { GameAssets } from "../data";
import { title } from "../data";
import { AgentChip } from "../components/Agent";
import type { Habit, MapClass, PrepData, PrepMap } from "./model";
import {
  C9_PLAYERS, CLASS_LABEL, CLASS_ORDER, KIND_LABEL, banWords, classWhy, fmtDate, fmtShortDate, habitId, howOften, isSetup,
  isThin, kindWords, pctOf, sideWords, windowWords,
} from "./model";
import type { NotesState } from "./notes";
import { REVIEWER, statusOf } from "./notes";

// ---------------------------------------------------------------- header

export function MatchHeader({ d, right }: { d: PrepData; right?: React.ReactNode }) {
  const { prep, cands } = d;
  const cutoff = new Date(prep.as_of.cutoff_utc);
  const when = cutoff.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return (
    <section className="prep-head">
      <div>
        <p className="crumbs">{cands.context.stage} · match prep</p>
        <h1>
          {prep.teams.us.name} <span className="muted">vs</span> {prep.teams.them.name}
        </h1>
        <p className="muted">
          <strong className="cutoff">Only matches finished before this one</strong> (before {when} UTC, when map 1 started) ·{" "}
          {prep.as_of.included_series} series in {prep.as_of.scope.leagues.join(", ")} {prep.as_of.scope.season}
        </p>
      </div>
      <dl className="prep-head__teams">
        <div>
          <dt>{prep.teams.us.name}</dt>
          <dd>{prep.teams.us.total_maps_before_cutoff} maps</dd>
        </div>
        <div>
          <dt>{prep.teams.them.name}</dt>
          <dd>{prep.teams.them.total_maps_before_cutoff} maps</dd>
        </div>
        {right}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------- maps

export const classTone = (c: MapClass) => `cls cls--${c}`;

export function ClassTag({ c }: { c: MapClass }) {
  return <span className={classTone(c)}>{CLASS_LABEL[c]}</span>;
}

function RateBar(p: { who: string; rate: number | null; won: number; played: number; maps: number; tone: "us" | "them"; compact?: boolean }) {
  const { who, rate, won, played, maps, tone } = p;
  return (
    <div className="rate" title={`${who}: ${won} of ${played} rounds won on ${maps} maps`}>
      <span className="rate__who">{who}</span>
      <span className="rate__val">
        <strong>{pctOf(rate)}</strong>{" "}
        <span className={maps <= 3 ? "small rate__maps rate__maps--thin" : "small rate__maps"}>
          {p.compact ? "" : `${won}/${played} rds · `}
          {maps} {maps === 1 ? "map" : "maps"}
        </span>
      </span>
      <span className="rate__track" aria-hidden>
        {rate !== null ? <span className={`rate__fill rate__fill--${tone}`} style={{ width: `${rate * 100}%` }} /> : null}
        <span className="rate__mid" />
      </span>
    </div>
  );
}

export function MapCard({ m, d, compact, active, onOpen }: { m: PrepMap; d: PrepData; compact?: boolean; active?: boolean; onOpen?: () => void }) {
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const thin = isThin(m);
  const v = m.veto_this_stage;
  const body = (
    <>
      <div className="mapcard__top">
        <span className="mapcard__name">{title(m.map)}</span>
        <ClassTag c={m.class} />
      </div>
      <RateBar who={us} rate={m.us.round_rate} won={m.us.rounds_won} played={m.us.rounds_played} maps={m.us.maps} tone="us" compact={compact} />
      <RateBar who={them} rate={m.them.round_rate} won={m.them.rounds_won} played={m.them.rounds_played} maps={m.them.maps} tone="them" compact={compact} />
      <p className="mapcard__ban small">
        {banWords(them, v.them)}
        {compact ? null : (
          <>
            {" "}· {banWords(us, v.us)} <span className="muted">({v.stage} vetoes)</span>
          </>
        )}
      </p>
      <div className="mapcard__flags">
        {thin ? (
          <span className="flag flag--thin" title="One team has 3 maps or fewer here">
            Thin: {m.us.maps} + {m.them.maps} maps
          </span>
        ) : null}
        {m.fragile ? (
          <span className="flag" title="One more map won 13–7 or lost 7–13 would move it to another class">
            Could flip with one map
          </span>
        ) : null}
      </div>
      {compact ? null : <p className="mapcard__why small">{classWhy(m, us, them)}</p>}
    </>
  );
  const cls = `mapcard mapcard--${m.class}${thin ? " mapcard--thin" : ""}${active ? " on" : ""}${compact ? " mapcard--compact" : ""}`;
  return onOpen ? (
    <button className={cls} onClick={onOpen} aria-pressed={active}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function sortedMaps(d: PrepData, pool: string[]) {
  return [...d.prep.maps]
    .filter((m) => pool.includes(m.map))
    .sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class) || orderRank(d, a) - orderRank(d, b));
}
function orderRank(d: PrepData, m: PrepMap) {
  const o = d.prep.orders;
  const lists = [o.pick_order, o.practice_order, o.ban_order];
  for (const l of lists) {
    const i = l.findIndex((x) => x.map === m.map);
    if (i >= 0) return i;
  }
  return 9;
}

export function MapsByClass({ d, pool, active, onOpen, compact }: { d: PrepData; pool: string[]; active?: string; onOpen?: (map: string) => void; compact?: boolean }) {
  const maps = sortedMaps(d, pool);
  return (
    <div className="classes">
      {CLASS_ORDER.map((c) => {
        const ms = maps.filter((m) => m.class === c);
        if (!ms.length) return null;
        return (
          <section key={c} className={`classcol classcol--${c}`} aria-label={CLASS_LABEL[c]}>
            <h3 className="classcol__head">
              {CLASS_LABEL[c]} <span className="muted">{ms.length}</span>
            </h3>
            <div className="classcol__cards">
              {ms.map((m) => (
                <MapCard key={m.map} m={m} d={d} compact={compact} active={active === m.map} onOpen={onOpen ? () => onOpen(m.map) : undefined} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function Plan({ d, pool }: { d: PrepData; pool: string[] }) {
  const o = d.prep.orders;
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const inPool = <T extends { map: string }>(l: T[]) => l.filter((x) => pool.includes(x.map));
  const pick = inPool(o.pick_order)[0];
  const pickMap = pick ? d.prep.maps.find((m) => m.map === pick.map) : undefined;
  const names = (l: { map: string }[]) => (l.length ? l.map((x) => title(x.map)).join(" → ") : "none");
  return (
    <section className="plan" aria-label="Map plan">
      <h2>The plan</h2>
      <dl>
        <div className="plan__row plan__row--pick">
          <dt>Pick</dt>
          <dd>
            <strong>{pick ? title(pick.map) : "none"}</strong>
            {pickMap && pickMap.tags.includes("them_often_bans") ? (
              <span className="muted small"> · but {banWords(them, pickMap.veto_this_stage.them)}</span>
            ) : null}
          </dd>
        </div>
        <div className="plan__row">
          <dt>If banned</dt>
          <dd>
            <strong>{o.fallback_pick && pool.includes(o.fallback_pick.map) ? title(o.fallback_pick.map) : "none"}</strong>
          </dd>
        </div>
        <div className="plan__row plan__row--ban">
          <dt>Ban, in order</dt>
          <dd>{names(inPool(o.ban_order))}</dd>
        </div>
        <div className="plan__row plan__row--practice">
          <dt>Practise, in order</dt>
          <dd>{names(inPool(o.practice_order))}</dd>
        </div>
        <div className="plan__row">
          <dt>Both usually ban</dt>
          <dd>
            {inPool(o.likely_banned).map((x, i) => (
              <span key={x.map}>
                {i ? ", " : ""}
                {title(x.map)}{" "}
                <span className="muted small">
                  ({us} {x.us_banned}/{x.us_vetoes_seen}, {them} {x.them_banned}/{x.them_vetoes_seen})
                </span>
              </span>
            ))}
          </dd>
        </div>
        <div className="plan__row">
          <dt>We usually ban</dt>
          <dd>
            {inPool(o.our_usual_bans).map((x, i) => (
              <span key={x.map}>
                {i ? ", " : ""}
                {title(x.map)} <span className="muted small">({x.us_banned}/{x.us_vetoes_seen})</span>
              </span>
            ))}
          </dd>
        </div>
      </dl>
      <p className="muted small plan__note">Round rates from earlier maps only. No win chances: thin maps are marked on each card.</p>
    </section>
  );
}

export function PoolControl({ d, pool, setPool }: { d: PrepData; pool: string[]; setPool: (p: string[]) => void }) {
  const all = d.prep.maps.map((m) => m.map);
  const changed = pool.length !== d.prep.pool.maps.length || pool.some((m) => !d.prep.pool.maps.includes(m));
  return (
    <details className="pool">
      <summary>
        Map pool: {pool.length} maps{" "}
        <span className="muted small">{changed ? "(set by hand)" : `(${d.prep.pool.stage}, from the stage's first match)`}</span>
      </summary>
      <p className="muted small">The data only knows the pool after a stage's first match. Set it by hand when it is not known yet.</p>
      <div className="pool__maps">
        {all.map((m) => (
          <label key={m}>
            <input
              type="checkbox"
              checked={pool.includes(m)}
              onChange={(e) => setPool(e.target.checked ? [...pool, m] : pool.filter((x) => x !== m))}
            />{" "}
            {title(m)}
          </label>
        ))}
      </div>
      {changed ? <p className="small warn">Draft: classes are still those computed for the stage pool. Re-run the map rules to recompute.</p> : null}
    </details>
  );
}

// ---------------------------------------------------------------- habits

export function SideSwitch({ side, setSide, them }: { side: Side; setSide: (s: Side) => void; them: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Side">
      {(["attack", "defense"] as Side[]).map((s) => (
        <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
          <i style={{ background: s === "attack" ? "var(--atk)" : "var(--def)" }} /> {sideWords(s, them)}
        </button>
      ))}
    </div>
  );
}

/** Habit markers on the minimap. Squares = set up before the round, circles = first 20 s. Numbers match the list. */
export function Minimap(props: {
  map: string;
  habits: { h: Habit; n: string }[];
  assets: GameAssets | null;
  open?: string | null;
  onOpen?: (id: string) => void;
  big?: boolean;
}) {
  const { map, habits, assets, open, onOpen } = props;
  const img = assets?.minimap[map];
  return (
    <figure className={props.big ? "mm mm--big" : "mm"}>
      <div className="mm__frame">
        {img ? <img src={img} alt={`${title(map)} minimap`} /> : <div className="heatmap__nomap">{title(map)}</div>}
        {habits.map(({ h, n }) => {
          if (!h.spot) return null;
          const id = habitId(h);
          const cls = `mk mk--${h.kind} ${isSetup(h) ? "mk--setup" : "mk--early"}${open === id ? " on" : ""}`;
          return (
            <button
              key={id}
              className={cls}
              style={{ left: `${h.spot.u * 100}%`, top: `${h.spot.v * 100}%` }}
              onClick={() => onOpen?.(id)}
              aria-label={`${n}: ${h.player.name}, ${h.ability.name}, ${h.area}`}
              title={`${h.player.name} · ${h.ability.name} · ${h.area}`}
              data-u={h.spot.u}
              data-v={h.spot.v}
            >
              {n}
            </button>
          );
        })}
      </div>
      <figcaption className="mm__legend small">
        <span>
          <i className="lg lg--setup" /> Set up before the round
        </span>
        <span>
          <i className="lg lg--early" /> First 20 s
        </span>
        <span>
          <i className="lg lg--own" /> Their own <i className="lg lg--mixed" /> Partly <i className="lg lg--common" /> Common
        </span>
        <span className="muted">Where the player stood, not where the ability landed</span>
      </figcaption>
    </figure>
  );
}

export function numbered(hs: Habit[]): { h: Habit; n: string }[] {
  let s = 0;
  let e = 0;
  return hs.map((h) => ({ h, n: isSetup(h) ? `S${++s}` : String(++e) }));
}

export function HabitRow({ h, n, assets, open, onOpen, status, quiet }: { h: Habit; n: string; assets: GameAssets | null; open: boolean; onOpen: () => void; status: string; quiet?: boolean }) {
  return (
    <li>
      <button className={`habit${open ? " on" : ""}${quiet ? " habit--quiet" : ""}`} onClick={onOpen} aria-expanded={open}>
        <span className={`mk mk--inline mk--${h.kind} ${isSetup(h) ? "mk--setup" : "mk--early"}`} aria-hidden>
          {n}
        </span>
        <AgentChip agent={h.agent} assets={assets} compact />
        <span className="habit__main">
          <span className="habit__who">
            <strong>{h.player.name}</strong> · {h.ability.name} <span className="muted">at {h.area}</span>
          </span>
          <span className="habit__kind small">
            <span className={`kind kind--${h.kind}`}>{KIND_LABEL[h.kind]}</span> {kindWords(h)}
          </span>
        </span>
        <span className="habit__count">
          <strong>
            {h.rounds_seen}
            <span className="muted"> of {h.eligible_rounds}</span>
          </strong>
          <span className="muted small">rounds, {h.games} games</span>
          {status !== "none" ? <span className={`st st--${status}`}>{status === "approved" ? "Approved" : status === "stale" ? "Changed" : "Draft"}</span> : null}
        </span>
      </button>
    </li>
  );
}

/** The habit list for one map and side, own habits first, common ones folded. Two window groups, never mixed. */
export function HabitLists(props: {
  list: { h: Habit; n: string }[];
  assets: GameAssets | null;
  open: string | null;
  onOpen: (id: string) => void;
  notes: NotesState;
  only?: "setup" | "early";
  showCommon: boolean;
  setShowCommon: (v: boolean) => void;
  totalCommon: number;
}) {
  const { list, assets, open, onOpen, notes } = props;
  const groups = (["setup", "early"] as const).filter((g) => !props.only || props.only === g);
  const status = (h: Habit) => {
    const id = habitId(h);
    const vis = notes.remindersFor(notes.assign[id] ?? "").some((r) => r.id === id);
    return statusOf(notes.notes[id], vis);
  };
  return (
    <div className="habitlists">
      {groups.map((g) => {
        const rows = list.filter(({ h }) => (g === "setup") === isSetup(h));
        const main = rows.filter(({ h }) => h.kind !== "common");
        const common = rows.filter(({ h }) => h.kind === "common");
        return (
          <section key={g} className={`hgroup hgroup--${g}`}>
            <h3>
              <i className={`lg lg--${g}`} aria-hidden /> {g === "setup" ? "Set up before the round" : "Used in the first 20 seconds"}{" "}
              <span className="muted">{rows.length}</span>
            </h3>
            {rows.length === 0 ? <p className="muted small">Nothing repeated often enough.</p> : null}
            <ul className="habits">
              {main.map(({ h, n }) => (
                <HabitRow key={habitId(h)} h={h} n={n} assets={assets} open={open === habitId(h)} onOpen={() => onOpen(habitId(h))} status={status(h)} />
              ))}
              {props.showCommon
                ? common.map(({ h, n }) => (
                    <HabitRow key={habitId(h)} h={h} n={n} assets={assets} open={open === habitId(h)} onOpen={() => onOpen(habitId(h))} status={status(h)} quiet />
                  ))
                : null}
            </ul>
            {common.length && !props.showCommon ? <p className="muted small fold">{common.length} common here, hidden</p> : null}
          </section>
        );
      })}
      <button className="ghost ghost--inline" onClick={() => props.setShowCommon(!props.showCommon)} aria-pressed={props.showCommon}>
        {props.showCommon ? "Hide common habits" : `Show common habits (${props.totalCommon} in all)`}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- detail and approval

export function HabitDetail({ h, d, assets, notes, onClose }: { h: Habit; d: PrepData; assets: GameAssets | null; notes: NotesState; onClose?: () => void }) {
  const them = d.prep.teams.them.name;
  return (
    <section className="detail" aria-label="Habit evidence">
      <header className="detail__head">
        <AgentChip agent={h.agent} assets={assets} compact />
        <div>
          <h2>
            {h.player.name} · {h.ability.name}
          </h2>
          <p className="muted small">
            {title(h.agent)} on {title(h.map)} · {sideWords(h.side, them)} · {windowWords(h)} · stood at {h.area}
          </p>
        </div>
        {onClose ? (
          <button className="ghost ghost--inline detail__close" onClick={onClose} aria-label="Close habit">
            Close
          </button>
        ) : null}
      </header>
      <dl className="detail__facts">
        <div>
          <dt>How often</dt>
          <dd>{howOften(h)}</dd>
        </div>
        <div>
          <dt>Last seen</dt>
          <dd>{fmtDate(h.last_seen)}</dd>
        </div>
        <div className="detail__wide">
          <dt>How particular</dt>
          <dd>
            <span className={`kind kind--${h.kind}`}>{KIND_LABEL[h.kind]}</span> {kindWords(h)}
          </dd>
        </div>
      </dl>
      <h3 className="small detail__evh">Find it in the recordings</h3>
      <table className="table table--compact ev">
        <thead>
          <tr>
            <th>Date</th>
            <th>Opponent</th>
            <th>Map</th>
            <th>Rounds</th>
          </tr>
        </thead>
        <tbody>
          {h.evidence.map((e) => (
            <tr key={`${e.date}-${e.game_number}`}>
              <td className="nowrap">{fmtShortDate(e.date)}</td>
              <td>{e.opponent}</td>
              <td className="nowrap">Map {e.game_number}</td>
              <td>
                <span className="rounds">{e.rounds.join(", ")}</span>{" "}
                <span className="muted small">
                  ({e.rounds.length} of {e.eligible_rounds})
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Approval h={h} notes={notes} />
    </section>
  );
}

export function Approval({ h, notes }: { h: Habit; notes: NotesState }) {
  const id = habitId(h);
  const note = notes.notes[id];
  const [text, setText] = useState(note?.reminderText ?? "");
  const [player, setPlayer] = useState(notes.assign[id] ?? "");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setText(notes.notes[id]?.reminderText ?? "");
    setPlayer(notes.assign[id] ?? "");
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const visible = notes.remindersFor(notes.assign[id] ?? "").some((r) => r.id === id);
  const st = statusOf(note, visible);
  const dirty = !!note && (text !== note.reminderText || player !== (notes.assign[id] ?? ""));
  const isExample = notes.examples.has(id);
  return (
    <form
      className="approve"
      onSubmit={(e) => {
        e.preventDefault();
        if (!player) return setErr("Choose the Cloud9 player first.");
        setErr(notes.approveFor(h, text, player));
      }}
    >
      <div className="approve__head">
        <h3 className="small">Coach note</h3>
        <span className={`st st--${dirty ? "draft" : st}`}>
          {dirty ? "Edited: not approved" : st === "approved" ? `Approved by ${note?.approvedBy}, sent to ${notes.assign[id]}` : st === "none" ? "Not reviewed" : "Draft: not sent"}
        </span>
      </div>
      <label className="approve__field">
        <span className="small muted">
          One line for the player {isExample ? <span className="ex">Example text</span> : null}
        </span>
        <textarea rows={2} value={text} maxLength={140} placeholder="What to expect and what to do, in one line" onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="approve__row">
        <label className="small muted">
          Give to{" "}
          <select value={player} onChange={(e) => setPlayer(e.target.value)}>
            <option value="">Cloud9 player…</option>
            {C9_PLAYERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="primary">
          {st === "approved" && !dirty ? "Approve again" : "Approve and send"}
        </button>
        {st === "approved" ? (
          <button type="button" className="ghost ghost--inline" onClick={() => notes.withdraw(id)}>
            Withdraw
          </button>
        ) : null}
      </div>
      {err ? (
        <p className="error small" role="alert">
          {err}
        </p>
      ) : (
        <p className="muted small">Nothing reaches a player until you approve. Changing the line or the player takes the approval back. Approving as {REVIEWER}.</p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------- players

export function PlayerColumn({ d, notes, onOpenPlayer, map }: { d: PrepData; notes: NotesState; onOpenPlayer: (p: string) => void; map?: string }) {
  return (
    <section className="players" aria-label="Cloud9 players">
      <h2>Players</h2>
      <ul>
        {C9_PLAYERS.map((p) => {
          const rs = notes.remindersFor(p, map);
          return (
            <li key={p} className="pl">
              <div className="pl__head">
                <strong>{p}</strong>
                <span className={rs.length > 3 ? "warn small" : "muted small"}>
                  {rs.length} {rs.length === 1 ? "reminder" : "reminders"}
                  {map ? ` on ${title(map)}` : ""}
                  {rs.length > 3 ? ": only 3 show" : ""}
                </span>
              </div>
              {rs.slice(0, 3).map((r) => (
                <p key={r.id} className="pl__line small">
                  <SideDot side={r.side} /> {r.text}
                  {notes.examples.has(r.id) ? <span className="ex">Example text</span> : null}
                </p>
              ))}
              <button className="ghost ghost--inline" onClick={() => onOpenPlayer(p)}>
                Open {p}'s page
              </button>
            </li>
          );
        })}
      </ul>
      <p className="muted small">{d.prep.teams.them.name}'s side shown by colour: orange = they attack, blue = they defend.</p>
    </section>
  );
}

function SideDot({ side }: { side: Side }) {
  return <i className="sidedot" style={{ background: side === "attack" ? "var(--atk)" : "var(--def)" }} aria-label={side === "attack" ? "they attack" : "they defend"} />;
}

/** What one Cloud9 player sees: approved reminders only, at most three, for one map. */
export function PlayerPage({ d, notes, player, map, setMap, onBack }: { d: PrepData; notes: NotesState; player: string; map: string; setMap: (m: string) => void; onBack?: () => void }) {
  const them = d.prep.teams.them.name;
  const all = notes.remindersFor(player);
  const maps = [...new Set(all.map((r) => r.map))];
  if (!maps.includes(map) && maps.length) maps.unshift(map);
  const rs = notes.remindersFor(player, map).slice(0, 3);
  return (
    <main className="pp">
      {onBack ? (
        <button className="linklike pp__back" onClick={onBack}>
          ← Back to the coach view
        </button>
      ) : null}
      <p className="crumbs">vs {them} · {d.cands.context.stage}</p>
      <h1 className="pp__name">{player}</h1>
      <nav className="tabs" aria-label="Map">
        {(maps.length ? maps : [map]).map((m) => (
          <button key={m} className={m === map ? "tab on" : "tab"} onClick={() => setMap(m)}>
            {title(m)}
          </button>
        ))}
      </nav>
      {rs.length === 0 ? (
        <p className="muted">No approved reminders for {title(map)} yet.</p>
      ) : (
        <ol className="pp__list">
          {rs.map((r, i) => (
            <li key={r.id} className={`pp__item pp__item--${r.side}`}>
              <span className="pp__n">{i + 1}</span>
              <div>
                <p className="pp__when small">{r.side === "attack" ? `When you defend (${them} attack)` : `When you attack (${them} defend)`}</p>
                <p className="pp__text">{r.text}</p>
                {r.drill ? <p className="muted small">Drill: {r.drill}</p> : null}
                {notes.examples.has(r.id) ? <span className="ex">Example text</span> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small pp__foot">Approved by your coach. {all.length > 3 ? "" : ""}</p>
    </main>
  );
}

// ---------------------------------------------------------------- after the match

export function AfterMatch({ d }: { d: PrepData }) {
  const { prep, outcome, remOutcome } = d;
  const usId = prep.teams.us.team_id;
  const name = (id: string | null) => (id === usId ? prep.teams.us.name : id ? prep.teams.them.name : null);
  const pickedBy = (id: string | null) => (name(id) ? `picked by ${name(id)}` : "decider");
  const o = prep.orders;
  const ourPicks = outcome.veto.actions.filter((a) => a.team_id === usId && a.action === "pick").map((a) => a.map);
  const ourBans = outcome.veto.actions.filter((a) => a.team_id === usId && a.action === "ban").map((a) => a.map);
  const rows = remOutcome.rows.filter((r) => r.list === "candidates");
  const chance = rows.filter((r) => r.result === "appeared");
  const back = chance.filter((r) => r.in_25pct);
  const missed = chance.filter((r) => !r.in_25pct);
  const noChance = rows.filter((r) => r.result !== "appeared");
  const score = outcome.series_score;
  const firstThemBan = outcome.veto.actions.find((a) => a.action === "ban" && a.team_id !== usId)?.map;
  const played = outcome.maps.map((m) => m.map);
  const practisedPlayed = o.practice_order.map((x) => x.map).filter((m) => played.includes(m));
  const pickedAgainstAdvice = outcome.maps
    .filter((m) => ourPicks.includes(m.map) && o.ban_order.some((x) => x.map === m.map))
    .map((m) => ({ map: m.map, us: m.team1_id === usId ? m.team1_score : m.team2_score, th: m.team1_id === usId ? m.team2_score : m.team1_score }));
  // Group the misses by player, agent and map: "skuba's Killjoy setup on Haven changed (3 of 4 parts)".
  const missGroups = [...new Set(missed.map((r) => `${r.player.name}|${r.agent}|${r.map}`))].map((k) => {
    const [p, a, m] = k.split("|");
    const all = chance.filter((r) => r.player.name === p && r.agent === a && r.map === m);
    const miss = missed.filter((r) => r.player.name === p && r.agent === a && r.map === m);
    return `${p}'s ${title(a)} setup on ${title(m)} changed (${miss.length} of ${all.length} parts in under a quarter of the rounds)`;
  });
  const yn = (b: boolean) => (b ? <span className="ok">matched</span> : <span className="miss">differed</span>);
  return (
    <section className="after" aria-label="After the match">
      <header className="after__head">
        <span className="after__tag">After the match · not part of the preparation</span>
        <h2>
          What happened: {prep.teams.us.name} {score[usId]}–{score[prep.teams.them.team_id]} {prep.teams.them.name}
        </h2>
      </header>
      <div className="after__grid">
        <div>
          <h3 className="small">Our suggestion next to the veto</h3>
          <table className="table table--compact">
            <thead>
              <tr>
                <th>Step</th>
                <th>Suggested</th>
                <th>Happened</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Pick</td>
                <td>
                  {title(o.pick_order[0]?.map ?? "-")}, else {title(o.fallback_pick?.map ?? "-")}
                </td>
                <td>
                  {ourPicks.map(title).join(", ")}
                  {firstThemBan ? (
                    <span className="muted small">
                      {" "}
                      ({prep.teams.them.name} banned {title(firstThemBan)} first)
                    </span>
                  ) : null}
                </td>
                <td>{yn(ourPicks.includes(o.pick_order[0]?.map ?? ""))}</td>
              </tr>
              <tr>
                <td>Bans</td>
                <td>{o.ban_order.map((x) => title(x.map)).join(", ")}</td>
                <td>{ourBans.map(title).join(", ")}</td>
                <td>{ourBans.every((b) => o.ban_order.some((x) => x.map === b)) ? <span className="ok">both in our list</span> : yn(false)}</td>
              </tr>
              <tr>
                <td>Practice</td>
                <td>{o.practice_order.map((x) => title(x.map)).join(", ")}</td>
                <td>{practisedPlayed.length ? `${practisedPlayed.map(title).join(", ")} played` : "none played"}</td>
                <td>{practisedPlayed.length === o.practice_order.length ? <span className="ok">all played</span> : <span className="muted">{practisedPlayed.length} of {o.practice_order.length} played</span>}</td>
              </tr>
            </tbody>
          </table>
          <ul className="after__maps">
            {outcome.maps.map((m) => {
              const us = m.team1_id === usId ? m.team1_score : m.team2_score;
              const th = m.team1_id === usId ? m.team2_score : m.team1_score;
              const cls = prep.maps.find((x) => x.map === m.map)?.class;
              return (
                <li key={m.game_number}>
                  Map {m.game_number}: <strong>{title(m.map)}</strong> {us}–{th} {us > th ? "won" : "lost"}{" "}
                  {cls ? <ClassTag c={cls} /> : null}{" "}
                  <span className="muted small">{pickedBy(outcome.veto.actions.find((a) => a.map === m.map)?.team_id ?? null)}</span>
                </li>
              );
            })}
          </ul>
          {pickedAgainstAdvice.map((m) => (
            <p key={m.map} className="small warn">
              {title(m.map)} was in our ban list and {prep.teams.us.name} picked it: {m.us}–{m.th}.
            </p>
          ))}
        </div>
        <div>
          <h3 className="small">
            Habits: {back.length} of {chance.length} that had a chance came back in at least a quarter of the rounds
          </h3>
          <table className="table table--compact">
            <thead>
              <tr>
                <th>Habit</th>
                <th className="num">Before</th>
                <th className="num">In this match</th>
              </tr>
            </thead>
            <tbody>
              {[...missed, ...back].map((r) => (
                <tr key={`${r.player.id}${r.map}${r.side}${r.ability.key}${r.area}${r.window.index}`} className={r.in_25pct ? "" : "row-miss"}>
                  <td>
                    {r.player.name} · {r.ability.name} <span className="muted small">{title(r.map)}, {r.area}, {r.window.index === 4 ? "setup" : "first 20 s"}</span>
                  </td>
                  <td className="num">{Math.round(r.old_rate * 100)}%</td>
                  <td className="num">
                    {r.new_rounds} of {r.new_eligible} {r.in_25pct ? <span className="ok">came back</span> : <span className="miss">changed</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            {missGroups.map((g) => `Missed: ${g}. `)}
            {noChance.length} habits had no chance (map not
            played, or another agent or side).
          </p>
        </div>
      </div>
    </section>
  );
}
