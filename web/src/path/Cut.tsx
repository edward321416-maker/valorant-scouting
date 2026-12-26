// Small window on a map picture around the player to watch: closeCut on the sheet, wideCut on a player's page.
import type { CSSProperties } from "react";
import type { PrepAssets } from "../prep/assets";
import type { PlayerReminder } from "../reminders/approval";
import { closeCut, cutStyle, wideCut } from "./cut";
import { Mark, modelSrc, n2 } from "./MapPicture";
import { FLAT, modelOf } from "./models";
import { mapName } from "./names";

export function Cut({
  line,
  wide,
  assets,
}: {
  line: Pick<PlayerReminder, "map" | "spot" | "area" | "agent" | "opponentPlayer">;
  wide: boolean;
  assets: PrepAssets | null;
}) {
  if (!line.spot) return wide ? null : <span className="cut" aria-hidden="true" />;

  const ground = modelOf(line.map) ?? FLAT;
  const foot = ground.at(line.spot.u, line.spot.v);
  const geo = assets?.maps[line.map];
  const sites = ground.sites ?? (geo?.sites ?? []).map((s) => ({ letter: s.letter, x: s.u * 100, y: s.v * 100 }));
  const cut = wide ? wideCut(ground, foot, line.area, sites) : closeCut(ground, foot);
  const src = ground.box ? modelSrc(line.map) : (geo?.minimap ?? null);
  const label = `${mapName(line.map)} from above: ${line.opponentPlayer}${line.area ? ` at ${line.area}` : ""}`;
  const faceIcon = line.agent ? assets?.agentIcon[line.agent.toLowerCase()] : undefined;
  const cls = ["cut", wide && "cut--wide", ground.box && "cut--model"].filter(Boolean).join(" ");

  return (
    <span className={cls} {...(wide ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <span className="cut__map" style={cutStyle(cut) as CSSProperties}>
        {src ? <img className="spot__pic" src={src} alt="" /> : null}
        {assets
          ? cut.sites.map((s) => (
              <span key={s.letter} className="spot__site" style={{ left: `${n2(s.x)}%`, top: `${n2(s.y / ground.tall)}%` }}>
                {s.letter}
              </span>
            ))
          : null}
        {assets ? (
          <Mark
            foot={foot}
            face={cut.face}
            tall={ground.tall}
            faceIcon={faceIcon}
            fallback={line.opponentPlayer.charAt(0).toUpperCase()}
          />
        ) : null}
      </span>
    </span>
  );
}
