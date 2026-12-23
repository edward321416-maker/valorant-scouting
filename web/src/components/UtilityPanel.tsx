import { useEffect, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import type { MapReport, SetupUtilityEntry, Side, UtilityEntry } from "../types";
import type { GameAssets } from "../data";
import { pct, title } from "../data";
import { setupSpots, utilityVersion } from "../patterns";
import { useTooltip } from "./Tooltip";

const SIDE_COLOR: Record<Side, string> = { attack: "var(--atk)", defense: "var(--def)" };
type Phase = "during" | "before";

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

function sumSetup(entries: SetupUtilityEntry[], size: number) {
  const grid = new Array(size * size).fill(0);
  let casts = 0;
  for (const e of entries) {
    for (const [i, v] of e.grid.cells) grid[i] += v;
    casts += e.n_casts;
  }
  return { grid, casts };
}

const abilityKey = (u: { agent: string; ability: string }) => `${u.agent}|${u.ability}`;

export function UtilityPanel({ m, assets }: { m: MapReport; assets: GameAssets | null }) {
  const [version] = useState(() => utilityVersion(window.location.search));
  const [side, setSide] = useState<Side>("attack");
  const [phase, setPhase] = useState<Phase>("during");
  const [show, setShow] = useState<Record<Phase, boolean>>({ during: true, before: true });
  const [player, setPlayer] = useState("all");
  const [ability, setAbility] = useState("all");
  const [showTable, setShowTable] = useState(false);

  const hasSetup = m.setup_utility !== undefined; // older snapshots (schema 2) have no set-ups: today's view
  const setupAll = m.setup_utility ?? [];

  const onSide = m.utility.filter((u) => u.side === side);
  const byPlayer = player === "all" ? onSide : onSide.filter((u) => u.player_id === player);
  const setupOnSide = setupAll.filter((u) => u.side === side);
  const setupByPlayer = player === "all" ? setupOnSide : setupOnSide.filter((u) => u.player_id === player);
  // The ability list includes abilities that only have set-up rows.
  const abilityCasts = new Map<string, number>();
  for (const u of [...byPlayer, ...setupByPlayer]) abilityCasts.set(abilityKey(u), (abilityCasts.get(abilityKey(u)) ?? 0) + u.n_casts);
  const abilities = [...abilityCasts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  // An ability that is not in the list for this side and player (e.g. after switching side) falls back to all abilities.
  const activeAbility = ability !== "all" && abilities.includes(ability) ? ability : "all";
  useEffect(() => {
    if (activeAbility !== ability) setAbility(activeAbility);
  }, [activeAbility, ability]);
  const selected = activeAbility === "all" ? byPlayer : byPlayer.filter((u) => abilityKey(u) === activeAbility);
  const setupSelected = activeAbility === "all" ? setupByPlayer : setupByPlayer.filter((u) => abilityKey(u) === activeAbility);
  const agg = sum(selected);
  const setup = sumSetup(setupSelected, agg.size);
  const color = SIDE_COLOR[side];

  const showBefore = hasSetup && version === "switch" && phase === "before";

  return (
    <section className="card">
      <header className="card__head">
        <h2>Utility: where and when</h2>
        <p className="muted">
          Positions are where the caster stood when using the ability, not where it landed: GRID does not record that.
          {hasSetup
            ? " Before the round means the buy phase, until the barriers drop; a device that exists once counts only where it stood last."
            : null}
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
        {hasSetup && version === "switch" ? (
          <div className="segmented" role="radiogroup" aria-label="Round phase">
            {(
              [
                ["during", "During the round", agg.casts],
                ["before", "Before the round", setup.casts],
              ] as [Phase, string, number][]
            ).map(([p, label, n]) => (
              <button key={p} role="radio" aria-checked={phase === p} className={phase === p ? "on" : ""} onClick={() => setPhase(p)}>
                {label} <span className="muted small">{n}</span>
              </button>
            ))}
          </div>
        ) : null}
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
          <select value={activeAbility} onChange={(e) => setAbility(e.target.value)}>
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

      {hasSetup && version === "together" ? (
        <>
          <div className="utility-grid">
            <div>
              <Heatmap
                map={m.map}
                minimap={assets?.minimap[m.map]}
                size={agg.size}
                layers={[
                  ...(show.during ? [{ counts: agg.grid, total: agg.casts, outline: false, what: "casts during the round" }] : []),
                  ...(show.before ? [{ counts: setup.grid, total: setup.casts, outline: true, what: "set-up casts before the round" }] : []),
                ]}
                caption={`Cast positions · ${agg.casts} during, ${setup.casts} before the round`}
                color={color}
              />
              <div className="legend legend--toggles" role="group" aria-label="Show on the minimap">
                {(
                  [
                    ["during", "During the round", agg.casts],
                    ["before", "Before the round", setup.casts],
                  ] as [Phase, string, number][]
                ).map(([p, label, n]) => (
                  <button key={p} aria-pressed={show[p]} className={show[p] ? "on" : ""} onClick={() => setShow((s) => ({ ...s, [p]: !s[p] }))}>
                    <i
                      className={p === "before" ? "swatch--outline" : undefined}
                      style={p === "before" ? { borderColor: color } : { background: color }}
                    />{" "}
                    {label}: {p === "before" ? "outlined" : "filled"} · {n}
                  </button>
                ))}
              </div>
            </div>
            <TimingChart
              counts={agg.timing}
              binS={agg.binS}
              color={color}
              plantMedian={side === "attack" ? m.plants.plant_time_s.median : undefined}
              total={agg.casts + setup.casts}
              before={setup.casts}
            />
          </div>
          {showTable ? (
            <>
              <UtilityTable entries={selected} />
              <SetupTable entries={setupSelected} />
            </>
          ) : null}
        </>
      ) : showBefore ? (
        <>
          <div className="utility-grid">
            <Heatmap
              map={m.map}
              minimap={assets?.minimap[m.map]}
              size={agg.size}
              layers={[{ counts: setup.grid, total: setup.casts, outline: false, what: "set-up casts" }]}
              caption={`Set-up positions · ${setup.casts} casts before the round`}
              color={color}
            />
            <SetupList entries={setupSelected} />
          </div>
          {showTable ? <SetupTable entries={setupSelected} /> : null}
        </>
      ) : (
        <>
          <div className="utility-grid">
            <Heatmap
              map={m.map}
              minimap={assets?.minimap[m.map]}
              size={agg.size}
              layers={[{ counts: agg.grid, total: agg.casts, outline: false, what: "casts" }]}
              caption={`Cast positions · ${agg.casts} casts`}
              color={color}
            />
            <TimingChart
              counts={agg.timing}
              binS={agg.binS}
              color={color}
              plantMedian={side === "attack" ? m.plants.plant_time_s.median : undefined}
              total={agg.casts}
            />
          </div>
          {showTable ? <UtilityTable entries={selected} /> : null}
        </>
      )}
    </section>
  );
}

interface Layer {
  counts: number[];
  total: number;
  outline: boolean; // outlined cells (set-ups in the combined view) instead of filled ones
  what: string;
}

function Heatmap(props: { map: string; minimap?: string; size: number; layers: Layer[]; caption: string; color: string }) {
  const { size, layers, color } = props;
  const tip = useTooltip();
  const cell = 100 / size;
  return (
    <figure className="heatmap">
      <figcaption>{props.caption}</figcaption>
      <div className="heatmap__frame">
        {props.minimap ? <img src={props.minimap} alt={`${title(props.map)} minimap`} /> : <div className="heatmap__nomap">{title(props.map)}</div>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Heatmap of cast positions" onPointerLeave={tip.hide}>
          {layers.map((layer, li) => {
            const max = Math.max(1, ...layer.counts);
            return (
              <g key={li}>
                {layer.counts.map((v, i) => {
                  if (v === 0) return null;
                  const x = (i % size) * cell;
                  const y = Math.floor(i / size) * cell;
                  const o = 0.18 + 0.72 * Math.pow(v / max, 0.7);
                  const onMove = (e: RPointerEvent) => tip.show(e, `${v} ${layer.what} here (${pct(v, layer.total)}% of shown ${layer.what})`);
                  return layer.outline ? (
                    <rect
                      key={i}
                      x={x + 0.45}
                      y={y + 0.45}
                      width={cell - 0.9}
                      height={cell - 0.9}
                      rx={0.6}
                      fill="transparent"
                      stroke={color}
                      strokeWidth={0.55}
                      strokeOpacity={Math.min(1, o + 0.2)}
                      onPointerMove={onMove}
                    />
                  ) : (
                    <rect key={i} x={x + 0.1} y={y + 0.1} width={cell - 0.2} height={cell - 0.2} rx={0.6} fill={color} fillOpacity={o} onPointerMove={onMove} />
                  );
                })}
              </g>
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

function TimingChart(props: { counts: number[]; binS: number; color: string; plantMedian?: number; total: number; before?: number }) {
  const { counts, binS, color, plantMedian, total, before } = props;
  const tip = useTooltip();
  const W = 460;
  const H = 240;
  const hasBefore = before !== undefined;
  const beforeW = hasBefore ? 44 : 0; // one "Before" bar left of 0 s, set apart by a gap
  const pad = { l: 36 + beforeW, r: 12, t: 16, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const span = counts.length * binS;
  const max = Math.max(1, ...counts, before ?? 0);
  // Larger steps only for the combined view, whose "Before" bar can be far higher than the others.
  const step = max <= 10 ? 2 : max <= 50 ? 10 : max <= 100 ? 20 : !hasBefore || max <= 250 ? 50 : max <= 500 ? 100 : 250;
  const top = Math.ceil(max / step) * step;
  const yTicks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const bw = Math.min(24, iw / counts.length - 2);
  const x = (s: number) => pad.l + (iw * s) / span;
  const y = (v: number) => pad.t + ih - (ih * v) / top;
  const axisL = 36;

  return (
    <figure className="timing">
      <figcaption>Round time of casts (seconds after barriers drop)</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Histogram of cast times in the round" onPointerLeave={tip.hide}>
        {yTicks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={axisL} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={axisL - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {hasBefore ? (
          <g onPointerMove={(e) => tip.show(e, `Before the round: ${before} set-up casts (${pct(before, total)}%)`)}>
            <rect x={axisL} y={pad.t} width={beforeW - 12} height={ih} fill="transparent" />
            {before > 0 ? (
              <path
                d={roundedTop(axisL + (beforeW - 12 - bw) / 2, y(before), bw, y(0) - y(before), Math.min(4, y(0) - y(before)))}
                fill="transparent"
                stroke={color}
                strokeWidth={1.5}
              />
            ) : null}
            <line className="axis" x1={axisL} x2={axisL + beforeW - 12} y1={y(0)} y2={y(0)} />
            <text className="tick" x={axisL + (beforeW - 12) / 2} y={H - 10} textAnchor="middle">
              Before
            </text>
          </g>
        ) : null}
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

function SetupList({ entries }: { entries: SetupUtilityEntry[] }) {
  const spots = setupSpots(entries);
  return (
    <figure className="setup-list">
      <figcaption>Where they set up (rounds with a set-up there, of rounds played on that agent)</figcaption>
      {spots.length === 0 ? (
        <p className="muted">No ability was set up before the round at least 5 times here.</p>
      ) : (
        <ul className="tendencies">
          {spots.map((s) => (
            <li key={s.key} className="tendency tendency--setup">
              <span className="tendency__text">
                {s.ability} · {s.area}
                <span className="muted small"> · {s.player_name} ({title(s.agent)})</span>
              </span>
              <span className="tendency__count">
                <strong>
                  {s.n}/{s.of}
                </strong>
                <span className="muted small"> rounds</span>
              </span>
              <span className="meter" aria-hidden>
                <span style={{ width: `${pct(s.n, s.of)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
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

function SetupTable({ entries }: { entries: SetupUtilityEntry[] }) {
  const rows = [...entries].sort((a, b) => b.n_casts - a.n_casts);
  return (
    <table className="table table--compact">
      <caption className="muted small">Set up before the round</caption>
      <thead>
        <tr>
          <th>Player</th>
          <th>Agent</th>
          <th>Ability</th>
          <th className="num">Casts</th>
          <th className="num">Rounds used</th>
          <th>Most common area</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((u) => (
          <tr key={`${u.player_id}-${u.ability}-${u.side}`}>
            <td>{u.player_name}</td>
            <td>{title(u.agent)}</td>
            <td>{u.ability}</td>
            <td className="num">{u.n_casts}</td>
            <td className="num">
              {u.n_rounds}/{u.of_rounds}
            </td>
            <td>{u.top_area}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
