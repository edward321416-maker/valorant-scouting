// The cards of a player's page: used by the coach's preview and by a player's link page.
import { useState } from "react";
import type { PrepAssets } from "../prep/assets";
import { YouTubePlayer } from "../prep/YouTube";
import { CLIP_S } from "../prep/scenes";
import type { PlayerReminder } from "../reminders/approval";
import { ClipNotice } from "./Clip";
import { Cut } from "./Cut.tsx";
import { whatLine, whereLine } from "./lineWords";

function TodoCard({
  line,
  them,
  assets,
  plays,
  again,
  onPlay,
}: {
  line: PlayerReminder;
  them: string;
  assets: PrepAssets | null;
  plays: boolean;
  again: number;
  onPlay: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const scene = line.scene;
  const clipLabel = scene ? `vs ${scene.opponent}, round ${scene.round}` : "";

  return (
    <li className="do">
      {plays && scene ? (
        <div className="do__clip">
          <YouTubePlayer
            className="clip__video"
            video={scene.video}
            start={scene.start}
            end={scene.start + CLIP_S}
            again={again}
            title={clipLabel}
            onProblem={setProblem}
          />
        </div>
      ) : (
        <Cut line={line} wide={true} assets={assets} />
      )}
      <div className="do__say">
        <p className="do__where">{whereLine(line, them)}</p>
        <p>{whatLine(line)}</p>
        <h2 className="do__line">{line.text}</h2>
        {line.drill ? <p className="do__drill">Practice: {line.drill}</p> : null}
        {scene ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setProblem(null);
              onPlay();
            }}
          >
            {plays ? (
              "Play again"
            ) : (
              <>
                <span className="play" aria-hidden="true" />
                Watch it happen
              </>
            )}
          </button>
        ) : null}
        {plays && scene ? <ClipNotice problem={problem} video={scene.video} start={scene.start} prefix={clipLabel} /> : null}
      </div>
    </li>
  );
}

export function Todo({
  list,
  them,
  assets,
}: {
  list: readonly PlayerReminder[];
  them: string;
  assets: PrepAssets | null;
}) {
  // One video at a time across the page.
  const [playing, setPlaying] = useState<{ id: string; again: number } | null>(null);

  if (list.length === 0) return null;

  return (
    <ul className="todo">
      {list.map((r) => {
        const plays = playing?.id === r.id;
        return (
          <TodoCard
            key={r.id}
            line={r}
            them={them}
            assets={assets}
            plays={plays}
            again={plays ? playing.again : 0}
            onPlay={() =>
              setPlaying((prev) => (prev?.id === r.id ? { id: r.id, again: prev.again + 1 } : { id: r.id, again: 0 }))
            }
          />
        );
      })}
    </ul>
  );
}
