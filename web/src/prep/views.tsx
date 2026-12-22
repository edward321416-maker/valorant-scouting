// The three directions. Same parts, different structure.
import { useState } from "react";
import type { Side } from "../types";
import type { GameAssets } from "../data";
import { title } from "../data";
import type { Habit, PrepData } from "./model";
import { C9_PLAYERS, KIND_ORDER, isSetup } from "./model";
import type { NotesState } from "./notes";
import {
  AfterMatch, ClassTag, HabitDetail, HabitLists, MapCard, MapsByClass, MatchHeader, Minimap, Plan, PlayerColumn, PoolControl, SideSwitch,
  numbered, sortedMaps,
} from "./parts";

export interface ViewProps {
  d: PrepData;
  assets: GameAssets | null;
  notes: NotesState;
  pool: string[];
  setPool: (p: string[]) => void;
  map: string;
  setMap: (m: string) => void;
  side: Side;
  setSide: (s: Side) => void;
  open: Habit | null;
  setOpen: (id: string | null) => void;
  showCommon: boolean;
  setShowCommon: (v: boolean) => void;
  openPlayer: (p: string) => void;
}

function habitsFor(d: PrepData, map: string, side: Side) {
  const hs = d.cands.candidates
    .filter((h) => h.map === map && h.side === side)
    .sort((a, b) => Number(isSetup(b)) - Number(isSetup(a)) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.rounds_seen / b.eligible_rounds - a.rounds_seen / a.eligible_rounds);
  return numbered(hs);
}

const totalCommon = (d: PrepData) => d.cands.candidates.filter((h) => h.kind === "common").length;

function MapHabits(p: ViewProps & { only?: "setup" | "early"; big?: boolean; noList?: boolean }) {
  const list = habitsFor(p.d, p.map, p.side);
  // Common habits stay on the map as small grey markers; only the list folds them.
  const shown = list.filter(({ h }) => !p.only || (p.only === "setup") === isSetup(h));
  return (
    <div className="maphabits">
      <Minimap map={p.map} habits={shown} assets={p.assets} open={p.open ? habitIdOf(p.open) : null} onOpen={p.setOpen} big={p.big} />
      {p.noList ? null : (
        <HabitLists
          list={list}
          assets={p.assets}
          open={p.open ? habitIdOf(p.open) : null}
          onOpen={p.setOpen}
          notes={p.notes}
          only={p.only}
          showCommon={p.showCommon}
          setShowCommon={p.setShowCommon}
          totalCommon={totalCommon(p.d)}
        />
      )}
    </div>
  );
}
const habitIdOf = (h: Habit) => `${h.player.id}|${h.map}|${h.side}|${h.ability.key}|${h.area}|${h.window.index}`;

function HabitsHead(p: ViewProps) {
  const n = p.d.cands.candidates.filter((h) => h.map === p.map).length;
  return (
    <div className="hh">
      <h2>
        {p.d.prep.teams.them.name} habits on {title(p.map)} <span className="muted">{n}</span>
      </h2>
      <SideSwitch side={p.side} setSide={p.setSide} them={p.d.prep.teams.them.name} />
    </div>
  );
}

function MapTabs(p: ViewProps) {
  const maps = sortedMaps(p.d, p.pool);
  return (
    <nav className="tabs" aria-label="Maps">
      {maps.map((m) => (
        <button key={m.map} className={p.map === m.map ? "tab on" : "tab"} onClick={() => p.setMap(m.map)}>
          {title(m.map)} <ClassTag c={m.class} /> <span className="muted">{p.d.cands.candidates.filter((h) => h.map === m.map).length}</span>
        </button>
      ))}
    </nav>
  );
}

function DetailOrHint(p: ViewProps) {
  return p.open ? (
    <HabitDetail h={p.open} d={p.d} assets={p.assets} notes={p.notes} onClose={() => p.setOpen(null)} />
  ) : (
    <section className="detail detail--empty">
      <p className="muted">Open a habit on the map or in the list to see the earlier matches and round numbers, and to approve a reminder.</p>
    </section>
  );
}

