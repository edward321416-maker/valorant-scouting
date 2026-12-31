// What the row under the veto cards says. Pure: the screen only draws it.
import { agentName, mapName } from "./names.ts";
import { percentOf } from "./roundRules.ts";
import type { OpponentAgents } from "./screenRecord.ts";

export interface AgentLine {
  agent: string;
  name: string;
  /** Whole percent of the games with this agent that were won, the map card's rounding. */
  pct: number;
  /** Games with this agent. */
  played: number;
  /** "83%": shown in the text colour. */
  rate: string;
  /** " · 6 G": shown in the muted colour. */
  games: string;
  /** What a screen reader hears after the name: "won 5 of 6 games". */
  spoken: string;
}

/** "83% · 6 G" cut in the two parts the row draws, and the words for a screen reader. */
export function agentLine(agent: string, played: number, won: number): AgentLine {
  const pct = percentOf(won, played);
  return { agent, name: agentName(agent), pct, played, rate: `${pct}%`, games: ` · ${played} G`, spoken: `won ${won} of ${gamesWord(played)}` };
}

export type AgentsRow =
  | { kind: "list"; title: string; sub: string; items: AgentLine[] }
  | { kind: "message"; text: string; /** Read by a screen reader before the text, never shown. */ hidden?: string };

export const gamesWord = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;

/** The row for the selected map (or none yet). `use` is the opponent's agents on that map, null when no map is selected. */
export function agentsRow(opponent: string, map: string | null, use: OpponentAgents | null): AgentsRow {
  if (!map || !use) {
    const text = `Select a map to see ${opponent}'s agents there.`;
    return { kind: "message", text };
  }
  if (use.state === "none") {
    const text = `${opponent} has no official games on ${mapName(map)}.`;
    return { kind: "message", text };
  }
  if (use.state === "unavailable") {
    const text = "Agents unavailable for this map.";
    return { kind: "message", text, hidden: `${opponent} on ${mapName(map)}. ` };
  }
  const title = `${opponent} on ${mapName(map)}`;
  const sub = "Win rate with each agent";
  const items = use.agents.map(({ agent, played, won }) => agentLine(agent, played, won));
  return { kind: "list", title, sub, items };
}
