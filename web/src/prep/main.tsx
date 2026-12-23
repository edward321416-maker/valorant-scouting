import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import "./prep.css";
import type { Side } from "../types";
import { usePrepAssets } from "./assets";
import { AfterMatch } from "./AfterMatch";
import { MapView } from "./MapView";
import type { Habit, PrepData, Win } from "./model";
import { C9_PLAYERS, WINDOW_SETUP, fileUrl, habitId, isSetup, stageLabel, habitsFor, loadPrep, mapName, noHabitsWhy, ptDateTime, sideWords, winLabel, winOf } from "./model";
import { LinkPage } from "./LinkPage";
import { LoadError, SLOW_MS, keepAnswer, loadView, type Attempts } from "./loadState";
import { hashChangeNeedsReload } from "./link";
import { useNotes, type NotesState } from "./notes";
import { Panel } from "./Panel";
import { PlayerPage } from "./PlayerPage";
import { Opponents } from "./Opponents";
import { MapGrid, MapStrip } from "./MapGrid";
import { teamArt } from "./teamArt";
import { MatchSheet } from "./MatchSheet";
import { landOnMap, landOnSide, startOf } from "./start";
import { DEMO, cardHref, hrefOf, readRoute, stepOf, type Route, type Step, type View } from "./route";
import { NAV_EVENT, entryNow, navigate, stepShown, watchSteps } from "./nav";
import { winsOf } from "./windows";
import { hasOwnNotes, lineupNote, prepHome, readMatchList, type MatchEntry } from "../matchLink";
import { browserStorage, storeKey } from "./store";
import { sameScene, type NoteScene } from "../reminders/approval";
import type { SceneResolver } from "./noteSync";
import { AddRecording } from "./AddRecording";
import { BUILT_IN_RECORDINGS } from "./recordings";
import { SceneViewer, matchOf, noteSceneOf, shortDay } from "./SceneViewer";
import { loadRecordings, recordingsKey, saveRecordings, sceneAt, scenesOf, type Recording } from "./scenes";
import type { ScenesUi, TeamUi } from "./Panel";
import { TopBar } from "../components/TopBar";
import { firstGroup, groupsOf, roundsWithoutStart, spikeCounts, startGroupOf, type StartT } from "./starts";

// Example coach lines, loaded only with ?example=1 so the player's page can be shown. Marked "Example text" on screen.
// `scene`: the round the example line points the player to (picked where the broadcast shows the habit).
const EXAMPLES: { match: (h: Habit) => boolean; text: string; player: string; drill?: string; scene?: { opponent: string; round: number } }[] = [
  {
    // "11 of 15": only while the habit still has those 15 rounds, so a rebuild with other numbers drops the line
    match: (h) => h.map === "lotus" && h.player.name === "skuba" && h.ability.key === "snake-bite" && h.rounds_seen === 15,
    text: "Defending A: skuba's early Snake Bite from A Lobby comes alone 11 of 15 times. Don't call for help on it.",
    player: "Xeppaa",
    scene: { opponent: "Leviatán", round: 20 },
  },
  {
    match: (h) => h.map === "lotus" && h.player.name === "mada" && h.ability.name === "Paint Shells",
    text: "Attacking A Main: mada throws Paint Shells there early. Don't stack the door.",
    player: "OXY",
    drill: "On Lotus attack, run A Main five times: wait out the Paint Shells, then enter together.",
    scene: { opponent: "100 Thieves", round: 18 },
  },
  {
    match: (h) => h.map === "lotus" && h.player.name === "brawk" && h.ability.name === "Arc Rose",
    text: "Defending C: brawk flashes with Arc Rose from C Lobby early. Look away, then peek.",
    player: "OXY",
    scene: { opponent: "MIBR", round: 9 },
  },
  {
    match: (h) => h.map === "haven" && h.player.name === "s0m" && h.ability.key === "toxic-screen" && h.area === "A Garden",
    text: "Defending A: s0m sets the Viper wall from A Garden almost every round. The wall alone does not mean they hit A.",
    player: "Xeppaa",
  },
  {
    match: (h) => h.map === "haven" && h.player.name === "Ethan" && h.ability.key === "dark-cover" && h.area === "C Site",
    text: "Attacking C: Ethan smokes while standing on C Site early, so expect a defender there. Clear the close corners before you dash in.",
    player: "OXY",
  },
  {
    match: (h) => h.map === "haven" && h.player.name === "skuba" && h.ability.key === "nanoswarm" && h.area === "B Site",
    text: "Attacking B: skuba sets a Nanoswarm from B Site before the round. Don't plant in the open until you clear it or hear it go off.",
    player: "mitch",
  },
  {
    match: (h) => h.map === "haven" && h.player.name === "s0m" && h.ability.key === "poison-cloud" && h.area === "B Site",
    text: "Attacking B: s0m throws Poison Cloud from B Site before the round. Bait it out early, then go when it drops.",
    player: "neT",
  },
  {
    match: (h) => h.map === "bind" && h.player.name === "skuba" && h.ability.key === "poison-cloud" && h.area === "A Lobby",
    text: "Defending A: skuba throws Poison Cloud from A Lobby early. Keep one smoke for when it drops.",
    player: "v1c",
    scene: { opponent: "100 Thieves", round: 1 },
  },
];

