import { useState } from "react";
import type { MapReport, Side, UtilityEntry } from "../types";
import type { GameAssets } from "../data";
import { pct, title } from "../data";
import { useTooltip } from "./Tooltip";

const SIDE_COLOR: Record<Side, string> = { attack: "var(--atk)", defense: "var(--def)" };

function sum(entries: UtilityEntry[]) {
  const size = entries[0]?.grid.size ?? 24;
  const bins = entries[0]?.timing.counts.length ?? 20;
  const grid = new Array(size * size).fill(0);
  const timing = new Array(bins).fill(0);
  let casts = 0;
  for (const e of entries) {
    for (const [i, v] of e.grid.cells) grid[i] += v;
    e.timing.counts.forEach((v, i) => (timing[i] += v));
    casts += e.n_casts;
  }
  return { size, grid, timing, binS: entries[0]?.timing.bin_s ?? 5, casts };
}

export function UtilityPanel({ m, assets }: { m: MapReport; assets: GameAssets | null }) {
  const [side, setSide] = useState<Side>("attack");
  const [player, setPlayer] = useState("all");
  const [ability, setAbility] = useState("all");
  const [showTable, setShowTable] = useState(false);

  const onSide = m.utility.filter((u) => u.side === side);
  const byPlayer = player === "all" ? onSide : onSide.filter((u) => u.player_id === player);
  const abilityCasts = new Map<string, number>();
  for (const u of byPlayer) abilityCasts.set(`${u.agent}|${u.ability}`, (abilityCasts.get(`${u.agent}|${u.ability}`) ?? 0) + u.n_casts);
  const abilities = [...abilityCasts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const selected = ability === "all" ? byPlayer : byPlayer.filter((u) => `${u.agent}|${u.ability}` === ability);
  const agg = sum(selected);


  return (
    <section className="card">
      <header className="card__head">
        <h2>Utility: where and when</h2>
        <p className="muted">
          Where the caster stood when using the ability, and how long into the round. GRID does not record where utility
          lands.
        </p>
      </header>

      <div className="filters" role="group" aria-label="Utility filters">
        <div className="segmented" role="radiogroup" aria-label="Side">
          {(["attack", "defense"] as Side[]).map((s) => (
            <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
              <i style={{ background: SIDE_COLOR[s] }} /> {s === "attack" ? "Attack" : "Defense"}
            </button>
          ))}
        </div>
        <label>
          Player
          <select
            value={player}
            onChange={(e) => {
              setPlayer(e.target.value);
              setAbility("all");
            }}
          >
            <option value="all">All players</option>
            {m.players.map((p) => (
              <option key={p.player_id} value={p.player_id}>
                {p.name} ({p.agents.map((a) => title(a.agent)).join(", ")})
              </option>
            ))}
          </select>
        </label>
        <label>
          Ability
          <select value={ability} onChange={(e) => setAbility(e.target.value)}>
            <option value="all">All abilities</option>
            {abilities.map((k) => {
              const [agent, name] = k.split("|");
              return (
                <option key={k} value={k}>
                  {name} ({title(agent)})
                </option>
              );
            })}
          </select>
        </label>
        <button className="ghost" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
          {showTable ? "Hide table" : "Show table"}
        </button>
      </div>

      <div className="utility-grid">
        <Heatmap
          map={m.map}
          minimap={assets?.minimap[m.map]}
          size={agg.size}
          counts={agg.grid}
          total={agg.casts}
          color={SIDE_COLOR[side]}
        />
        <TimingChart
          counts={agg.timing}
          binS={agg.binS}
          color={SIDE_COLOR[side]}
          plantMedian={side === "attack" ? m.plants.plant_time_s.median : undefined}
          total={agg.casts}
        />
      </div>

      {showTable ? <UtilityTable entries={selected} /> : null}
    </section>
  );
}

function Heatmap(props: { map: string; minimap?: string; size: number; counts: number[]; total: number; color: string }) {
  const { size, counts, total, color } = props;
  const tip = useTooltip();
  const max = Math.max(1, ...counts);
  const cell = 100 / size;
  return (
    <figure className="heatmap">
      <figcaption>
        Cast positions · {total} casts
      </figcaption>
      <div className="heatmap__frame">
        {props.minimap ? <img src={props.minimap} alt={`${title(props.map)} minimap`} /> : <div className="heatmap__nomap">{title(props.map)}</div>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Heatmap of cast positions" onPointerLeave={tip.hide}>
          {counts.map((v, i) => {
            if (v === 0) return null;
            const x = (i % size) * cell;
            const y = Math.floor(i / size) * cell;
            return (
              <rect
                key={i}
                x={x + 0.1}
                y={y + 0.1}
                width={cell - 0.2}
                height={cell - 0.2}
                rx={0.6}
                fill={color}
                fillOpacity={0.18 + 0.72 * Math.pow(v / max, 0.7)}
                onPointerMove={(e) => tip.show(e, `${v} casts here (${pct(v, total)}% of shown casts)`)}
              />
            );
          })}
        </svg>
      </div>
      <div className="scale" aria-hidden>
        <span className="muted small">fewer</span>
        <span className="scale__ramp" style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${color} 18%, transparent), ${color})` }} />
        <span className="muted small">more</span>
      </div>
      {tip.node}
    </figure>
  );
}

function TimingChart(props: { counts: number[]; binS: number; color: string; plantMedian?: number; total: number }) {
  const { counts, binS, color, plantMedian, total } = props;
  const tip = useTooltip();
  const W = 460;
  const H = 240;
  const pad = { l: 36, r: 12, t: 16, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const span = counts.length * binS;
  const max = Math.max(1, ...counts);
  const step = max <= 10 ? 2 : max <= 50 ? 10 : max <= 100 ? 20 : 50;
  const top = Math.ceil(max / step) * step;
  const yTicks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const bw = Math.min(24, iw / counts.length - 2);
  const x = (s: number) => pad.l + (iw * s) / span;
  const y = (v: number) => pad.t + ih - (ih * v) / top;

  return (
    <figure className="timing">
      <figcaption>Round time of casts (seconds after barriers drop)</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Histogram of cast times in the round" onPointerLeave={tip.hide}>
        {yTicks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={pad.l - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {counts.map((v, i) => {
          const cx = x(i * binS) + (iw / counts.length - bw) / 2;
          const h = Math.max(0, y(0) - y(v));
          return (
            <g key={i} onPointerMove={(e) => tip.show(e, `${i * binS}–${(i + 1) * binS} s: ${v} casts (${pct(v, total)}%)`)}>
              <rect x={x(i * binS)} y={pad.t} width={iw / counts.length} height={ih} fill="transparent" />
              {v > 0 ? <path d={roundedTop(cx, y(v), bw, h, Math.min(4, h))} fill={color} /> : null}
            </g>
          );
        })}
        <line className="axis" x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
        {Array.from({ length: span / 20 + 1 }, (_, i) => i * 20).map((s) => (
          <text key={s} className="tick" x={x(s)} y={H - 10} textAnchor="middle">
            {s}s
          </text>
        ))}
        {plantMedian !== undefined && plantMedian < span ? (
          <g>
            <line className="refline" x1={x(plantMedian)} x2={x(plantMedian)} y1={pad.t} y2={y(0)} />
            <text className="reflabel" x={x(plantMedian) + 4} y={pad.t + 10}>
              median plant {plantMedian}s
            </text>
          </g>
        ) : null}
      </svg>
      {tip.node}
    </figure>
  );
}

// Column with 4px rounded top corners, square at the baseline.
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

function UtilityTable({ entries }: { entries: UtilityEntry[] }) {
  const rows = [...entries].sort((a, b) => b.n_casts - a.n_casts);
  return (
    <table className="table table--compact">
      <thead>
        <tr>
          <th>Player</th>
          <th>Agent</th>
          <th>Ability</th>
          <th className="num">Casts</th>
          <th className="num">Rounds used</th>
          <th>Most common area</th>
          <th className="num">Peak time</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((u) => {
          const peak = u.timing.counts.indexOf(Math.max(...u.timing.counts));
          return (
            <tr key={`${u.player_id}-${u.ability}-${u.side}`}>
              <td>{u.player_name}</td>
              <td>{title(u.agent)}</td>
              <td>{u.ability}</td>
              <td className="num">{u.n_casts}</td>
              <td className="num">{u.n_rounds}</td>
              <td>{u.top_area}</td>
              <td className="num">
                {peak * u.timing.bin_s}–{(peak + 1) * u.timing.bin_s} s
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