// ---------------------------------------------------------------- A: one-page briefing

export function ViewA(p: ViewProps) {
  return (
    <main className="va">
      <MatchHeader d={p.d} />
      <div className="va__top">
        <MapsByClass d={p.d} pool={p.pool} active={p.map} onOpen={p.setMap} compact />
      </div>
      <div className="va__bottom">
        <div className="va__plan">
          <Plan d={p.d} pool={p.pool} />
          <PoolControl d={p.d} pool={p.pool} setPool={p.setPool} />
        </div>
        <div className="va__mid">
          <section className="card va__habits">
            <HabitsHead {...p} />
            <MapHabits {...p} />
          </section>
          {p.open ? <DetailOrHint {...p} /> : null}
        </div>
        <div className="va__side">
          <PlayerColumn d={p.d} notes={p.notes} onOpenPlayer={p.openPlayer} map={p.map} />
        </div>
      </div>
      <AfterMatch d={p.d} />
    </main>
  );
}

// ---------------------------------------------------------------- B: three steps

type Step = 1 | 2 | 3 | "after";

export function ViewB(p: ViewProps) {
  const [step, setStep] = useState<Step>(1);
  const approved = C9_PLAYERS.reduce((s, pl) => s + p.notes.countFor(pl), 0);
  const withRem = C9_PLAYERS.filter((pl) => p.notes.countFor(pl) > 0).length;
  const o = p.d.prep.orders;
  const steps: { id: Step; label: string; sub: string }[] = [
    { id: 1, label: "Maps", sub: `Pick ${title(o.pick_order[0]?.map ?? "-")} · ban ${title(o.ban_order[0]?.map ?? "-")} · practise ${title(o.practice_order[0]?.map ?? "-")}` },
    { id: 2, label: "Habits to practise", sub: `${approved} approved` },
    { id: 3, label: "Player cards", sub: `${withRem} of ${C9_PLAYERS.length} players have reminders` },
  ];
  return (
    <main className="vb">
      <MatchHeader d={p.d} />
      <nav className="stepper" aria-label="Steps">
        <ol>
          {steps.map((s) => (
            <li key={s.id}>
              <button className={step === s.id ? "step on" : "step"} aria-current={step === s.id ? "step" : undefined} onClick={() => setStep(s.id)}>
                <span className="step__n">{s.id}</span>
                <span>
                  <span className="step__label">{s.label}</span>
                  <span className="step__sub small muted">{s.sub}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <button className={step === "after" ? "step step--after on" : "step step--after"} onClick={() => setStep("after")}>
          After the match
        </button>
      </nav>

      {step === 1 ? (
        <div className="vb__maps">
          <MapsByClass d={p.d} pool={p.pool} active={p.map} onOpen={p.setMap} />
          <div className="va__plan">
            <Plan d={p.d} pool={p.pool} />
            <PoolControl d={p.d} pool={p.pool} setPool={p.setPool} />
            <button className="primary primary--wide" onClick={() => setStep(2)}>
              Next: habits on {title(o.practice_order[0]?.map ?? p.map)} →
            </button>
          </div>
        </div>
      ) : step === 2 ? (
        <div className="vb__habits">
          <MapTabs {...p} />
          <div className="vb__grid">
            <section className="card">
              <HabitsHead {...p} />
              <MapHabits {...p} />
            </section>
            <div className="vb__detail">
              <DetailOrHint {...p} />
              <button className="primary primary--wide" onClick={() => setStep(3)}>
                Next: player cards →
              </button>
            </div>
          </div>
        </div>
      ) : step === 3 ? (
        <div className="vb__cards">
          {C9_PLAYERS.map((pl) => {
            const rs = p.notes.remindersFor(pl);
            return (
              <section key={pl} className="card pcard">
                <h2>{pl}</h2>
                {rs.length === 0 ? <p className="muted small">No approved reminders yet.</p> : null}
                <ol>
                  {rs.slice(0, 3).map((r) => (
                    <li key={r.id} className="small">
                      <span className="muted">{title(r.map)} · {r.side === "attack" ? "you defend" : "you attack"}:</span> {r.text}
                      {p.notes.examples.has(r.id) ? <span className="ex">Example text</span> : null}
                    </li>
                  ))}
                </ol>
                {rs.length > 3 ? <p className="warn small">{rs.length - 3} more approved: only three show.</p> : null}
                <button className="ghost ghost--inline" onClick={() => p.openPlayer(pl)}>
                  Open {pl}'s page
                </button>
              </section>
            );
          })}
        </div>
      ) : (
        <AfterMatch d={p.d} />
      )}
    </main>
  );
}

// ---------------------------------------------------------------- C: map first

export function ViewC(p: ViewProps) {
  const own = (g: "setup" | "early") => p.d.cands.candidates.filter((h) => h.map === p.map && h.side === p.side && (g === "setup") === isSetup(h) && h.kind !== "common").length;
  // Start on the group that has the more particular habits; the switch is always there.
  const [win, setWin] = useState<"setup" | "early">(() => (own("early") > own("setup") ? "early" : "setup"));
  const [after, setAfter] = useState(false);
  const maps = sortedMaps(p.d, p.pool);
  const them = p.d.prep.teams.them.name;
  const count = (g: "setup" | "early") => p.d.cands.candidates.filter((h) => h.map === p.map && h.side === p.side && (g === "setup") === isSetup(h)).length;
  return (
    <main className="vc">
      <MatchHeader
        d={p.d}
        right={
          <div>
            <button className="ghost ghost--inline" aria-pressed={after} onClick={() => setAfter(!after)}>
              {after ? "Back to preparation" : "After the match"}
            </button>
          </div>
        }
      />
      {after ? (
        <AfterMatch d={p.d} />
      ) : (
        <div className="vc__grid">
          <aside className="vc__rail" aria-label="Maps">
            <Plan d={p.d} pool={p.pool} />
            <div className="vc__maps">
              {maps.map((m) => (
                <MapCard key={m.map} m={m} d={p.d} compact active={m.map === p.map} onOpen={() => p.setMap(m.map)} />
              ))}
            </div>
            <PoolControl d={p.d} pool={p.pool} setPool={p.setPool} />
          </aside>
          <section className="vc__center">
            <div className="vc__tools">
              <h2>{title(p.map)}</h2>
              <SideSwitch side={p.side} setSide={p.setSide} them={them} />
              <div className="segmented" role="radiogroup" aria-label="When">
                {(["setup", "early"] as const).map((g) => (
                  <button key={g} role="radio" aria-checked={win === g} className={win === g ? "on" : ""} onClick={() => setWin(g)}>
                    <i className={`lg lg--${g}`} /> {g === "setup" ? "Before the round" : "First 20 seconds"} <span className="muted">{count(g)}</span>
                  </button>
                ))}
              </div>
            </div>
            <MapHabits {...p} only={win} big noList />
            <div className="vc__players">
              {C9_PLAYERS.map((pl) => (
                <button key={pl} className="chip-btn" onClick={() => p.openPlayer(pl)}>
                  {pl} <span className="muted">{p.notes.remindersFor(pl, p.map).length}</span>
                </button>
              ))}
              <span className="muted small">Approved reminders on {title(p.map)} per player. Click to open the player's page.</span>
            </div>
          </section>
          <aside className="vc__right">
            <HabitLists
              list={habitsFor(p.d, p.map, p.side)}
              assets={p.assets}
              open={p.open ? habitIdOf(p.open) : null}
              onOpen={p.setOpen}
              notes={p.notes}
              only={win}
              showCommon={p.showCommon}
              setShowCommon={p.setShowCommon}
              totalCommon={totalCommon(p.d)}
            />
            <DetailOrHint {...p} />
          </aside>
        </div>
      )}
    </main>
  );
}