const VIEWS: { v: View; label: string }[] = [
  { v: "prep", label: "Maps" },
  { v: "sheet", label: "Sheet" },
  { v: "after", label: "After the match" },
];

type Viewer = { kind: "watch"; id: string; at: number; auto: boolean; again: number } | { kind: "add"; series: string } | null;

function Prep({ d, series, route, lineup }: { d: PrepData; series: string; route: Route; lineup: string | null }) {
  // The address the match opened with. Example notes exist only for the demo match.
  const [url] = useState(() => ({ ...route, example: route.example && series === DEMO }));
  const assets = usePrepAssets();
  // Recordings: the built-in list, and over it what the coach linked in this browser (never saved in the example).
  const recKey = recordingsKey(d.prep.as_of.target_series_id ?? "match");
  const [recStorage] = useState(() => (url.example ? null : browserStorage()));
  const [ownRecs, setOwnRecs] = useState<Record<string, Recording>>(() => loadRecordings(recStorage, recKey));
  const recs = useMemo(() => ({ ...BUILT_IN_RECORDINGS, ...ownRecs }), [ownRecs]);
  /** Null removes the coach's own recording of this match (the built-in one, if any, counts again). */
  const saveRec = (sid: string, r: Recording | null) => {
    const next = { ...ownRecs };
    if (r) next[sid] = r;
    else delete next[sid];
    setOwnRecs(next);
    saveRecordings(recStorage, recKey, next);
  };
  const resolve = useMemo<SceneResolver | undefined>(() => {
    const sc = d.scenes;
    if (!sc) return undefined;
    return (id, s) => {
      const at = sceneAt(sc, recs, id, s, id.split("|").at(-1) === String(WINDOW_SETUP));
      return at ? { ...s, ...at } : null;
    };
  }, [d.scenes, recs]);
  const seed = useMemo(
    () =>
      url.example
        ? EXAMPLES.flatMap((e) =>
            d.cands.candidates.filter(e.match).map((h) => {
              const s = e.scene && scenesOf(d.scenes, habitId(h), recs, isSetup(h)).find((x) => x.round === e.scene!.round && matchOf(h, x)?.opponent === e.scene!.opponent);
              return { habit: h, text: e.text, player: e.player, drill: e.drill ?? null, scene: s ? noteSceneOf(h, s) : null };
            }),
          )
        : [],
    [url.example, d], // built once: the example uses the built-in recordings
  );
  // The example keeps its notes in memory only: it never reads or writes the coach's saved notes.
  const persist = useMemo(
    () => (url.example ? null : { storage: browserStorage(), key: storeKey(d.prep.as_of.target_series_id ?? "match", d.cands.team_id) }),
    [url.example, d],
  );
  const [picked, setPicked] = useState<Record<string, NoteScene | null>>({});
  const kept = useNotes(d.cands.team_id, d.cands.candidates, seed, persist, resolve);
  // Clearing the notes also drops the scenes picked for them in the viewer.
  const notes = { ...kept, clearAll: () => (kept.clearAll(), setPicked({})) };
  const them = d.prep.teams.them.name;
  const maps = useMemo(() => d.prep.maps.map((x) => x.map), [d]);
  const first = d.prep.orders.practice_order[0]?.map ?? d.prep.maps[0].map;
  const habitMap = (id: string | null) => (id ? (d.cands.candidates.find((h) => habitId(h) === id)?.map ?? null) : null);
  // Where the page opens: ./start.ts (a ?habit= link opens on that habit's own map, side and time). A map opened from
  // the grid names no time, so it starts on the side and time with the most habits of its own.
  const [start] = useState(() => startOf(url, d.cands.candidates, maps, first));
  // Step 2 is the grid of maps, step 3 one map (./route.ts).
  const [step, setStep] = useState<Step>(() => stepOf(url, maps, habitMap(url.habit)));
  const [map, setMapRaw] = useState(start.map);
  const [side, setSide] = useState<Side>(start.side);
  const [win, setWin] = useState<Win>(start.win);
  const [openId, setOpenId] = useState<string | null>(start.habit);
  const [hoverId, setHover] = useState<string | null>(null);
  const [showCommon, setShowCommon] = useState(false);
  const [player, setPlayer] = useState<string | null>(url.player);
  const [view, setView] = useState<View>(url.view);
  const [viewer, setViewer] = useState<Viewer>(null);
  const [teamPick, setTeamPick] = useState<{ id: string; key: string } | null>(null);
  // The history entry this page draws: set in the same update as what it shows (./nav.ts).
  const [entry, setEntry] = useState(entryNow);
  // The viewer belongs to the open habit: another habit, no habit or another view closes it.
  useEffect(() => {
    if (!openId || (viewer?.kind === "watch" && viewer.id !== openId)) setViewer(null);
  }, [openId]);
  useEffect(() => setViewer(null), [view, map]);

  const setMap = (m: string) => {
    setMapRaw(m);
    setOpenId(null);
    // Land on something to look at: keep side and time unless they are empty on the new map (./start.ts).
    const to = landOnMap(d.cands.candidates, m, side, win);
    setSide(to.side);
    setWin(to.win);
  };
  // A side switch also moves the time when only the other time has habits (./start.ts).
  const pickSide = (s: Side) => {
    setSide(s);
    setWin(landOnSide(d.cands.candidates, map, s, win));
    setOpenId(null);
  };

  /** The address of what is on screen, with the example notes or with the coach's own. */
  const addressOf = (example: boolean) => hrefOf({ match: series, step, map, side, win, habit: openId, player, view, example });
  // Switching maps in the strip, side, time, habit, player and view replace the address; a step is a new entry (nav.ts).
  useEffect(() => {
    window.history.replaceState(window.history.state, "", addressOf(url.example));
  }, [step, map, side, win, openId, player, view, url.example]);
  // After a move, the position and focus of the step, once it is on screen with its data (./nav.ts).
  useLayoutEffect(() => stepShown(entry));
  /** The address of a map of this match, as its card links to it (no time: the map opens on its busiest side and time). */
  const mapHref = (m: string) => hrefOf({ match: series, step: "map", map: m, example: url.example });
  const stepHref = (to: Step | null) => (to ? hrefOf({ match: series, step: to, example: url.example }) : hrefOf({ match: null }));
  // Back and Forward, or a link of this page: show what the address says.
  useEffect(() => {
    const apply = () => {
      const u = readRoute(window.location.search);
      if (u.match !== series) return; // CoachRoot changes the match
      const next = stepOf(u, maps, habitMap(u.habit));
      if (next === "map") {
        const s = startOf(u, d.cands.candidates, maps, first);
        setMapRaw(s.map);
        setSide(s.side);
        setWin(s.win);
        setOpenId(s.habit);
      } else setOpenId(null);
      setPlayer(u.player);
      setView(u.view);
      setStep(next);
      setEntry(entryNow());
    };
    window.addEventListener("popstate", apply);
    window.addEventListener(NAV_EVENT, apply);
    return () => {
      window.removeEventListener("popstate", apply);
      window.removeEventListener(NAV_EVENT, apply);
    };
  }, [series, d]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The player page sits on top: Escape closes it first, then the viewer, then the open habit.
      if (player) setPlayer(null);
      else if (viewer) setViewer(null);
      else if (openId) setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, player, viewer]);

  const m = d.prep.maps.find((x) => x.map === map)!;
  const list = habitsFor(d, map, side, win);
  // Only common habits for this side and time: show them, rather than an empty map and panel.
  const onlyCommon = list.length > 0 && list.every((h) => h.kind === "common");
  const commonShown = showCommon || onlyCommon;
  const open = openId ? (d.cands.candidates.find((h) => habitId(h) === openId) ?? null) : null;
  const mapHabits = d.cands.candidates.filter((h) => h.map === map);
  const emptyWhy = mapHabits.length === 0 ? noHabitsWhy(m, d) : null;
  const count = (s: Side, w: Win) => habitsFor(d, map, s, w).length;
  const wins = useMemo(() => winsOf(d.cands.candidates), [d]);
  const approvedFor = useCallback((id: string) => (notes.live(id) ? notes.book[id].forPlayer : null), [notes]);
  const openHabit = (id: string | null) => {
    setOpenId(id);
    const h = id ? d.cands.candidates.find((x) => habitId(x) === id) : null;
    if (h) {
      setSide(h.side);
      setWin(winOf(h));
    }
  };

  // The scene the coach picked for a habit: chosen in the viewer, else the note's own; always where the recordings put it now.
  const chosen = (id: string): NoteScene | null => {
    const s = id in picked ? picked[id] : (notes.book[id]?.scene ?? null);
    return s && resolve ? resolve(id, s) : s;
  };
  const choose = (h: Habit, s: NoteScene | null) => {
    const id = habitId(h);
    if (notes.live(id) && !sameScene(s, notes.book[id].scene)) notes.withdraw(id); // like any other edit
    setPicked({ ...picked, [id]: s });
  };
  const sc = d.scenes;
  const ui: ScenesUi | null = sc
    ? {
        of: (h) => scenesOf(sc, habitId(h), recs, isSetup(h)),
        linkable: (sid) => !!sc.series[sid]?.maps.length,
        hasRecording: (sid) => !!recs[sid],
        playing: (id) => (viewer?.kind === "watch" && viewer.id === id ? viewer.at : null),
        watch: (h, at, auto) => setViewer({ kind: "watch", id: habitId(h), at, auto, again: viewer?.kind === "watch" ? viewer.again + 1 : 0 }),
        addRecording: (sid) => setViewer({ kind: "add", series: sid }),
        chosen,
        choose,
      }
    : null;
  // Was the team there? The open habit's round starts, only for rounds of its own evidence; no file, no entry: as before.
  const startsOf = (h: Habit): StartT[] =>
    (d.starts?.habits[habitId(h)] ?? []).filter((s) => h.evidence.some((e) => e.series_id === s.series && e.game_number === s.game && e.rounds.includes(s.round)));
  const team: TeamUi | null = (() => {
    if (!open) return null;
    const groups = groupsOf(open, startsOf(open));
    const first = firstGroup(groups);
    if (!first) return null;
    const id = habitId(open);
    const sel = teamPick?.id === id && groups.some((g) => g.key === teamPick.key) ? teamPick.key : first;
    return { groups, sel, pick: (key) => setTeamPick({ id, key }), of: (s, g, r) => startGroupOf(groups, s, g, r), attack: open.side === "attack", missing: roundsWithoutStart(open.evidence, groups) };
  })();
  const teamGroup = team ? (team.groups.find((g) => g.key === team.sel) ?? null) : null;
  const letters = (assets?.maps[map]?.sites ?? []).map((s) => s.letter);
  const focus =
    open && team && teamGroup
      ? { id: habitId(open), dots: teamGroup.rounds.flatMap((s) => s.mates), spikes: team.attack ? spikeCounts(teamGroup.rounds, letters) : null }
      : null;
  const addFor = viewer?.kind === "add" && sc && open ? viewer.series : null;
  const addMatch = addFor && open ? matchOf(open, { series: addFor, game: sc!.series[addFor]?.maps[0]?.game ?? 1 }) : null;

  if (player) {
    return (
      <div className="prep prep--player">
        <PlayerPage d={d} notes={notes} assets={assets} player={player} map={map} setMap={setMap} onBack={() => setPlayer(null)} setPlayer={setPlayer} />
        <Footer />
      </div>
    );
  }

  return (
    <div className="prep">
      <PrepBar />
      <header className="hd">
        <div className="hd__title">
          <h1>
            <Logo id={d.prep.teams.us.team_id} />
            {d.prep.teams.us.name} <span className="muted">vs</span> <Logo id={d.prep.teams.them.team_id} />
            {them} <span className="hd__stage">{stageLabel(d)}</span>
            {series === DEMO ? (
              <span className="hd__stage notice">
                · {url.example ? "Example: notes are not saved · " : null}
                <a href={addressOf(!url.example)}>{url.example ? "Write your own" : "See the example"}</a>
              </span>
            ) : null}
          </h1>
          <p>
            <b>Only matches finished before this one</b> <span className="muted">(before {ptDateTime(d.prep.as_of.cutoff_utc)} PT)</span> ·{" "}
            {d.prep.teams.us.name} {d.prep.teams.us.total_maps_before_cutoff} maps, {them} {d.prep.teams.them.total_maps_before_cutoff} maps
            <SaveNotice notes={notes} />
          </p>
        </div>
        <div className="segmented hd__view" role="radiogroup" aria-label="View">
          {VIEWS.map((x) => (
            <button key={x.v} role="radio" aria-checked={view === x.v} className={view === x.v ? "on" : ""} onClick={() => setView(x.v)}>
              {x.label}
            </button>
          ))}
        </div>
        <nav className="hd__players" aria-label="Player pages">
          {C9_PLAYERS.map((pl) => {
            const n = notes.remindersFor(pl).length;
            const stale = notes.linkState(pl) === "changed";
            return (
              <button
                key={pl}
                className="chip-btn"
                onClick={() => setPlayer(pl)}
                title={`Open ${pl}'s page: ${n} approved${stale ? ". Changed since you copied the link" : ""}`}
              >
                {pl} <span className={n ? "chip-btn__n" : "muted"}>{n}</span>
                {stale ? <i className="chip-btn__stale" aria-label="changed since you copied the link" /> : null}
              </button>
            );
          })}
        </nav>
      </header>

      {view === "after" ? (
        <div className="after-wrap" data-scroll>
          <AfterMatch d={d} />
        </div>
      ) : view === "sheet" ? (
        <MatchSheet d={d} notes={notes} assets={assets} />
      ) : step === "maps" ? (
        <MapGrid d={d} assets={assets} hrefOf={mapHref} onOpen={(m) => navigate(mapHref(m))} allHref={stepHref(null)} onAll={() => navigate(stepHref(null))} lineup={lineup} />
      ) : (
        <div className="grid grid--map">
          <MapStrip d={d} assets={assets} map={map} hrefOf={mapHref} onOpen={setMap} allHref={stepHref("maps")} onAll={() => navigate(stepHref("maps"))} />
          <section className="center" aria-label={`${mapName(map)} minimap`}>
            <div className="tools">
              <h2 tabIndex={-1} data-step-heading>
                {mapName(map)}
              </h2>
              <div className="segmented" role="radiogroup" aria-label="Side">
                {(["attack", "defense"] as Side[]).map((s) => (
                  <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => pickSide(s)}>
                    <i className={`sd sd--${s}`} /> {sideWords(s, them)} <span className="muted">{wins.reduce((n, w) => n + count(s, w), 0)}</span>
                  </button>
                ))}
              </div>
              <div className="segmented" role="radiogroup" aria-label="When">
                {wins.map((w) => (
                  <button
                    key={w}
                    role="radio"
                    aria-checked={win === w}
                    className={win === w ? "on" : ""}
                    onClick={() => (setWin(w), setOpenId(null))}
                  >
                    {winLabel(w)} <span className="muted">{count(side, w)}</span>
                  </button>
                ))}
              </div>
            </div>
            {viewer?.kind === "watch" && open && ui ? (
              <SceneViewer
                h={open}
                scenes={ui.of(open)}
                at={viewer.at}
                auto={viewer.auto}
                again={viewer.again}
                recs={recs}
                go={(at, auto, replay) => setViewer({ ...viewer, at, auto, again: replay && at === viewer.at ? viewer.again + 1 : viewer.again })}
                onClose={() => setViewer(null)}
                chosen={chosen(viewer.id)}
                onUse={(s) => choose(open, s)}
                groupWords={team ? (s) => team.of(s.series, s.game, s.round)?.words || null : undefined}
              />
            ) : addFor && sc ? (
              <AddRecording
                key={addFor}
                label={`${addMatch?.team ?? them} vs ${addMatch?.opponent ?? "?"}${addMatch ? `, ${shortDay(addMatch.date)}` : ""}`}
                maps={sc.series[addFor].maps}
                current={recs[addFor] ?? null}
                known={BUILT_IN_RECORDINGS[addFor] ?? null}
                saved={!!recStorage}
                own={ownRecs[addFor] ?? null}
                onSave={(r) => saveRec(addFor, r)}
                onClose={() => setViewer(null)}
              />
            ) : (
            <MapView
              map={map}
              habits={list}
              assets={assets}
              showCommon={commonShown}
              openId={openId}
              hoverId={hoverId}
              setHover={setHover}
              onOpen={openHabit}
              approvedFor={approvedFor}
              empty={emptyWhy}
              focus={focus}
            />
            )}
            {(viewer?.kind === "watch" && open && ui) || (addFor && sc) ? null : (
            <p className="caption">
              {focus && teamGroup ? (
                <span>
                  <i className="key key--mate" /> The other four when the round started, {teamGroup.rounds.length} {teamGroup.rounds.length === 1 ? "round" : "rounds"}
                </span>
              ) : (
                <span>
                  <i className="key key--own" /> Their own <i className="key key--mixed" /> Partly theirs <i className="key key--unknown" /> Can't compare{" "}
                  <i className="key key--common" /> Common
                </span>
              )}
              <b>Where the player stood, not where the ability landed.</b>
            </p>
            )}
          </section>
          <Panel
            d={d}
            m={m}
            side={side}
            win={win}
            list={list}
            open={open}
            setOpen={openHabit}
            hoverId={hoverId}
            setHover={setHover}
            showCommon={commonShown}
            setShowCommon={setShowCommon}
            notes={notes}
            assets={assets}
            emptyWhy={emptyWhy}
            scenes={ui}
            team={team}
          />
        </div>
      )}
      <Footer />
    </div>
  );
}

