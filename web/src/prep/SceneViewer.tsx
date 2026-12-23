// Watch the rounds behind a habit, over the map: one clip at a time, rounds grouped by match, and the scene the
// coach picks for the player. One YouTube player; nothing covers it.
import { useRef, useState } from "react";
import type { NoteScene } from "../reminders/approval";
import type { Habit } from "./model";
import { isSetup } from "./model";
import { shortTeam, type Recordings, type Scene } from "./scenes";
import { BUILT_IN_RECORDINGS } from "./recordings";
import { OpenOnYouTube, YouTubePlayer, type PlayerHandle } from "./YouTube";

const PT = "America/Los_Angeles";
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: PT });

/**
 * The match a scene is from, as the evidence table names it. `team` is set only for a game the player played for
 * another team than the one scouted (a transfer): that team's name.
 */
export function matchOf(h: Habit, s: { series: string; game: number }) {
  const e = h.evidence.find((x) => x.series_id === s.series && x.game_number === s.game) ?? h.evidence.find((x) => x.series_id === s.series);
  return e ? { opponent: shortTeam(e.opponent), date: e.date, team: e.team ? (e.team.name ?? "another team") : null } : null;
}

/** The scene as the coach's note keeps it. Null when the scene has no clip or no match. */
export function noteSceneOf(h: Habit, s: Scene): NoteScene | null {
  const m = matchOf(h, s);
  if (!s.clip || !m) return null;
  return { series: s.series, game: s.game, round: s.round, opponent: m.opponent, date: m.date, video: s.clip.video, start: s.clip.start };
}

export const sameSpot = (a: { series: string; game: number; round: number } | null | undefined, b: { series: string; game: number; round: number } | null | undefined) =>
  !!a && !!b && a.series === b.series && a.game === b.game && a.round === b.round;

/** "round 4 vs MIBR, Aug 8" */
export const sceneWords = (s: NoteScene) => `round ${s.round} vs ${s.opponent}, ${shortDay(s.date)}`;

export function SceneViewer(p: {
  h: Habit;
  scenes: Scene[];
  /** Index into the scenes that have a clip. */
  at: number;
  auto: boolean;
  again: number;
  recs: Recordings;
  /** `replay`: load the clip again from its start, also when it is the one shown. */
  go: (at: number, auto: boolean, replay?: boolean) => void;
  onClose: () => void;
  chosen: NoteScene | null;
  onUse: (s: NoteScene) => void;
  /** "with the team": the group of the round on screen, when the page knows who else was there. */
  groupWords?: (s: Scene) => string | null;
}) {
  const list = p.scenes.filter((s) => s.clip);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null); // the clip that has played to its end
  const handle = useRef<PlayerHandle | null>(null);
  const i = Math.min(Math.max(p.at, 0), list.length - 1);
  const s = list[i];
  if (!s || !s.clip) return null;
  const m = matchOf(p.h, s);
  const rec = p.recs[s.series];
  const official = rec && BUILT_IN_RECORDINGS[s.series]?.video_id === rec.video_id;
  const groups: { key: string; label: string; day: string; items: number[] }[] = [];
  const maps = new Map<string, Set<number>>();
  list.forEach((x) => maps.set(x.series, (maps.get(x.series) ?? new Set()).add(x.game)));
  list.forEach((x, k) => {
    const key = `${x.series}|${x.game}`;
    let g = groups.find((y) => y.key === key);
    if (!g) {
      const mm = matchOf(p.h, x);
      g = { key, label: `vs ${mm?.opponent ?? "?"}${maps.get(x.series)!.size > 1 ? `, map ${x.game}` : ""}`, day: mm ? shortDay(mm.date) : "", items: [] };
      groups.push(g);
    }
    g.items.push(k);
  });
  const ns = noteSceneOf(p.h, s);
  const picked = sameSpot(p.chosen, s);
  const key = `${i}|${p.again}|${s.clip.video}|${s.clip.start}`;
  // Play all always starts something: after the end the next clip (or the first again after the last), else this one goes on.
  const playAll = () => {
    if (done !== key) {
      handle.current?.play();
      return p.go(i, true);
    }
    if (i < list.length - 1) p.go(i + 1, true);
    else p.go(0, true, true);
  };
  const ended = () => {
    setDone(key);
    if (p.auto && i < list.length - 1) p.go(i + 1, true);
    else if (p.auto) p.go(i, false);
  };
  return (
    <section className="sv" aria-label="Watch the rounds">
      <div className="sv__top">
        <div className="sv__title">
          <h3>
            Round {s.round} vs {m?.opponent ?? "?"}
          </h3>
          <span className="muted">
            {m ? shortDay(m.date) : ""}, map {s.game}
            {m?.team ? ` · played for ${m.team}` : ""} · {i + 1} of {list.length}
            {p.groupWords?.(s) ? ` · ${p.groupWords(s)}` : ""}
          </span>
        </div>
        <button type="button" className="sv__b sv__back" onClick={p.onClose}>
          Back to the map
        </button>
      </div>
      <div className="sv__player">
        <YouTubePlayer
          video={s.clip.video}
          start={s.clip.start}
          end={s.clip.end}
          again={p.again}
          onEnded={ended}
          onProblem={setProblem}
          onHandle={(h) => (handle.current = h)}
          title={`Round ${s.round} vs ${m?.opponent ?? ""}: ${isSetup(p.h) ? "before the round" : p.h.ability.name}`}
        />
      </div>
      <div className="sv__bar">
        <button type="button" className="sv__b" disabled={i === 0} onClick={() => p.go(i - 1, false)}>
          ‹ Previous
        </button>
        <button type="button" className="sv__b sv__b--main" onClick={() => (p.auto ? p.go(i, false) : playAll())} aria-pressed={p.auto}>
          {p.auto ? "❚❚ Stop after this one" : "▶ Play all"}
        </button>
        <button type="button" className="sv__b" disabled={i === list.length - 1} onClick={() => p.go(i + 1, false)}>
          Next ›
        </button>
        {ns ? (
          <button type="button" className={`sv__b${picked ? " sv__b--on" : ""}`} onClick={() => !picked && p.onUse(ns)} aria-pressed={picked}>
            {picked ? "✓ Scene for the player" : "Use this scene"}
          </button>
        ) : null}
        <OpenOnYouTube video={s.clip.video} at={s.clip.start} />
      </div>
      {problem ? (
        <p className="sv__problem" role="status">
          {problem}
        </p>
      ) : null}
      <div className="sv__groups">
        {groups.map((g) => (
          <div key={g.key} className="sv__group">
            <span className="sv__vs">
              {g.label} <span className="muted">{g.day}</span>
            </span>
            <span className="sv__rounds">
              {g.items.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`rd${k === i ? " on" : ""}`}
                  aria-current={k === i ? "true" : undefined}
                  aria-label={`Round ${list[k].round}`}
                  onClick={() => p.go(k, false, true)}
                >
                  {list[k].round}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>
      <p className="sv__note">
        {official ? `Official broadcast: ${rec.channel} on YouTube.` : `Recording linked in this browser${rec?.channel ? `: ${rec.channel}` : ""}, on YouTube.`} The camera may be on another
        player. The small map at the top left of the video always shows all ten.
      </p>
    </section>
  );
}
