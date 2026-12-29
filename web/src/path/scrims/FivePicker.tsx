// Reusable five-agent picker: five large slots on top and all 30 playable agent faces below.
import type { RefObject } from "react";
import type { PrepAssets } from "../../prep/assets";
import { agentName } from "../names";
import { SCRIM_AGENTS } from "./agents";
import type { FivePickerState, FiveSlot } from "./form";
import type { ScrimAgent } from "./model";

const SLOTS: readonly FiveSlot[] = [0, 1, 2, 3, 4];

export function FivePicker({
  state,
  onSelectSlot,
  onPickAgent,
  assets,
  firstSlotRef,
  describedBy,
}: {
  state: FivePickerState;
  onSelectSlot: (slot: FiveSlot) => void;
  onPickAgent: (agent: ScrimAgent) => void;
  assets: PrepAssets | null;
  firstSlotRef?: RefObject<HTMLButtonElement | null>;
  describedBy?: string;
}) {
  return (
    <div className="scrim-picker">
      <div className="scrim-slots" role="group" aria-label="Selected five agents" aria-describedby={describedBy}>
        {SLOTS.map((slot) => {
          const agent = state.slots[slot];
          const name = agent ? agentName(agent) : `Agent ${slot + 1}`;
          const portrait = agent ? (assets?.agentPortrait[agent] ?? assets?.agentIcon[agent] ?? null) : null;
          const active = state.active === slot;
          const cls = active ? "scrim-slot scrim-slot--active" : "scrim-slot";
          return (
            <button
              key={slot}
              ref={slot === 0 ? firstSlotRef : undefined}
              type="button"
              className={cls}
              aria-pressed={active}
              aria-label={agent ? `${name}, slot ${slot + 1}` : `Empty slot ${slot + 1}`}
              onClick={() => onSelectSlot(slot)}
            >
              <span className="scrim-slot__pic">
                {portrait ? (
                  <img src={portrait} alt="" />
                ) : (
                  <span className="scrim-slot__empty">{agent ? name.slice(0, 2) : "+"}</span>
                )}
              </span>
              <span className={agent ? "scrim-slot__name" : "scrim-slot__name scrim-slot__name--empty"}>
                {agent ? name : "Empty"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="scrim-roster" role="group" aria-label="All playable agents">
        {SCRIM_AGENTS.map((entry) => {
          const picked = state.slots.includes(entry.key);
          const icon = assets?.agentIcon[entry.key] ?? null;
          const cls = picked ? "scrim-roster__btn scrim-roster__btn--picked" : "scrim-roster__btn";
          return (
            <button
              key={entry.key}
              type="button"
              className={cls}
              aria-pressed={picked}
              aria-label={entry.name}
              title={entry.name}
              onClick={() => onPickAgent(entry.key)}
            >
              {icon ? <img src={icon} alt="" /> : <span>{entry.name.slice(0, 2)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
