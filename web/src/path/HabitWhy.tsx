// "Why we say this" sheet for a single habit: game-by-game rounds, league share, crowd summary and map explanation.
import type { Habit } from "../prep/habit";
import { othersShare, type CrowdWords } from "./habitWords";
import { gameRows, type Clip } from "./habits";
import { Go } from "./parts";
import { hrefOf } from "./route";
import type { Walk } from "./walk";

export function HabitWhy({
  at,
  map,
  habit,
  clips,
  crowdInfo,
}: {
  at: Walk["at"];
  map: string;
  habit: Habit;
  clips: readonly Clip[];
  crowdInfo: CrowdWords;
}) {
  const { rows, games } = gameRows(habit, clips);
  const hasClipLink = rows.some((row) => row.rounds.some((r) => r.clip !== null));
  const points = habit.spot?.points?.length;
  const near = habit.spot?.near;

  return (
    <section className="sheet rounds">
      <h2>
        {habit.rounds_seen} of {habit.eligible_rounds} rounds, in {games} {games === 1 ? "game" : "games"}
      </h2>
      <ol>
        {rows.map((row) => (
          <li key={row.key}>
            <span>
              vs {row.opponent}
              {row.team ? <small>played for {row.team}</small> : null}
            </span>
            <span className="rounds__all">
              {row.rounds.map((r) =>
                r.clip ? (
                  <Go
                    key={r.round}
                    className="rounds__yes"
                    href={hrefOf({ ...at, map, habit: habit.player.id, show: "clip", clip: r.clip })}
                    title={`Round ${r.round}`}
                    aria-label={`Watch round ${r.round}`}
                  >
                    <span className="play" />
                  </Go>
                ) : (
                  <i key={r.round} className="rounds__yes" title={`Round ${r.round}`} />
                ),
              )}
              {Array.from({ length: row.empty }, (_, i) => (
                <i key={`e-${i}`} />
              ))}
            </span>
            <b>{row.count}</b>
          </li>
        ))}
      </ol>
      {games > 5 ? <p>The newest five of {games} games.</p> : null}
      {hasClipLink ? <p>Press a round with an arrow to watch it.</p> : null}
      <p>{othersShare(habit)}</p>
      {crowdInfo.why ? <p>{crowdInfo.why}</p> : null}
      <p>
        The face stands where {habit.player.name} stood
        {points && near
          ? ` in ${near === points ? `all ${points}` : `${near} of the ${points}`} ${points === 1 ? "round" : "rounds"}.`
          : " most often."}
        {points ? ` A dot on the map is where ${habit.player.name} stood in one of these rounds.` : ""}
        {crowdInfo.pieces ? " The grey pieces are the other four when one of those rounds starts." : ""}
      </p>
    </section>
  );
}
