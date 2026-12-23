// The minimap with the habits placed on it. Markers show who (agent portrait) and labels say who, what and how
// often, placed so that no label covers another label, a marker, a site letter or the frame.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { title } from "../data";
import type { PrepAssets } from "./assets";
import { abilityIconOf } from "./assets";
import { type Box, lettersClearOf, nearestOnBox, overlaps, placeLabels, placeSiteTags, type Mark } from "./layout";
import type { Habit } from "./model";
import { abilityName, habitId } from "./model";

/** Size of the largest square that fits the element. */
export function useSquare<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(Math.floor(Math.min(el.clientWidth, el.clientHeight))));
    ro.observe(el);
    setSize(Math.floor(Math.min(el.clientWidth, el.clientHeight)));
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

let ctx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string) {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 7;
  ctx.font = font;
  return ctx.measureText(text).width;
}
const FONT = `12px system-ui, -apple-system, "Segoe UI", sans-serif`;
const BOLD = `600 ${FONT}`;
const LABEL_H = 22;
/** "Spike 5" tags: a fixed size (prep.css .spk), so the layout check can use the same boxes. */
export const TAG_W = 62;
export const TAG_H = 20;

/** The open marker as drawn: scaled up (.mk.on) and with its outer ring (.mk--approved). */
export const markOnScreen = (x: number, y: number, r: number): Box => {
  const e = r * 1.18 + 4;
  return { x: x - e, y: y - e, w: 2 * e, h: 2 * e };
};

/** One open habit with its round starts: only its marker, the teammates' dots of the selected group and, on attack, the plants per site. */
export interface MapFocus {
  id: string;
  dots: [number, number][];
  spikes: Record<string, number> | null;
}

export interface MapViewProps {
  map: string;
  habits: Habit[]; // what this side and time show; common ones included
  assets: PrepAssets | null;
  showCommon: boolean;
  openId: string | null;
  hoverId: string | null;
  setHover: (id: string | null) => void;
  onOpen: (id: string) => void;
  approvedFor: (id: string) => string | null;
  empty?: string | null;
  focus?: MapFocus | null;
}

