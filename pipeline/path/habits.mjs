// Which reminder candidates stand out for the path screen, and in what order. Pure: no file or network access.
import { habitKey } from "../reminders/scenes.mjs";

export const MIN_GAP = 0.2;
const EPS = 1e-9;

export const gapOf = (h) => h.rate - (h.league?.rate ?? 0);

/** Whether a candidate habit stands out enough to show on the path screen. */
export function standsOut(h) {
  if (h.kind === "own" || h.kind === "mixed") return true;
  if (h.kind === "common") return false;
  if (h.kind === "unknown") return h.league?.rate == null || gapOf(h) >= MIN_GAP - EPS;
  return false;
}

const r9 = (v) => Math.round(v * 1e9);

/**
 * Habits of `map` that stand out and match a player of `five` on the same agent (case-insensitive),
 * ordered by gap desc, rate desc, eligible_rounds desc (gap/rate rounded to 9 decimals), then habitKey asc.
 * Keeps at most one habit per player.
 */
export function pathHabits(candidates, map, five) {
  const targetMap = String(map).toLowerCase();
  const agentByPlayer = new Map((five ?? []).map((p) => [String(p.id), String(p.agent).toLowerCase()]));

  const matching = (candidates ?? []).filter(
    (h) =>
      String(h.map).toLowerCase() === targetMap &&
      standsOut(h) &&
      agentByPlayer.get(String(h.player.id)) === String(h.agent).toLowerCase(),
  );

  matching.sort((a, b) => {
    const dg = r9(gapOf(b)) - r9(gapOf(a));
    if (dg !== 0) return dg;
    const dr = r9(b.rate) - r9(a.rate);
    if (dr !== 0) return dr;
    const de = b.eligible_rounds - a.eligible_rounds;
    if (de !== 0) return de;
    const ka = habitKey(a);
    const kb = habitKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const seen = new Set();
  const out = [];
  for (const h of matching) {
    const pid = String(h.player.id);
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(h);
  }
  return out;
}