const Logo = ({ id }: { id: string }) => {
  const art = teamArt(id);
  return art ? <img className="hd__logo" src={art.face} alt="" decoding="async" /> : null;
};

/** One line in the header when saving does not work, or saved notes were left out. Nothing when all is well. */
function SaveNotice({ notes }: { notes: NotesState }) {
  const s = notes.save;
  if (s.mode === "example") return null; // said on the first line, after the stage
  const parts: string[] = [];
  if (s.mode === "unsaved") parts.push("This browser is not saving notes: they will be gone after a reload");
  if (s.broken) parts.push("Saved notes could not be read and were left out");
  else if (s.unreadable > 0) parts.push(`${s.unreadable} saved ${s.unreadable === 1 ? "note" : "notes"} could not be read and ${s.unreadable === 1 ? "was" : "were"} left out`);
  const g = notes.goneCount;
  if (g > 0) parts.push(`${g} saved ${g === 1 ? "note is" : "notes are"} about a habit that is no longer on this page, so ${g === 1 ? "it is" : "they are"} not sent`);
  if (!parts.length) return null;
  return (
    <span className="notice notice--warn">
      {" "}
      · {parts.join(". ")}.
      {g > 0 ? (
        <>
          {" "}
          <button className="linklike" onClick={notes.removeGone}>
            Remove {g === 1 ? "it" : "them"}
          </button>
        </>
      ) : null}
    </span>
  );
}

