import type { MapReport, Tendency } from "../types";
import type { GameAssets } from "../data";
import { pct } from "../data";
import { MIN_GAMES, gamesLabel, splitByGames } from "../patterns";
import { AgentChip } from "./Agent";
import { useTooltip } from "./Tooltip";

const SITE_VAR: Record<string, string> = { a: "var(--site-a)", b: "var(--site-b)", c: "var(--site-c)" };

export function StatTiles({ m }: { m: MapReport }) {
  const tiles = [
    { label: "Games", value: String(m.n_games), sub: `${m.n_wins} won` },
    { label: "Attack rounds won", value: `${pct(m.rounds.attack.won, m.rounds.attack.played)}%`, sub: `${m.rounds.attack.won}/${m.rounds.attack.played}` },
    { label: "Defense rounds won", value: `${pct(m.rounds.defense.won, m.rounds.defense.played)}%`, sub: `${m.rounds.defense.won}/${m.rounds.defense.played}` },
    { label: "Pistols won", value: `${pct(m.pistol.won, m.pistol.played)}%`, sub: `${m.pistol.won}/${m.pistol.played}` },
  ];
  return (
    <div className="tiles">
      {tiles.map((t) => (
        <div className="tile" key={t.label}>
          <div className="tile__label">{t.label}</div>
          <div className="tile__value">{t.value}</div>
          <div className="tile__sub muted">{t.sub}</div>
        </div>
      ))}
    </div>
  );
}

export function CompList({ m, assets }: { m: MapReport; assets: GameAssets | null }) {
  return (
    <section className="card">
      <header className="card__head">
        <h2>Expected compositions</h2>
        <p className="muted">What they locked on this map, most often first.</p>
      </header>
      <ol className="comps">
        {m.comps.map((c, i) => (
          <li key={c.agents.join("-")} className={i === 0 ? "comp comp--top" : "comp"}>
            <div className="agents">
              {c.agents.map((a) => (
                <AgentChip key={a} agent={a} assets={assets} />
              ))}
            </div>
            <div className="comp__stats">
              <strong>{pct(c.n_games, m.n_games)}%</strong>
              <span className="muted">
                {c.n_games} of {m.n_games} games · {c.n_wins}–{c.n_games - c.n_wins}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SitePlan({ m }: { m: MapReport }) {
  const tip = useTooltip();
  const p = m.plants;
  const entries = Object.entries(p.sites);
  let x = 0;
  return (
    <section className="card">
      <header className="card__head">
        <h2>Attack: where they plant</h2>
        <p className="muted">
          Spike planted in {p.n_plants} of {p.n_attack_rounds} attack rounds ({pct(p.n_plants, p.n_attack_rounds)}%).
        </p>
      </header>
      <div
        className="segbar"
        role="img"
        aria-label={entries.map(([s, n]) => `${s.toUpperCase()} ${pct(n, p.n_plants)}%`).join(", ")}
      >
        {entries.map(([site, n]) => {
          const w = (100 * n) / p.n_plants;
          const left = x;
          x += w;
          if (n === 0) return null;
          return (
            <div
              key={site}
              className="segbar__part"
              style={{ left: `${left}%`, width: `calc(${w}% - 2px)`, background: SITE_VAR[site] }}
              onPointerMove={(e) => tip.show(e, `${site.toUpperCase()} site: ${n} plants (${pct(n, p.n_plants)}%)`)}
              onPointerLeave={tip.hide}
            >
              {w > 12 ? `${site.toUpperCase()} ${pct(n, p.n_plants)}%` : ""}
            </div>
          );
        })}
      </div>
      <div className="legend">
        {entries.map(([site, n]) => (
          <span key={site}>
            <i style={{ background: SITE_VAR[site] }} /> {site.toUpperCase()} site · {n}
          </span>
        ))}
      </div>
      <dl className="facts">
        <div>
          <dt>Median plant</dt>
          <dd>{p.plant_time_s.median} s</dd>
        </div>
        <div>
          <dt>Middle half of plants</dt>
          <dd>
            {p.plant_time_s.p25}–{p.plant_time_s.p75} s
          </dd>
        </div>
      </dl>
      {tip.node}
    </section>
  );
}

export function TendencyList({ items }: { items: Tendency[] }) {
  if (items.length === 0) return <p className="muted">No pattern repeats often enough to call out.</p>;
  const { solid, thin } = splitByGames(items);
  return (
    <>
      {solid.length ? <TendencyItems items={solid} /> : null}
      {thin.length ? (
        <div className="tendencies-thin">
          <h3 className="tendencies__group">Seen in fewer than {MIN_GAMES} games</h3>
          <TendencyItems items={thin} />
        </div>
      ) : null}
    </>
  );
}

function TendencyItems({ items }: { items: Tendency[] }) {
  return (
    <ul className="tendencies">
      {items.map((t) => {
        const games = gamesLabel(t);
        return (
          <li key={t.id} className="tendency">
            <span className={`side-tag side-tag--${t.side}`}>{t.side === "both" ? "Both sides" : t.side === "attack" ? "Attack" : "Defense"}</span>
            <span className="tendency__text">
              {t.text}
              {games ? <span className="tendency__games muted small"> · {games}</span> : null}
            </span>
            <span className="tendency__count">
              <strong>{pct(t.n, t.of)}%</strong>
              <span className="muted"> {t.n}/{t.of}</span>
            </span>
            <span className="meter" aria-hidden>
              <span style={{ width: `${pct(t.n, t.of)}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
