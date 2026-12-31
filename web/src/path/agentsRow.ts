// What the row under the veto cards says. Pure: the screen only draws it.
import { agentName, mapName } from "./names.ts";
import type { OpponentAgents } from "./screenRecord.ts";

export interface AgentLine {
  agent: string;
  name: string;
  /** "3 of 3": games with this agent of the games counted on the map. */
  count: string;
}

export type AgentsRow =
  | { kind: "list"; title: string; sub: string; items: AgentLine[]; say: string }
  | { kind: "message"; text: string; say: string };

export const gamesWord = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;

/** The row for the selected map (or none yet). `use` is the opponent's agents on that map, null when no map is selected. */
export function agentsRow(opponent: string, map: string | null, use: OpponentAgents | null): AgentsRow {
  if (!map || !use) {
    const text = `Select a map to see ${opponent}'s agents there.`;
    return { kind: "message", text, say: text };
  }
  if (use.state === "none") {
    const text = `${opponent} has no official games on ${mapName(map)}.`;
    return { kind: "message", text, say: text };
  }
  if (use.state === "unavailable") {
    const text = "Agents unavailable for this map.";
    return { kind: "message", text, say: `${opponent} on ${mapName(map)}. ${text}` };
  }
  const title = `${opponent} on ${mapName(map)}`;
  const sub = `Agents in ${gamesWord(use.games)}`;
  const items = use.agents.map(({ agent, games }) => ({ agent, name: agentName(agent), count: `${games} of ${use.games}` }));
  return { kind: "list", title, sub, items, say: `${title}. ${sub}: ${items.map((i) => `${i.name} ${i.count}`).join(", ")}.` };
}
