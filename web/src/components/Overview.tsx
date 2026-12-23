import type { TeamReport } from "../types";
import type { GameAssets } from "../data";
import { pct, title } from "../data";
import { AgentChip } from "./Agent";
import { TendencyList } from "./MapSections";
import { MIN_GAMES, strongestReads } from "../patterns";
import { useTooltip } from "./Tooltip";

function Rate({ n, of }: { n: number; of: number }) {
  return (
    <td className="num">
      <strong>{pct(n, of)}%</strong>
      <span className="muted"> {n}/{of}</span>
    </td>
  );
}

export function Overview({
  team,
  assets,
  onOpenMap,
}: {
  team: TeamReport;
  assets: GameAssets | null;
  onOpenMap: (map: string) => void;
}) {
  const tip = useTooltip();
  const maxGames = Math.max(...team.maps.map((m) => m.n_games));
  const reads = strongestReads(team.maps.flatMap((m) => m.tendencies.map((t) => ({ ...t, text: `${title(m.map)}: ${t.text}` }))));

  return (
    <div className="stack">
      <section className="card">
        <header className="card__head">
          <h2>Map pool</h2>
          <p className="muted">Maps this team played, most played first. Click a map for its plan.</p>
        </header>
        <table className="table">
          <thead>
            <tr>
              <th>Map</th>
              <th>Games</th>
              <th className="num">Map wins</th>
              <th className="num">Attack rounds</th>
              <th className="num">Defense rounds</th>
              <th className="num">Pistols</th>
              <th>Most played comp</th>
            </tr>
          </thead>
          <tbody>
            {team.maps.map((m) => (
              <tr key={m.map} className="row-link" onClick={() => onOpenMap(m.map)}>
                <td>
                  <button className="linklike" onClick={() => onOpenMap(m.map)}>
                    {title(m.map)}
                  </button>
                </td>
                <td>
                  <svg
                    width={140}
                    height={16}
                    role="img"
                    aria-label={`${m.n_games} games`}
                    onPointerMove={(e) => tip.show(e, `${title(m.map)}: ${m.n_games} games played`)}
                    onPointerLeave={tip.hide}
                  >
                    <rect className="bar" x={0} y={2} width={Math.max(4, (110 * m.n_games) / maxGames)} height={12} rx={3} />
                    <text className="bar-label" x={(110 * m.n_games) / maxGames + 6} y={12}>
                      {m.n_games}
                    </text>
                  </svg>
                </td>
                <Rate n={m.n_wins} of={m.n_games} />
                <Rate n={m.rounds.attack.won} of={m.rounds.attack.played} />
                <Rate n={m.rounds.defense.won} of={m.rounds.defense.played} />
                <Rate n={m.pistol.won} of={m.pistol.played} />
                <td>
                  <span className="agents">
                    {m.comps[0].agents.map((a) => (
                      <AgentChip key={a} agent={a} assets={assets} compact />
                    ))}
                  </span>
                  <span className="muted small"> {m.comps[0].n_games}/{m.n_games} games</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {tip.node}
      </section>

      <section className="card">
        <header className="card__head">
          <h2>Strongest reads</h2>
          <p className="muted">
            The most consistent habits across all maps (at least 8 eligible rounds or games), those seen in {MIN_GAMES} or more
            games first.
          </p>
        </header>
        <TendencyList items={reads} />
      </section>
    </div>
  );
}
