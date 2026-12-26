// The map (our model of it, or the flat minimap) with the player's mark, the other four and the site letters, placed by marks.ts.
import type { CSSProperties, ReactNode } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { layMarks } from "./marks";
import type { PathCrowd } from "./matchPath";
import { FLAT, modelOf, type Ground } from "./models";
import { mapName } from "./names";
import { Piece } from "./parts";

const n2 = (v: number) => String(Math.round(v * 100) / 100);
/** Our picture of a map: the large one, or the small one for the maps screen. */
export const modelSrc = (map: string, small = false) => `${import.meta.env.BASE_URL}models/${small ? "small/" : ""}${map}.webp`;

/** The map ground (our model when one exists, else the flat minimap) with its box CSS variables. */
export function MapGround({
  map,
  ariaLabel,
  minimap,
  children,
}: {
  map: string;
  ariaLabel: string;
  minimap?: string | null;
  children?: ReactNode;
}) {
  const ground: Ground = modelOf(map) ?? FLAT;
  const style: CSSProperties = ground.box
    ? ({
        "--k": ground.k,
        "--l": ground.box[0],
        "--t": ground.box[1],
        "--r": ground.box[2],
        "--b": ground.box[3],
      } as CSSProperties)
    : ({ "--k": ground.k } as CSSProperties);
  const pic = ground.box ? modelSrc(map) : (minimap ?? null);

  return (
    <div className={ground.box ? "spot spot--model" : "spot"}>
      <div className="spot__map" role="img" aria-label={ariaLabel} style={style}>
        {pic ? <img className="spot__pic" src={pic} alt="" /> : null}
        {children}
      </div>
    </div>
  );
}

export function MapPicture({
  habit,
  crowd,
  showPieces,
  assets,
}: {
  habit: Habit;
  crowd: PathCrowd | null | undefined;
  showPieces: boolean;
  assets: PrepAssets | null;
}) {
  const ariaLabel = `${mapName(habit.map)} from above: ${habit.player.name} at ${habit.area}${
    showPieces ? ", the other four as grey pieces" : ""
  }`;
  const ground = modelOf(habit.map) ?? FLAT;

  // Wait for assets before laying out marks so the player's face (and flat-map site letters) are known on first draw.
  if (!assets || !habit.spot) {
    return <MapGround map={habit.map} ariaLabel={ariaLabel} />;
  }

  const geo = assets.maps[habit.map];
  const minimap = geo?.minimap ?? null;
  const sites = ground.sites ?? (geo?.sites ?? []).map((s) => ({ letter: s.letter, x: s.u * 100, y: s.v * 100 }));
  const others =
    showPieces && crowd?.example ? crowd.example.mates.map(([u, v]) => ground.at(u, v)) : [];
  const layout = layMarks({
    ...ground,
    foot: ground.at(habit.spot.u, habit.spot.v),
    place: habit.area,
    others,
    sites,
  });
  const sortedOthers = [...layout.others].sort((a, b) => a.y - b.y);
  const faceIcon = assets.agentIcon[habit.agent.toLowerCase()];

  return (
    <MapGround map={habit.map} ariaLabel={ariaLabel} minimap={minimap}>
      {layout.sites.map((s) => (
        <span key={s.letter} className="spot__site" style={{ left: `${n2(s.x)}%`, top: `${n2(s.y / ground.tall)}%` }}>
          {s.letter}
        </span>
      ))}
      {sortedOthers.map((p, i) => (
        <span key={i} className="spot__piece" style={{ left: `${n2(p.x)}%`, top: `${n2(p.y / ground.tall)}%` }}>
          <Piece />
        </span>
      ))}
      <div
        className={`mark mark--${layout.label}`}
        style={
          {
            left: `${n2(layout.foot.x)}%`,
            top: `${n2(layout.foot.y / ground.tall)}%`,
            "--right": n2(layout.face.right),
            "--up": n2(layout.face.up),
            "--stalk": n2(layout.face.stalk),
            "--lean": n2(layout.face.lean),
          } as CSSProperties
        }
      >
        <span className="mark__foot" />
        <span className="mark__stalk" />
        <b className="mark__place">{habit.area}</b>
        <span className="mark__face">
          {faceIcon ? <img src={faceIcon} alt="" /> : habit.player.name.charAt(0).toUpperCase()}
        </span>
      </div>
    </MapGround>
  );
}
