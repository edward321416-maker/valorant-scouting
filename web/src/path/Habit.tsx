// Habit screen in its three states: map picture, "Why we say this" rounds sheet, and video clip.
import { useEffect } from "react";
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import type { Habit as HabitData } from "../prep/habit";
import type { MatchPrep } from "../prep/model";
import { navigate } from "../prep/nav";
import { habitId } from "../prep/noteSync";
import { ClipPanel } from "./Clip";
import { Frame } from "./Frame";
import { HabitWhy } from "./HabitWhy";
import { MapPicture } from "./MapPicture";
import { watchedOn } from "./five.ts";
import { crowdWords, doesLine, howOften, othersLine, squaresOf, whenLine } from "./habitWords";
import type { Clip } from "./habits";
import type { MatchPath } from "./matchPath";
import { mapName, shortTeam } from "./names";
import { Crumb, Faces, Go, Piece, Steps, Title } from "./parts";
import { hrefOf } from "./route";
import { pathMaps } from "./shelf";

export function Habit({
  entry,
  prep,
  path,
  map,
  habit,
  mapHabits,
  clips,
  show,
  clipId,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  path: MatchPath | null;
  map: string;
  habit: HabitData;
  mapHabits: readonly HabitData[];
  clips: readonly Clip[];
  show: "why" | "clip" | null;
  clipId: string | null;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const mapLabel = mapName(map);
  const mapsHref = hrefOf({ match: entry.series });
  const fiveHref = hrefOf({ match: entry.series, map });
  const habitHref = hrefOf({ match: entry.series, map, habit: habit.player.id });
  const whyHref = hrefOf({ match: entry.series, map, habit: habit.player.id, show: "why" });
  const clipHref = hrefOf({ match: entry.series, map, habit: habit.player.id, show: "clip" });

  // Escape on the video returns to the habit map, unless the "Data and notices" popover is open.
  useEffect(() => {
    if (show !== "clip") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("#about:popover-open")) return;
      e.preventDefault();
      navigate(habitHref);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, habitHref]);

  const crowd = path?.crowd[habitId(habit)];
  const crowdInfo = crowdWords(habit, crowd);
  const filled = squaresOf(habit);

  const walk = pathMaps(mapGroups(prep), (m) => watchedOn(path?.maps[m]));
  const mapIdx = walk.indexOf(map);
  const nextMap = mapIdx < 0 ? walk[0] : walk[mapIdx + 1];
  const nextMapStep: [string, string] | null = nextMap
    ? [`Next map: ${mapName(nextMap)}`, hrefOf({ match: entry.series, map: nextMap })]
    : null;

  const idx = mapHabits.findIndex((h) => h.player.id === habit.player.id);
  const back: [string, string] =
    idx > 0
      ? [mapHabits[idx - 1].player.name, hrefOf({ match: entry.series, map, habit: mapHabits[idx - 1].player.id })]
      : ["The five", fiveHref];
  const next: [string, string] | null = mapHabits[idx + 1]
    ? [`Next: ${mapHabits[idx + 1].player.name}`, hrefOf({ match: entry.series, map, habit: mapHabits[idx + 1].player.id })]
    : nextMapStep;

  const name = `${habit.player.name} on ${mapLabel}`;
  const tail = `${them} · Opponent Scout`;
  const pageTitle = show === "why" ? `${name}: why · ${tail}` : show === "clip" ? `${name}: video · ${tail}` : `${name} · ${tail}`;

  return (
    <Frame title={pageTitle} kind="habit" entry={entryId}>
      <div className="split">
        <div className="say">
          <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], [mapLabel, fiveHref], [habit.player.name, null]]} />
          <div className="say__mid">
            <p className="say__when">{whenLine(them, habit)}</p>
            <Title>
              {habit.player.name} {doesLine(habit)}
            </Title>
            <div className="ten" aria-hidden="true">
              {Array.from({ length: 10 }, (_, j) => (
                <i key={j} className={j < filled ? "ten__yes" : undefined} />
              ))}
            </div>
            <p className="say__fact">{howOften(habit)}</p>
            <p className="say__more">{othersLine(habit)}</p>
            {crowdInfo.line ? (
              <p className="four">
                {crowdInfo.pieces ? <Piece /> : null}
                <span>{crowdInfo.line}</span>
              </p>
            ) : null}
            {clips.length > 0 ? (
              <div className="say__do">
                <Go className="btn" href={show === "clip" ? habitHref : clipHref}>
                  {show === "clip" ? (
                    "Back to the map"
                  ) : (
                    <>
                      <span className="play" aria-hidden="true" />
                      Watch it happen
                    </>
                  )}
                </Go>
              </div>
            ) : null}
            <Go className="why" href={show === "why" ? habitHref : whyHref}>
              {show === "why" ? "Back to the map" : `Why we say this: ${habit.rounds_seen} of ${habit.eligible_rounds} rounds`}
            </Go>
          </div>
        </div>

        {show === "why" ? (
          <HabitWhy series={entry.series} map={map} habit={habit} clips={clips} crowdInfo={crowdInfo} />
        ) : show === "clip" && clips.length > 0 ? (
          <ClipPanel
            key={`${habit.player.id}-${clipId ?? ""}`}
            playerName={habit.player.name}
            clips={clips}
            initialClipId={clipId}
            clipHref={(id) => hrefOf({ match: entry.series, map, habit: habit.player.id, show: "clip", clip: id })}
          />
        ) : (
          <MapPicture habit={habit} crowd={crowd} showPieces={crowdInfo.pieces} assets={assets} />
        )}
      </div>
      <Steps
        back={back}
        next={next}
        faces={<Faces series={entry.series} map={map} habits={mapHabits} current={habit.player.id} assets={assets} />}
      />
    </Frame>
  );
}
