// The map (our model of it, or the flat minimap) with the player's mark, the other four and the site letters, placed by marks.ts.
import { useLayoutEffect, useMemo, type CSSProperties, type ReactNode, type Ref } from "react";
import { MapArt } from "../components/MapArt";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { roomNames, type CloseMap } from "./close";
import { layMarks, layNames, type LabelSide, type MarkLayout, type Point } from "./marks";
import type { PathCrowd } from "./matchPath";
import { FLAT, modelOf, type Ground } from "./models";
import { mapName } from "./names";
import { Go, Piece } from "./parts";
import { useMapSize } from "./useMapSize";

export const n2 = (v: number) => String(Math.round(v * 100) / 100);
/** Our picture of a map, for showing a place on it. */
export const modelSrc = (map: string) => `${import.meta.env.BASE_URL}models/${map}.webp`;

/** A map to choose, on a shelf (`map__pic`) or above a column (`board__pic`): Riot's own picture of it, which players know
 *  from the loading screen. `local` = there is match data, so there may be a small copy of the picture beside it. */
export function MapThumb({ map, kind, assets, local }: { map: string; kind: "map" | "board"; assets: PrepAssets | null; local: boolean }) {
  const fallback = kind === "map" ? <span className="stand__code" aria-hidden="true">{mapName(map).slice(0, 2)}</span> : null;
  return (
    <span className={`${kind}__pic`}>
      <MapArt map={map} assets={assets} className="" local={local} fallback={fallback} />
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
  dark = false,
  back,
  mapRef,
  children,
}: {
  map: string;
  ariaLabel: string;
  minimap?: string | null;
  k?: number;
  dark?: boolean;
  back?: string;
  mapRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const ground: Ground = (dark ? null : modelOf(map)) ?? FLAT;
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
    <div className={ground.box ? "spot spot--model" : dark ? "spot spot--dark" : "spot"}>
      <div className="spot__map" ref={mapRef} role="img" aria-label={ariaLabel} style={style}>
        {pic ? <img className="spot__pic" src={pic} alt="" /> : null}
        {children}
      </div>
      {back ? <Go className="spot__back" href={back}>Close up</Go> : null}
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

/** Keep the corner button clear of the marks and room names, including on narrow maps. */
function clearBackButton(map: HTMLDivElement | null) {
  const back = map?.nextElementSibling;
  if (!map || !(back instanceof HTMLElement)) return;
  const marks = [...map.querySelectorAll(".mark__foot, .mark__stalk, .mark__face, .mark__place, .spot__piece, .spot__name")]
    .map((mark) => mark.getBoundingClientRect());
  for (const corner of ["", "left", "top", "top left"]) {
    back.dataset.corner = corner;
    const b = back.getBoundingClientRect();
    if (!marks.some((m) => b.left < m.right && b.right > m.left && b.top < m.bottom && b.bottom > m.top)) return;
  }
  back.dataset.corner = "";
}

export function MapPicture({
  habit,
  crowd,
  showPieces,
  assets,
  whole,
}: {
  habit: Habit;
  crowd: PathCrowd | null | undefined;
  showPieces: boolean;
  assets: PrepAssets | null;
  whole?: { map: CloseMap; back: string };
}) {
  const ariaLabel = `${mapName(habit.map)} from above: ${habit.player.name} at ${habit.area}${
    showPieces ? ", the other four as grey pieces" : ""
  }`;
  const dark = whole !== undefined && !whole.map.own;
  const ground = (dark ? null : modelOf(habit.map)) ?? FLAT;
  const { ref, w } = useMapSize(Boolean(whole));
  const closeMap = whole?.map;
  const rooms = useMemo(() => closeMap ? roomNames(closeMap) : [], [closeMap]);
  useLayoutEffect(() => {
    if (whole) clearBackButton(ref.current);
  });

  // Wait for assets before laying out marks so the player's face (and flat-map site letters) are known on first draw.
  if (!assets || !habit.spot) {
    return <MapGround map={habit.map} ariaLabel={ariaLabel} dark={dark} back={whole?.back} mapRef={ref} />;
  }

  const geo = assets.maps[habit.map];
  const minimap = geo?.minimap ?? null;
  const sites = whole ? [] : ground.sites ?? (geo?.sites ?? []).map((s) => ({ letter: s.letter, x: s.u * 100, y: s.v * 100 }));
  const others =
    showPieces && crowd?.example ? crowd.example.mates.map(([u, v]) => ground.at(u, v)) : [];
  const input = {
    ...ground,
    foot: ground.at(habit.spot.u, habit.spot.v),
    place: habit.area,
    others,
    sites,
  };
  const layout = layMarks(input);
  const names = whole && w > 0 ? layNames(input, layout, rooms, Math.max(dark ? 1.9 : 1.5, 1100 / w)) : [];
  const sortedOthers = [...layout.others].sort((a, b) => a.y - b.y);
  const faceIcon = assets.agentIcon[habit.agent.toLowerCase()];

  return (
    <MapGround map={habit.map} ariaLabel={ariaLabel} minimap={minimap} dark={dark} back={whole?.back} mapRef={ref}>
      {names.map((p) => (
        <b key={p.text} className="spot__name" style={{ left: `${n2(p.x)}%`, top: `${n2(p.y / ground.tall)}%` }}>
          {p.text}
        </b>
      ))}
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
