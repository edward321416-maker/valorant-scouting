// The map (our model of it, or the flat minimap) with the player's mark, the other four and the site letters, placed by marks.ts.
import type { CSSProperties, ReactNode } from "react";
import { MapArt } from "../components/MapArt";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { layMarks, type LabelSide, type MarkLayout, type Point } from "./marks";
import type { PathCrowd } from "./matchPath";
import { FLAT, modelOf, type Ground } from "./models";
import { mapName } from "./names";
import { Piece } from "./parts";

export const n2 = (v: number) => String(Math.round(v * 100) / 100);
/** Our picture of a map, for showing a place on it. */
export const modelSrc = (map: string) => `${import.meta.env.BASE_URL}models/${map}.webp`;

/** A map to choose, on a shelf (`map__pic`) or above a column (`board__pic`): Riot's own picture of it, which players know
 *  from the loading screen. `local` = there is match data, so there may be a small copy of the picture beside it. */
export function MapThumb({ map, kind, assets, local }: { map: string; kind: "map" | "board"; assets: PrepAssets | null; local: boolean }) {
  return (
    <span className={`${kind}__pic`}>
      <MapArt map={map} assets={assets} className="" local={local} />
    </span>
  );
}

/** The player's mark (foot, stalk, face, optional place/name label and after-match sign). */
export function Mark({
  foot,
  face,
  tall,
  faceIcon,
  fallback,
  label,
  place,
  not,
  children,
}: {
  foot: Point;
  face: MarkLayout["face"];
  tall: number;
  faceIcon?: string | null;
  fallback: string;
  label?: LabelSide;
  place?: string;
  not?: boolean;
  children?: ReactNode;
}) {
  const cls = `${label ? `mark mark--${label}` : "mark"}${not ? " mark--not" : ""}`;
  return (
    <span
      className={cls}
      style={
        {
          left: `${n2(foot.x)}%`,
          top: `${n2(foot.y / tall)}%`,
          "--right": n2(face.right),
          "--up": n2(face.up),
          "--stalk": n2(face.stalk),
          "--lean": n2(face.lean),
        } as CSSProperties
      }
    >
      <span className="mark__foot" />
      <span className="mark__stalk" />
      {place ? <b className="mark__place">{place}</b> : null}
      <span className="mark__face">{faceIcon ? <img src={faceIcon} alt="" /> : fallback}</span>
      {children}
    </span>
  );
}

/** The map ground (our model when one exists, else the flat minimap) with its box CSS variables. */
export function MapGround({
  map,
  ariaLabel,
  minimap,
  k,
  children,
}: {
  map: string;
  ariaLabel: string;
  minimap?: string | null;
  k?: number;
  children?: ReactNode;
}) {
  const ground: Ground = modelOf(map) ?? FLAT;
  const scale = k ?? ground.k;
  const style: CSSProperties = ground.box
    ? ({
        "--k": scale,
        "--l": ground.box[0],
        "--t": ground.box[1],
        "--r": ground.box[2],
        "--b": ground.box[3],
      } as CSSProperties)
    : ({ "--k": scale } as CSSProperties);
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

/** The picture of a map alone, with nobody on it (used when a map has no five or on the after-match maps screen). */
export function BareMap({ map, assets }: { map: string; assets: PrepAssets | null }) {
  const label = `${mapName(map)} from above`;
  if (modelOf(map)) return <MapGround map={map} ariaLabel={label} />;
  const minimap = assets?.maps[map]?.minimap ?? null;
  return <div className="alone">{minimap ? <img src={minimap} alt={label} /> : null}</div>;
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
      <Mark
        foot={layout.foot}
        face={layout.face}
        tall={ground.tall}
        faceIcon={faceIcon}
        fallback={habit.player.name.charAt(0).toUpperCase()}
        label={layout.label}
        place={habit.area}
      />
    </MapGround>
  );
}
