// Video panel for a habit: plays the selected round clip in YouTubePlayer with Play again and Next one controls.
import { useState } from "react";
import { CANNOT_PLAY, YouTubePlayer } from "../prep/YouTube";
import { watchUrl } from "../prep/scenes";
import { clipLine, type Clip } from "./habits";

export function ClipPanel({
  playerName,
  clips,
  initialClipId,
  clipHref,
}: {
  playerName: string;
  clips: readonly Clip[];
  initialClipId: string | null;
  clipHref: (id: string) => string;
}) {
  const [index, setIndex] = useState(() => {
    if (!initialClipId) return 0;
    const found = clips.findIndex((c) => c.id === initialClipId);
    return found >= 0 ? found : 0;
  });
  const [again, setAgain] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  const current = clips[index] ?? clips[0];
  const line = clipLine(current);

  const next = () => {
    const nextIdx = (index + 1) % clips.length;
    setIndex(nextIdx);
    setProblem(null);
    window.history.replaceState(window.history.state, "", clipHref(clips[nextIdx].id));
  };

  return (
    <section className="clip" aria-label="Video">
      <div className="clip__screen">
        <YouTubePlayer
          className="clip__video"
          video={current.video}
          start={current.start}
          end={current.end}
          again={again}
          title={`${playerName}, ${line}`}
          onProblem={setProblem}
        />
      </div>
      <span className="stand__base" />
      <div className="clip__row">
        <p role="status">{line}</p>
        <button type="button" onClick={() => setAgain((n) => n + 1)}>
          Play again
        </button>
        {clips.length > 1 ? (
          <button type="button" onClick={next}>
            Next one <span aria-hidden="true">›</span>
          </button>
        ) : null}
      </div>
      {problem ? (
        <p className="quiet" role="alert">
          {problem === CANNOT_PLAY ? "This video cannot be played here." : "The video has not started yet."}{" "}
          <a href={watchUrl(current.video, current.start)} target="_blank" rel="noopener noreferrer">
            Open it on YouTube
          </a>
        </p>
      ) : (
        <p className="quiet">The camera may be on another player; the small map in the video shows all ten.</p>
      )}
    </section>
  );
}
