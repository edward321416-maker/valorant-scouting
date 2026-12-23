// Add or change the recording of one match: paste the link, stop where round 1 of the first map starts, and every
// round of every map is linked (the match data has the real time of each round). Then check each later map once and
// move its start if the broadcast was cut in between.
import { useMemo, useRef, useState } from "react";
import { title } from "../data";
import { linkFirstRound, moveMapStart, parseYouTube, seekBefore, videoSecond, type Recording, type SeriesMaps } from "./scenes";
import { CANNOT_PLAY, OpenOnYouTube, YouTubePlayer, type PlayerHandle } from "./YouTube";

const NOT_A_LINK = "This is not a link to a YouTube video: copy it from the video's page.";

export function AddRecording(p: {
  label: string;
  maps: SeriesMaps["maps"];
  current: Recording | null;
  /** The built-in recording of this match, if there is one: its video opens near round 1. */
  known: Recording | null;
  saved: boolean;
  /** Null: no recording of the coach's own for this match (the built-in one, if any, shows again). */
  onSave: (r: Recording | null) => void;
  /** The coach's own recording when this view opened, for Undo. */
  own: Recording | null;
  onClose: () => void;
}) {
  const [raw, setRaw] = useState(p.current ? `https://www.youtube.com/watch?v=${p.current.video_id}` : "");
  const link = useMemo(() => parseYouTube(raw), [raw]);
  const [info, setInfo] = useState<{ title: string; author: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rec, setRec] = useState<Recording | null>(null); // linked in this view
  const [step, setStep] = useState(0); // 0: round 1 of map 1; k: check map k
  const [moved, setMoved] = useState<Set<number>>(new Set());
  const [pressed, setPressed] = useState(false); // anything saved in this view, so Undo has something to undo
  const [refused, setRefused] = useState<string | null>(null);
  const [own] = useState(p.own); // what Undo goes back to
  const handle = useRef<PlayerHandle | null>(null);
  const [changing] = useState(!!p.current); // the title stays what it was when the view opened
  const maps = p.maps.filter((m) => m.t !== null);
  /** Second of round 1 of the k-th map in a recording. */
  const roundOne = (r: Recording, k: number) => videoSecond(r, { game: maps[k].game, round: 1, t: maps[k].t! });
  // A known recording opens close to round 1; any other video where its link says, or at the start.
  const nearOf = (l: { id: string } | null) => (l && p.current?.video_id === l.id ? p.current : l && p.known?.video_id === l.id ? p.known : null);
  const startOf = (l: { id: string; t: number | null } | null) => {
    const k = nearOf(l);
    return k ? seekBefore(roundOne(k, 0), 4) : (l?.t ?? 0);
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
    setStep(k);
    setSeek((s) => ({ at: seekBefore(roundOne(r, k), 4), n: s.n + 1 }));
  };
  const linkHere = () => {
    const h = handle.current;
    if (!h || !link) return;
    const i = h.info() ?? info;
    const r = linkFirstRound(link.id, i?.title ?? "", i?.author ?? "", h.time(), { game: maps[0].game, t: maps[0].t! }, near);
    if (typeof r === "string") return setRefused(r);
    setRec(r);
    setMoved(new Set());
    setRefused(null);
    setPressed(true);
    p.onSave(r);
    if (maps.length > 1) goTo(1, r);
  };
  const moveHere = () => {
    const h = handle.current;
    if (!h || !rec) return;
    const m = maps[step];
    const r = moveMapStart(rec, { game: m.game, t: m.t! }, h.time());
    if (typeof r === "string") return setRefused(r);
    setRefused(null);
    setRec(r);
    setMoved((s) => new Set(s).add(m.game));
    setPressed(true);
    p.onSave(r);
  };
  // Back to what the match had when this view opened: the coach's earlier recording, else the built-in one, else none.
  const undo = () => {
    p.onSave(own);
    setRec(null);
    setMoved(new Set());
    setRefused(null);
    setPressed(false);
    setStep(0);
    const back = own ?? p.known;
    setSeek((s) => ({ at: back && link && back.video_id === link.id ? seekBefore(roundOne(back, 0), 4) : startOf(link), n: s.n + 1 }));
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
              {problem || refused ? (
                <p className="sv__problem" role="status">
                  {refused ?? problem}
                </p>
              ) : null}
              <div className="sv__bar">
                <button type="button" className="sv__b" onClick={() => nudge(-1)}>
                  ‹ 1 s back
                </button>
                {step === 0 || !rec ? (
                  <button type="button" className="sv__b sv__b--main" onClick={linkHere} disabled={problem === CANNOT_PLAY}>
                    Round 1 starts here
                  </button>
                ) : (
                  <button type="button" className="sv__b sv__b--main" onClick={moveHere} disabled={problem === CANNOT_PLAY}>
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
                  <button type="button" className="linklike sv__again" onClick={() => (setStep(0), setSeek((s) => ({ at: seekBefore(roundOne(rec, 0), 4), n: s.n + 1 })))}>
                    Set round 1 again
                  </button>
                ) : null}
                {pressed ? (
                  <button type="button" className="linklike sv__again" onClick={undo}>
                    Undo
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
