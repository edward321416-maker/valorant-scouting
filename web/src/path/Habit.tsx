// Habit screen: close-up, whole map, rounds sheet, video and the tell-a-player form.
import { useEffect, useState } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit as HabitData } from "../prep/habit";
import { navigate } from "../prep/nav";
import { habitId } from "../prep/noteSync";
import { ClipPanel } from "./Clip";
import { CloseUp } from "./CloseUp";
import { Frame } from "./Frame";
import { HabitWhy } from "./HabitWhy";
import { MapPicture } from "./MapPicture";
import { Tell } from "./Tell";
import { crowdWords, doesLine, howOften, othersLine, squaresOf, whenLine } from "./habitWords";
import type { Clip } from "./habits";
import { doubtWords } from "./lineWords";
import { useClose } from "./load";
import type { PathParts } from "./matchPath";
import { mapName } from "./names";
import { Crumb, Faces, Go, Piece, Steps, Title } from "./parts";
import { hrefOf, type Place } from "./route";
import type { Lines } from "./useLines";
import { stepAfter, type Walk } from "./walk";

export function Habit({
  walk,
  path,
  map,
  habit,
  mapHabits,
  clips,
  show,
  clipId,
  lines,
  assets,
  entryId,
}: {
  walk: Walk;
  path: PathParts | null;
  map: string;
  habit: HabitData;
  mapHabits: readonly HabitData[];
  clips: readonly Clip[];
  show: Place["show"];
  clipId: string | null;
  lines: Lines | null;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const id = habitId(habit);
  const clipKey = `${id}-${clipId ?? ""}`;
  const [shownClip, setShownClip] = useState<{ key: string; id: string } | null>(null);
  const currentClipId =
    show === "clip"
      ? (shownClip && shownClip.key === clipKey ? shownClip.id : (clipId ?? clips[0]?.id ?? null))
      : null;

  const them = walk.them;
  const mapLabel = mapName(map);
  const fiveHref = hrefOf({ ...walk.at, map });
  const habitHref = hrefOf({ ...walk.at, map, habit: habit.player.id });
  const wholeHref = hrefOf({ ...walk.at, map, habit: habit.player.id, show: "map" });
  const whyHref = hrefOf({ ...walk.at, map, habit: habit.player.id, show: "why" });
  const clipHref = hrefOf({ ...walk.at, map, habit: habit.player.id, show: "clip" });
  const tellHref = hrefOf({ ...walk.at, map, habit: habit.player.id, show: "tell", clip: currentClipId });

  const close = useClose(map, entryId);

  // Escape returns to the habit map, unless the "Data and notices" popover is open.
  useEffect(() => {
    if (show !== "clip" && show !== "map") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector("#about:popover-open")) return;
      e.preventDefault();
      navigate(habitHref);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, habitHref]);

  const crowd = path?.crowd[id];
  const crowdInfo = crowdWords(habit, crowd);
  const filled = squaresOf(habit);
  const told = lines ? lines.told(id) : null;

  const nextMapStep = stepAfter(walk, map);

  const idx = mapHabits.findIndex((h) => h.player.id === habit.player.id);
  const back: [string, string] =
    idx > 0
      ? [mapHabits[idx - 1].player.name, hrefOf({ ...walk.at, map, habit: mapHabits[idx - 1].player.id })]
      : ["The five", fiveHref];
  const next: [string, string] | null = mapHabits[idx + 1]
    ? [`Next: ${mapHabits[idx + 1].player.name}`, hrefOf({ ...walk.at, map, habit: mapHabits[idx + 1].player.id })]
    : nextMapStep;

  const name = `${habit.player.name} on ${mapLabel}`;
  const tail = `${them} · Opponent Scout`;
  const pageTitle =
    show === "why"
      ? `${name}: why · ${tail}`
      : show === "clip"
        ? `${name}: video · ${tail}`
        : show === "tell"
          ? `${name}: tell a player · ${tail}`
          : show === "map"
            ? `${name}: whole map · ${tail}`
            : `${name} · ${tail}`;

  return (
    <Frame title={pageTitle} kind="habit" entry={entryId}>
      <div className="split">
        <div className="say">
          <Crumb items={[...walk.above, [mapLabel, fiveHref], [habit.player.name, null]]} />
          <div className="say__mid">
            <p className="say__when">{whenLine(them, habit)}</p>
            <Title>
              {habit.player.name} {doesLine(habit)}
            </Title>
            {show === "tell" && lines ? (
              <>
                {crowdInfo.line ? (
                  <p className="four">
                    {crowdInfo.pieces ? <Piece /> : null}
                    <span>{crowdInfo.line}</span>
                  </p>
                ) : null}
                <Tell key={id} habit={habit} map={map} clips={clips} clipId={clipId} lines={lines} habitHref={habitHref} />
              </>
            ) : (
              <>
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
                {told ? (
                  <div className="told">
                    <p className="told__who">
                      <b>{told.note.forPlayer}</b>
                      {told.example ? <span>Example</span> : null}
                      <Go href={tellHref}>{told.example ? "Write your own" : told.doubt ? "Check it" : "Change"}</Go>
                    </p>
                    <p className="told__line">{told.note.reminderText}</p>
                    {told.doubt ? <p className="told__off">{doubtWords(told.doubt)}</p> : null}
                  </div>
                ) : null}
                {clips.length > 0 || (lines !== null && !told) ? (
                  <div className="say__do">
                    {clips.length > 0 ? (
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
                    ) : null}
                    {lines !== null && !told ? (
                      <Go className="btn btn--us" href={tellHref}>
                        Tell a player
                      </Go>
                    ) : null}
                  </div>
                ) : null}
                <Go className="why" href={show === "why" ? habitHref : whyHref}>
                  {show === "why" ? "Back to the map" : `Why we say this: ${habit.rounds_seen} of ${habit.eligible_rounds} rounds`}
                </Go>
              </>
            )}
          </div>
        </div>

        {show === "why" ? (
          <HabitWhy at={walk.at} map={map} habit={habit} clips={clips} crowdInfo={crowdInfo} />
        ) : show === "clip" && clips.length > 0 ? (
          <ClipPanel
            key={clipKey}
            playerName={habit.player.name}
            clips={clips}
            initialClipId={clipId}
            clipHref={(cId) => hrefOf({ ...walk.at, map, habit: habit.player.id, show: "clip", clip: cId })}
            onClip={(cId) => setShownClip({ key: clipKey, id: cId })}
          />
        ) : close === undefined && habit.spot ? (
          <div className="near" />
        ) : close && habit.spot && show !== "map" ? (
          <CloseUp habit={habit} crowd={crowd} showPieces={crowdInfo.pieces} assets={assets} map={close} href={show === "tell" ? null : wholeHref} />
        ) : (
          <MapPicture habit={habit} crowd={crowd} showPieces={crowdInfo.pieces} assets={assets} whole={close && habit.spot && show === "map" ? { map: close, back: habitHref } : undefined} />
        )}
      </div>
      <Steps
        back={back}
        next={next}
        faces={<Faces at={walk.at} map={map} habits={mapHabits} current={habit.player.id} assets={assets} />}
      />
    </Frame>
  );
}
