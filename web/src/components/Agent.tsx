import type { GameAssets } from "../data";
import { title } from "../data";

export function AgentChip({ agent, assets, compact }: { agent: string; assets: GameAssets | null; compact?: boolean }) {
  const icon = assets?.agentIcon[agent];
  const role = assets?.agentRole[agent];
  return (
    <span className={compact ? "agent agent--compact" : "agent"} title={role ? `${title(agent)} · ${role}` : title(agent)}>
      {icon ? <img src={icon} alt="" width={compact ? 28 : 36} height={compact ? 28 : 36} /> : null}
      {compact ? null : <span>{title(agent)}</span>}
    </span>
  );
}