export function MapView(p: MapViewProps) {
  const [wrap, size] = useSquare<HTMLDivElement>();
  const geo = p.assets?.maps[p.map];
  const big = size >= 520;
  const R = big ? 17 : 14;
  const r = big ? 6 : 5;

  const layout = useMemo(() => {
    if (!size) return null;
    const sites: Box[] = (geo?.sites ?? []).map((s) => ({ x: s.u * size - 12, y: s.v * size - 14, w: 24, h: 28 }));
    const focus = p.focus ?? null;
    const marks: (Mark & { h: Habit; text: [string, string, string]; to: string | null })[] = p.habits
      .filter((h) => h.spot && (!focus || habitId(h) === focus.id))
      .map((h) => {
        const id = habitId(h);
        // The open habit is always the player's portrait with its ring, also a common one (a small disc would read as a teammate).
        const quiet = h.kind === "common" && !focus;
        const to = p.approvedFor(id);
        const text: [string, string, string] = [h.player.name, `, ${abilityName(h.ability.name)}, `, `${h.rounds_seen} of ${h.eligible_rounds}`];
        const w = 8 + 16 + 5 + textWidth(text[0], BOLD) + textWidth(text[1] + text[2], FONT) + (to ? 10 + textWidth(`✓ ${to}`, BOLD) : 0) + 8;
        const labelled = !focus && (!quiet || p.showCommon);
        return { id, h, text, to, x: h.spot!.u * size, y: h.spot!.v * size, r: quiet ? r : R, label: labelled ? { w: Math.ceil(w), h: LABEL_H } : null };
      });
    const placed = placeLabels(size, marks, sites);
    // Area names of the labelled habits: all of them or none, each near its callout and covering nothing.
    const taken: Box[] = [...marks.map((m) => ({ x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r })), ...sites, ...Object.values(placed).map((x) => x.box)];
    let areas: { name: string; box: Box }[] = [];
    const named = new Set(marks.filter((m) => m.label).map((m) => m.h.area));
    const NUDGE = [[0, 0], [0, -14], [0, 14], [0, -26], [0, 26], [-30, 0], [30, 0]];
    for (const name of named) {
      const c = geo?.callouts.find((k) => k.name === name);
      const w = textWidth(name, `11px system-ui`) + 4;
      const box = c
        ? NUDGE.map(([dx, dy]) => ({ x: c.u * size - w / 2 + dx, y: c.v * size - 8 + dy, w, h: 16 })).find(
            (b) => b.x >= 2 && b.y >= 2 && b.x + w <= size - 2 && b.y + 16 <= size - 2 && !taken.some((t) => overlaps(b, t, 1)),
          )
        : undefined;
      if (!box) {
        areas = [];
        break;
      }
      taken.push(box);
      areas.push({ name, box });
    }
    // While a habit is open: a tag at every site with its plants, clear of the letters and the marker.
    // A letter under the open marker moves beside it, so neither covers the other.
    const markBoxes = marks.map((m) => markOnScreen(m.x, m.y, m.r));
    const letters = focus ? lettersClearOf(size, geo?.sites ?? [], markBoxes) : (geo?.sites ?? []);
    const tags = focus?.spikes ? placeSiteTags(size, letters, markBoxes, TAG_W, TAG_H) : [];
    return { marks, placed, areas, tags, letters };
  }, [size, p.habits, p.showCommon, geo, R, r, p.approvedFor, p.focus]);

  const active = p.hoverId ?? p.openId;
  return (
    <div className="mv" ref={wrap}>
      {size ? (
        <div className="mv__frame" style={{ width: size, height: size }} onPointerLeave={() => p.setHover(null)}>
          {geo?.minimap ? <img src={geo.minimap} alt={`${title(p.map)} minimap`} /> : <div className="mv__nomap">{title(p.map)}</div>}
          {(layout?.letters ?? geo?.sites)?.map((s) => (
            <span key={s.letter} className="mv__site" style={{ left: s.u * size, top: s.v * size }} aria-hidden>
              {s.letter}
            </span>
          ))}
          {layout?.areas.map((a) => (
            <span key={a.name} className="mv__area" style={{ left: a.box.x, top: a.box.y, width: a.box.w }} aria-hidden>
              {a.name}
            </span>
          ))}
          <svg className="mv__lines" width={size} height={size} aria-hidden>
            {layout?.marks.map((m) => {
              const pl = layout.placed[m.id];
              if (!pl?.leader) return null;
              const end = nearestOnBox(pl.box, m.x, m.y);
              const len = Math.hypot(end.x - m.x, end.y - m.y) || 1;
              return (
                <line
                  key={m.id}
                  className={active === m.id ? "on" : ""}
                  x1={m.x + ((end.x - m.x) / len) * m.r}
                  y1={m.y + ((end.y - m.y) / len) * m.r}
                  x2={end.x}
                  y2={end.y}
                />
              );
            })}
          </svg>
          {layout?.marks.map((m) => {
            const on = active === m.id;
            const icon = p.assets?.agentIcon[m.h.agent];
            return (
              <button
                key={m.id}
                className={`mk mk--${p.focus && m.h.kind === "common" ? "open" : m.h.kind}${on ? " on" : ""}${m.to ? " mk--approved" : ""}${p.focus?.dots.length ? " mk--under" : ""}`}
                style={{ left: m.x, top: m.y, width: 2 * m.r, height: 2 * m.r }}
                onPointerEnter={() => p.setHover(m.id)}
                onFocus={() => p.setHover(m.id)}
                onBlur={() => p.setHover(null)}
                onClick={() => p.onOpen(m.id)}
                aria-label={`${m.h.player.name}, ${abilityName(m.h.ability.name)}, ${m.text[2]} rounds, at ${m.h.area}`}
                data-id={m.id}
              >
                {(m.h.kind !== "common" || p.focus) && icon ? <img src={icon} alt="" /> : null}
              </button>
            );
          })}
          {layout?.marks.map((m) => {
            if (p.focus) return null; // an open habit with its round starts: the marker alone, no label
            const pl = layout.placed[m.id];
            const on = active === m.id;
            // an unlabelled common habit shows its label only while pointed at
            const box = pl?.box ?? (on ? { x: Math.min(m.x + m.r + 4, size - 4 - 220), y: Math.max(4, m.y - LABEL_H / 2), w: 0, h: LABEL_H } : null);
            if (!box) return null;
            const ab = abilityIconOf(p.assets, m.h.agent, m.h.ability.name);
            return (
              <div
                key={m.id}
                className={`lbl lbl--${m.h.kind}${on ? " on" : ""}${pl ? "" : " lbl--float"}`}
                style={{ left: box.x, top: box.y, width: pl ? box.w : undefined, height: LABEL_H }}
                onPointerEnter={() => p.setHover(m.id)}
                onClick={() => p.onOpen(m.id)}
                data-label={pl ? m.id : undefined}
                aria-hidden
              >
                {ab ? <img src={ab} alt="" /> : <i className="lbl__noicon" />}
                <b>{m.text[0]}</b>
                <span>{m.text[1]}</span>
                <span className="lbl__n">{m.text[2]}</span>
                {m.to ? <span className="lbl__to">✓ {m.to}</span> : null}
              </div>
            );
          })}
          {p.focus?.dots.map(([u, v], k) => <i key={k} className="mate" style={{ left: u * size, top: v * size }} aria-hidden />)}
          {layout?.tags.map((t) => {
            const n = p.focus?.spikes?.[t.letter] ?? 0;
            return (
              <span
                key={t.letter}
                className={`spk${n ? "" : " spk--zero"}`}
                style={{ left: t.box.x, top: t.box.y, width: t.box.w, height: t.box.h }}
                data-site={t.letter}
                data-forced={t.forced ? "1" : undefined}
                aria-label={`Spike planted at ${t.letter} in ${n} of these rounds`}
              >
                Spike {n}
              </span>
            );
          })}
          {p.empty ? <p className="mv__empty">{p.empty}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The player's map: numbered spots only, no labels. */
export function SpotMap({ map, assets, spots }: { map: string; assets: PrepAssets | null; spots: { n: number; u: number; v: number; side: string }[] }) {
  const [wrap, size] = useSquare<HTMLDivElement>();
  const geo = assets?.maps[map];
  return (
    <div className="mv mv--player" ref={wrap}>
      {size ? (
        <div className="mv__frame" style={{ width: size, height: size }}>
          {geo?.minimap ? <img src={geo.minimap} alt={`${title(map)} minimap`} /> : <div className="mv__nomap">{title(map)}</div>}
          {geo?.sites.map((s) => (
            <span key={s.letter} className="mv__site" style={{ left: s.u * size, top: s.v * size }} aria-hidden>
              {s.letter}
            </span>
          ))}
          {spots.map((s) => (
            <span key={s.n} className={`spot spot--${s.side}`} style={{ left: s.u * size, top: s.v * size }}>
              {s.n}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
