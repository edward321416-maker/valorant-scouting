// Add or change the recording of one match: paste the link, stop where round 1 of the first map starts, and every
// round of every map is linked (the match data has the real time of each round). Then check each later map once and
// move its start if the broadcast was cut in between.
import { useMemo, useRef, useState } from "react";
import { title } from "../data";
import { correctionAt, parseYouTube, videoSecond, type Recording, type SeriesMaps } from "./scenes";
import { OpenOnYouTube, YouTubePlayer, type PlayerHandle } from "./YouTube";

const NOT_A_LINK = "This is not a link to a YouTube video: copy it from the video's page.";
const tenth = (s: number) => Math.round(s * 10) / 10;

export function AddRecording(p: {
  label: string;
  maps: SeriesMaps["maps"];
  current: Recording | null;
  /** The built-in recording of this match, if there is one: its video opens near round 1. */
  known: Recording | null;
  saved: boolean;
  onSave: (r: Recording) => void;
  onClose: () => void;
}) {
  const [raw, setRaw] = useState(p.current ? `https://www.youtube.com/watch?v=${p.current.video_id}` : "");
  const link = useMemo(() => parseYouTube(raw), [raw]);
  const [info, setInfo] = useState<{ title: string; author: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rec, setRec] = useState<Recording | null>(null); // linked in this view
  const [step, setStep] = useState(0); // 0: round 1 of map 1; k: check map k
  const [moved, setMoved] = useState<Set<number>>(new Set());
  const handle = useRef<PlayerHandle | null>(null);
  const [changing] = useState(!!p.current); // the title stays what it was when the view opened
  const maps = p.maps.filter((m) => m.t !== null);
  // A known recording opens close to round 1; any other video where its link says, or at the start.
  const nearOf = (l: { id: string } | null) => (l && p.current?.video_id === l.id ? p.current : l && p.known?.video_id === l.id ? p.known : null);
  const startOf = (l: { id: string; t: number | null } | null) => {
    const k = nearOf(l);
    return k ? Math.max(0, k.first_round_s - 4) : (l?.t ?? 0);
  };
  const near = nearOf(link);
  const [seek, setSeek] = useState<{ at: number; n: number }>(() => ({ at: startOf(link), n: 0 }));
  const map = (k: number) => title(maps[k]?.map ?? "");

  const nudge = (d: number) => {
    const h = handle.current;
    if (!h) return;
    h.pause();
    h.seek(h.time() + d);
  };
  const goTo = (k: number, r: Recording) => {
    const m = maps[k];
    setStep(k);
    setSeek((s) => ({ at: Math.max(0, videoSecond(r, { game: m.game, round: 1, t: m.t! }) - 4), n: s.n + 1 }));
  };
  const linkHere = () => {
    const h = handle.current;
    if (!h || !link) return;
    const keep = p.current && p.current.video_id === link.id ? p.current.fixes : near ? near.fixes : [];
    const i = h.info() ?? info;
    const r: Recording = { video_id: link.id, title: (i?.title ?? "").slice(0, 200), channel: (i?.author ?? "").slice(0, 200), first_round_s: tenth(h.time()), fixes: keep };
    setRec(r);
    setMoved(new Set());
    p.onSave(r);
    if (maps.length > 1) goTo(1, r);
  };
  const moveHere = () => {
    const h = handle.current;
    if (!h || !rec) return;
    const m = maps[step];
    const add = tenth(h.time() - videoSecond(rec, { game: m.game, round: 1, t: m.t! }));
    const others = rec.fixes.filter((f) => !(f.game === m.game && f.from_round === 1));
    const before = correctionAt(others, m.game, 1);
    const total = tenth(correctionAt(rec.fixes, m.game, 1) + add - before);
    const fixes = [...others, ...(total !== 0 ? [{ game: m.game, from_round: 1, add_s: total }] : [])].sort((a, b) => a.game - b.game || a.from_round - b.from_round);
    const r = { ...rec, fixes };
    setRec(r);
    setMoved((s) => new Set(s).add(m.game));
    p.onSave(r);
  };

  return (
    <section className="sv sv--add" aria-label={changing ? "Change the recording" : "Add a recording"}>
      <div className="sv__top">
        <h3>{changing ? "Change the recording" : "Add a recording"}</h3>
        <span className="muted">{p.label}</span>
        <button type="button" className="sv__b sv__back" onClick={p.onClose}>
          Back to the map
        </button>
      </div>
      <ol className="ad">
        <li>
          <i>1</i>
          <div>
            <b>Paste the YouTube link</b>
            {link && info ? (
              <p className="ad__ok">
                ✓ {info.title}
                {info.author ? `, ${info.author}` : ""}
              </p>
            ) : raw.trim() && !link ? (
              <p className="ad__bad" role="alert">
                {NOT_A_LINK}
              </p>
            ) : (
              <p>A link to the broadcast of this match: youtube.com/watch, youtu.be or youtube.com/live.</p>
            )}
            <input
              value={raw}
              onChange={(e) => {
                setRaw(e.target.value);
                const l = parseYouTube(e.target.value);
                if (l?.id !== link?.id || l?.t !== link?.t) setSeek((x) => ({ at: startOf(l), n: x.n + 1 }));
                setInfo(null);
                setRec(null);
                setStep(0);
              }}
              aria-label="YouTube link"
              placeholder="https://www.youtube.com/watch?v=…"
              spellCheck={false}
            />
          </div>
        </li>
        {link ? (
          <li>
            <i>2</i>
            <div>
              <b>{step === 0 || !rec ? `Stop where round 1 starts on ${map(0)}` : `Linked. Check ${map(step)}: the clock should jump to 1:39 here too`}</b>
              <p>
                The clock at the top of the video jumps to 1:39 when the round starts.
                {step === 0 && near ? " We already moved the video close to it." : ""}
                {step > 0 && rec && moved.has(maps[step].game) ? ` ${map(step)}'s start is moved; ${map(step)} and the maps after it follow.` : ""}
              </p>
              <div className="sv__player ad__player">
                <YouTubePlayer
                  key={link.id}
                  video={link.id}
                  start={seek.at}
                  again={seek.n}
                  onHandle={(h) => (handle.current = h)}
                  onInfo={setInfo}
                  onProblem={setProblem}
                  title="The recording to link"
                />
              </div>
              {problem ? (
                <p className="sv__problem" role="status">
                  {problem}
                </p>
              ) : null}
              <div className="sv__bar">
                <button type="button" className="sv__b" onClick={() => nudge(-1)}>
                  ‹ 1 s back
                </button>
                {step === 0 || !rec ? (
                  <button type="button" className="sv__b sv__b--main" onClick={linkHere} disabled={!!problem}>
                    Round 1 starts here
                  </button>
                ) : (
                  <button type="button" className="sv__b sv__b--main" onClick={moveHere} disabled={!!problem}>
                    Move {map(step)}'s start here
                  </button>
                )}
                <button type="button" className="sv__b" onClick={() => nudge(1)}>
                  1 s forward ›
                </button>
                {rec && step > 0 && step < maps.length - 1 ? (
                  <button type="button" className="sv__b" onClick={() => goTo(step + 1, rec)}>
                    Check {map(step + 1)} ›
                  </button>
                ) : null}
                {rec && step > 0 ? (
                  <button type="button" className="linklike sv__again" onClick={() => (setStep(0), setSeek((s) => ({ at: rec.first_round_s - 4, n: s.n + 1 })))}>
                    Set round 1 again
                  </button>
                ) : null}
                <OpenOnYouTube video={link.id} at={seek.at} />
              </div>
            </div>
          </li>
        ) : null}
        <li>
          <i>3</i>
          <div>
            <b>Every round of every map is linked</b>
            <p>The match data has the real time of each round and each ability, so nobody types a timeline. One press is enough for the whole recording.</p>
            <div className="ad__maps">
              {maps.map((m) => (
                <span key={m.game}>
                  {rec ? <b className="ad__ok">✓</b> : "…"} {title(m.map)}: {rec ? `${m.rounds} rounds linked` : "not set yet"}
                </span>
              ))}
            </div>
            {rec && !p.saved ? <p className="small muted">The example keeps it only until you leave this page.</p> : null}
          </div>
        </li>
      </ol>
    </section>
  );
}