/** Neither team has a finished map before this match (only possible with an unknown pool): nothing to compare yet. */
function NoMaps({ d }: { d: PrepData }) {
  const { us, them } = d.prep.teams;
  const s = d.prep.as_of.scope;
  // A move to this page ends here too: its position and focus (./nav.ts). It never changes entry while it is shown.
  const [entry] = useState(entryNow);
  useLayoutEffect(() => stepShown(entry));
  return (
    <div className="prep">
      <PrepBar />
      <header className="hd">
        <div className="hd__title">
          <h1 tabIndex={-1} data-step-heading>
            {us.name} <span className="muted">vs</span> {them.name} <span className="hd__stage">{stageLabel(d)}</span>
          </h1>
          <p>
            <b>Only matches finished before this one</b> <span className="muted">(before {ptDateTime(d.prep.as_of.cutoff_utc)} PT)</span> · {us.name}{" "}
            {us.total_maps_before_cutoff} maps, {them.name} {them.total_maps_before_cutoff} maps
          </p>
        </div>
      </header>
      <p className="nomaps">
        Neither team has a finished map in {s.leagues.join(", ")} {s.season} before this match, so there are no maps to compare and no habits to show yet.
      </p>
      <Footer />
    </div>
  );
}

/** The app's bar, first row of every coach screen here (not on a player's page). "Match prep" goes to step 1, the opponents. */
function PrepBar() {
  return <TopBar current="prep" prepHref={prepHome(import.meta.env.BASE_URL)} onPrep={() => navigate(hrefOf({ match: null }))} />;
}

