import { SCRIM_AGENTS } from "./scrims/agents.ts";
import type { ScrimAgent } from "./scrims/model.ts";
import type { Slots } from "./coachPlan.ts";

export const roles = ["Duelist", "Initiator", "Controller", "Sentinel"] as const;
const order = new Map(SCRIM_AGENTS.map(a => [a.key, roles.indexOf(a.role)]));

export function roleOrder(slots: Slots) {
  return [...slots].sort((a, b) => (a ? order.get(a) ?? 4 : 5) - (b ? order.get(b) ?? 4 : 5));
}

// Only new picks can be toggled off. The original five is untouched until confirmation.
export function pickAgent(initial: Slots, preview: Slots, index: number, agent: ScrimAgent): Slots {
  if (initial.includes(agent)) return preview;
  const filling = !initial[index];
  if (filling && preview.includes(agent)) return preview.map(a => a === agent ? null : a);
  const target = filling ? preview[index] ? preview.indexOf(null) : index : index;
  if (target < 0) return preview;
  return preview.map((a, i) => i === target ? agent : a);
}
