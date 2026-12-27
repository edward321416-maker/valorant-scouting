import { useMemo } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { modelSrc } from "./MapPicture";
import { layClose, type CloseMap } from "./close";
import type { Box, Point } from "./marks";
import type { PathCrowd } from "./matchPath";
import { mapName } from "./names";
import { Go } from "./parts";
import { useMapSize } from "./useMapSize";

export const closeSrc = (map: string) => `${import.meta.env.BASE_URL}models/close/${map}.webp`;

const at = ({ x, y }: Point) => ({ left: x, top: y });
const square = (side: number) => ({ width: side, height: side });
const box = ([left, top, right, bottom]: Box) => ({ left, top, width: right - left, height: bottom - top });

export function CloseUp({ habit, crowd, showPieces, assets, map, href }: {
  habit: Habit;
  crowd: PathCrowd | null | undefined;
  showPieces: boolean;
  assets: PrepAssets | null;
  map: CloseMap;
  href: string | null;
}) {
  const { ref, w, h, em } = useMapSize(true, href === null);
  const pin = habit.spot;
  const layout = useMemo(
    () => pin && w > 0 && h > 0
      ? layClose({ w, h, em, map, place: habit.area, pin, rounds: pin.points?.map(([u, v]) => ({ u, v })) ?? [] })
      : null,
    [w, h, em, map, habit.area, pin],
  );
  if (!assets || !pin || !layout) return <div className="near" ref={ref} />;

  const { pic, names, font, stalk, foot, dots, dot, face, frame, line } = layout;
  const minimap = assets.maps[habit.map]?.minimap;
  const photo = assets.agentIcon[habit.agent.toLowerCase()];
  const label = `${mapName(habit.map)} close up: ${habit.player.name} at ${habit.area}${dots.length ? ", one dot per round" : ""}`;
  const picture = { ...at(pic), width: pic.w, height: pic.h };
  const plan = (
    <>
      {minimap ? <img src={minimap} alt="" /> : null}
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <polygon className="near__frame" points={frame.map(({ u, v }) => `${u * 100},${v * 100}`).join(" ")} />
        {showPieces ? crowd?.example?.mates.slice(0, 4).map(([u, v], i) => (
          <circle key={i} className="near__mate" cx={u * 100} cy={v * 100} r="2.1" />
        )) : null}
        <circle className="near__pin" cx={pin.u * 100} cy={pin.v * 100} r="2.9" />
      </svg>
    </>
  );

  return (
    <div className={map.own ? "near" : "near near--plan"} ref={ref}>
      <div className="near__map" role="img" aria-label={label}>
        {map.own ? (
          <>
            <img src={modelSrc(habit.map)} alt="" style={picture} />
            <img src={closeSrc(habit.map)} alt="" style={picture} />
          </>
        ) : minimap ? <img src={minimap} alt="" style={picture} /> : null}
        {names.map((name) => (
          <b key={name.text} className={name.own ? "near__name near__name--own" : "near__name"} style={{ ...at(name), fontSize: font }}>
            {name.text}
          </b>
        ))}
        <i className="near__stalk" style={{ left: foot.x, top: foot.y - stalk.long, height: stalk.long, transform: `rotate(${stalk.lean}deg)` }} />
        {dots.map((point, i) => <i key={i} className="dot" style={{ ...at(point), ...square(dot) }} />)}
        <span className="near__face" style={{ ...at(face), ...square(2 * face.r - 0.32 * em) }}>
          {photo ? <img src={photo} alt="" /> : habit.player.name.charAt(0).toUpperCase()}
        </span>
      </div>
      {href ? (
        <Go className="near__plan" style={box(layout.plan)} href={href}>{plan}<span>Whole map</span></Go>
      ) : (
        <div className="near__plan" style={box(layout.plan)} aria-hidden="true">{plan}</div>
      )}
      {line ? (
        <p className="near__line" style={{ left: line[0], top: line[1], height: line[3] - line[1] }}>
          <i className="dot" style={square(Math.min(dot, em))} />One dot per round
        </p>
      ) : null}
    </div>
  );
}