function Footer() {
  return (
    <footer className="ft">
      Match data: GRID hackathon dataset, as of the match cutoff. Game art and map callouts: valorant-api.com. valorant-scouting isn't endorsed by Riot Games
      and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and
      all associated properties are trademarks or registered trademarks of Riot Games, Inc.
    </footer>
  );
}

function Root() {
  // A player's link (#p=...) shows only that player's page: nothing else is loaded, nothing saved is read.
  const [hash] = useState(() => window.location.hash);
  useEffect(() => {
    // Only a change to or from a player link reloads: any other # change keeps what the coach is typing.
    const onHash = (e: HashChangeEvent) => {
      if (hashChangeNeedsReload(e.oldURL, e.newURL)) window.location.reload();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (hash.startsWith("#p=")) {
    return (
      <div className="prep prep--player">
        <LinkPage hash={hash} />
        <Footer />
      </div>
    );
  }
  return <CoachRoot />;
}

// ---------- loading: the list of matches, then one match ----------

/** Loading, slow and failed states with a retry (./loadState.ts). A late answer is dropped once the caller is gone. */
function useLoad<T>(load: () => Promise<T>): { data: T | null; state: ReactNode } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(1);
  // Which answer goes on the page (see loadState.ts): kept in a ref so a late answer reads the newest state.
  const tries = useRef<Attempts>({ current: 1, shown: 0, hasData: false });
  // Is the page still there? Its own effect, so "Try again" (a new attempt) does not silence an older one: only leaving
  // the page does. Set again on mount, so StrictMode's second mount works too.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    const answer = (ok: boolean, apply: () => void) => {
      if (!mounted.current || !keepAnswer(tries.current, attempt, ok)) return;
      tries.current.shown = attempt;
      tries.current.hasData = ok;
      apply();
    };
    load().then(
      (x) =>
        answer(true, () => {
          setErr(null);
          setData(x);
        }),
      (e: unknown) => answer(false, () => setErr(e instanceof Error ? e.message : String(e))),
    );
    // Only the timer stops: an earlier attempt's late data is still used if nothing newer has answered.
    return () => window.clearTimeout(timer);
  }, [attempt]);
  const retry = () => {
    // Counted at once, so an older error that lands before the new attempt starts is already dropped.
    const next = tries.current.current + 1;
    tries.current.current = next;
    setErr(null);
    setAttempt(next);
  };
  if (data) return { data, state: null };
  const v = loadView({ error: err, slow, dev: import.meta.env.DEV });
  return {
    data: null,
    state: (
      <div className="prep-state">
        <PrepBar />
        <div key={v.role} className="nomaps" role={v.role}>
          <p>{v.text}</p>
          {v.detail ? <p className="muted small">{v.detail}</p> : null}
          {v.retry ? (
            <button type="button" className="ghost ghost--inline" onClick={retry}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    ),
  };
}

async function loadList(): Promise<MatchEntry[]> {
  const name = "matches.json";
  let res: Response;
  try {
    res = await fetch(fileUrl(name));
  } catch {
    throw new LoadError(name, null, "network");
  }
  if (!res.ok) throw new LoadError(name, res.status, "status");
  const list = readMatchList(res.headers.get("content-type"), await res.text());
  if (!list) throw new LoadError(name, res.status, "unreadable");
  return list;
}

// Loaded matches stay for this visit, so Back to a match shows it at once, where the coach left it.
const loaded = new Map<string, PrepData>();
async function loadMatch(series: string): Promise<PrepData> {
  const hit = loaded.get(series);
  if (hit) return hit;
  const d = await loadPrep(series);
  // The files must be the match the address names: never show one match under another's address.
  if (d.prep.as_of.target_series_id && d.prep.as_of.target_series_id !== series) throw new LoadError(`${series}/match_prep.json`, null, "unreadable");
  loaded.set(series, d);
  return d;
}

function CoachRoot() {
  const [route, setRoute] = useState(() => readRoute(window.location.search));
  // The history entry of the address, read with it (./nav.ts).
  const [entryId, setEntryId] = useState(entryNow);
  useEffect(() => {
    const read = () => {
      setRoute(readRoute(window.location.search));
      setEntryId(entryNow());
    };
    window.addEventListener("popstate", read);
    window.addEventListener(NAV_EVENT, read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener(NAV_EVENT, read);
    };
  }, []);
  const { data: list, state } = useLoad(loadList);
  if (!list) return state;
  const entry = route.match ? (list.find((m) => m.series === route.match) ?? null) : null;
  if (!entry) return <OpponentsPage list={list} unknown={route.match !== null} entry={entryId} />;
  // Keyed by the match: another match starts from nothing, and a late answer of the old one has nowhere to go.
  return <MatchRoot key={entry.series} entry={entry} route={route} />;
}

function OpponentsPage({ list, unknown, entry }: { list: MatchEntry[]; unknown: boolean; entry: string }) {
  // An unknown match in the address shows the opponents, under their own address.
  useEffect(() => {
    if (unknown) window.history.replaceState(window.history.state, "", hrefOf({ match: null }));
  }, [unknown]);
  const own = (m: MatchEntry) => hasOwnNotes(m, browserStorage());
  // After a move, the position and focus of this step, once it is on screen (./nav.ts).
  useLayoutEffect(() => stepShown(entry));
  return (
    <div className="prep prep--opps">
      <PrepBar />
      <span hidden />
      <Opponents list={list} hrefOf={(m) => cardHref(m.series, own(m))} onOpen={(m) => navigate(cardHref(m.series, own(m)))} />
      <Footer />
    </div>
  );
}

function MatchRoot({ entry, route }: { entry: MatchEntry; route: Route }) {
  const { data: d, state } = useLoad(() => loadMatch(entry.series));
  if (!d) return state;
  if (d.prep.maps.length === 0) return <NoMaps d={d} />;
  return <Prep d={d} series={entry.series} route={route} lineup={lineupNote(entry)} />;
}

// Back and Forward put each step where the coach left it (./nav.ts), not the browser.
watchSteps();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
