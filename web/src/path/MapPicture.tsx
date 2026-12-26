// Top-down map with the player's mark, optional teammate pieces and site letters placed by marks.ts.
import type { CSSProperties } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { layMarks } from "./marks";
import type { PathCrowd } from "./matchPath";
import { mapName } from "./names";
import { Piece } from "./parts";

const K = 1.28;
const n2 = (v: number) => String(Math.round(v * 100) / 100);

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

  // Wait for assets before laying out marks so site letters are known on the first draw and nothing shifts later.
  if (!assets || !habit.spot) {
    return (
      <div className="spot">
        <div className="spot__map" role="img" aria-label={ariaLabel} style={{ "--k": K } as CSSProperties} />
      </div>
    );
  }

  const geo = assets.maps[habit.map];
  const minimap = geo?.minimap ?? null;
  const sites = (geo?.sites ?? []).map((s) => ({ letter: s.letter, x: s.u * 100, y: s.v * 100 }));
  const others =
    showPieces && crowd?.example ? crowd.example.mates.map(([u, v]) => ({ x: u * 100, y: v * 100 })) : [];
  const layout = layMarks({
    h: 100,
    k: K,
    foot: { x: habit.spot.u * 100, y: habit.spot.v * 100 },
    place: habit.area,
    others,
    sites,
  });
  const sortedOthers = [...layout.others].sort((a, b) => a.y - b.y);
  const faceIcon = assets.agentIcon[habit.agent.toLowerCase()];

  return (
    <div className="spot">
      <div className="spot__map" role="img" aria-label={ariaLabel} style={{ "--k": K } as CSSProperties}>
        {minimap ? <img className="spot__pic" src={minimap} alt="" /> : null}
        {layout.sites.map((s) => (
          <span key={s.letter} className="spot__site" style={{ left: `${n2(s.x)}%`, top: `${n2(s.y)}%` }}>
            {s.letter}
          </span>
        ))}
        {sortedOthers.map((p, i) => (
          <span key={i} className="spot__piece" style={{ left: `${n2(p.x)}%`, top: `${n2(p.y)}%` }}>
            <Piece />
          </span>
        ))}
        <div
          className={`mark mark--${layout.label}`}
          style={
            {
              left: `${n2(layout.foot.x)}%`,
              top: `${n2(layout.foot.y)}%`,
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
      </div>
    </div>
  );
}
