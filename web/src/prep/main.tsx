import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import "./prep.css";
import type { Side } from "../types";
import { useGameAssets } from "../data";
import { loadPrep, habitId, type Habit, type PrepData } from "./model";
import { useNotes } from "./notes";
import { PlayerPage } from "./parts";
import { ViewA, ViewB, ViewC, type ViewProps } from "./views";

type View = "a" | "b" | "c";
const VIEWS: { id: View; label: string }[] = [
  { id: "a", label: "A · One-page briefing" },
  { id: "b", label: "B · Three steps" },
  { id: "c", label: "C · Map first" },
];

function readUrl() {
  const p = new URLSearchParams(window.location.search);
  const v = p.get("view");
  return {
    view: (v === "b" || v === "c" ? v : "a") as View,
    player: p.get("player"),
    map: p.get("map"),
    example: p.get("example") === "1",
  };
}

// Example coach lines, used only with ?example=1 so the player page can be shown. Marked "Example text" on screen.
const EXAMPLES: { match: (h: Habit) => boolean; text: string; player: string }[] = [
  {
    match: (h) => h.map === "lotus" && h.player.name === "skuba" && h.ability.key === "snake-bite",
    text: "Defending A: skuba Snake Bites out of A Lobby in the first 20 s. Don't hold the first contact spot.",
    player: "Xeppaa",
  },
  {
    match: (h) => h.map === "lotus" && h.player.name === "mada" && h.ability.name === "Paint Shells",
    text: "Attacking A Main: mada throws Paint Shells there early. Don't stack the door in the first 20 s.",
    player: "OXY",
  },
  {
    match: (h) => h.map === "lotus" && h.player.name === "brawk" && h.ability.name === "Arc Rose",
    text: "Defending C: brawk puts an Arc Rose down from C Lobby early. Look away from the flash, then peek.",
    player: "OXY",
  },
];

function Prep({ d }: { d: PrepData }) {
  const url = readUrl();
  const assets = useGameAssets();
  const seed = useMemo(
    () =>
      url.example
        ? EXAMPLES.flatMap((e) => {
            const h = d.cands.candidates.find(e.match);
            return h ? [{ habit: h, text: e.text, player: e.player }] : [];
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const notes = useNotes(d.cands.team_id, seed);
  const [view, setView] = useState<View>(url.view);
  const [pool, setPool] = useState<string[]>(d.prep.pool.maps);
  const firstPractice = d.prep.orders.practice_order[0]?.map ?? d.prep.maps[0].map;
  const [map, setMap] = useState<string>(url.map ?? firstPractice);
  const [side, setSide] = useState<Side>("attack");
  const [open, setOpen] = useState<string | null>(null);
  const [showCommon, setShowCommon] = useState(false);
  const [player, setPlayer] = useState<string | null>(url.player);

  useEffect(() => {
    const p = new URLSearchParams();
    p.set("view", view);
    if (player) p.set("player", player);
    if (map !== firstPractice) p.set("map", map);
    if (url.example) p.set("example", "1");
    window.history.replaceState(null, "", `?${p.toString()}`);
  }, [view, player, map, firstPractice, url.example]);

  const habits = d.cands.candidates;
  const openHabit = open ? habits.find((h) => habitId(h) === open) ?? null : null;

  if (player) {
    return (
      <div className="app app--pp">
        <PlayerPage d={d} notes={notes} player={player} map={map} setMap={setMap} onBack={() => setPlayer(null)} />
        <Footer />
      </div>
    );
  }

  const props: ViewProps = {
    d,
    assets,
    notes,
    pool,
    setPool,
    map,
    setMap: (m) => {
      setMap(m);
      setOpen(null);
    },
    side,
    setSide: (s) => {
      setSide(s);
      setOpen(null);
    },
    open: openHabit,
    setOpen,
    showCommon,
    setShowCommon,
    openPlayer: setPlayer,
  };

  return (
    <div className={`app app--prep app--${view}`}>
      <header className="topbar">
        <a className="brand" href="/" title="All teams">
          <span className="brand__mark" aria-hidden />
          Opponent Scout
        </a>
        <nav className="segmented viewswitch" aria-label="Draft direction">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "on" : ""} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </nav>
        <span className="badge">Screen draft</span>
        {view === "a" ? (
          <button className="ghost ghost--inline" onClick={() => window.print()}>
            Print one sheet
          </button>
        ) : null}
      </header>
      {view === "a" ? <ViewA {...props} /> : view === "b" ? <ViewB {...props} /> : <ViewC {...props} />}
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer muted small">
      Match data: GRID hackathon dataset, as of the match cutoff. Game art: valorant-api.com. valorant-scouting isn't endorsed by Riot Games and
      doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games,
      and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
    </footer>
  );
}

function Root() {
  const [d, setD] = useState<PrepData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    loadPrep().then(setD, (e: Error) => setErr(e.message));
  }, []);
  if (err) return <p className="error app">Could not load data: {err}</p>;
  if (!d) return <p className="muted loading app">Loading…</p>;
  return <Prep d={d} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
