// Pure helpers shared by the reminder pipeline (no file or network access, so they can be tested with
// synthetic input): the time windows, callout lookup, key normalisation and the as-of check.

// Seconds after barriers drop. The web page names window 0 from this (WINDOW_LABELS in web/src/prep/windows.ts; web/tests/windows.test.ts checks they agree).
// Casts at or after the last window's end (100 s) are in no window.
export const WINDOWS = [
  [0, 20],
  [20, 40],
  [40, 60],
  [60, 100],
];

export function nearestCallout(callouts, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const c of callouts) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

// "rare" and " Rare " are one key.
export const normalizeKey = (k) => String(k).trim().replace(/\s+/g, " ").toLowerCase();

const ASOF_KEYS = ["schema", "target_series_id", "cutoff_utc", "cutoff_source", "scope", "included_series", "included_games", "fingerprint"];
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
const isText = (v) => typeof v === "string" && v.trim() !== "";

/** Why an asof.json block cannot be copied into the output, or null when it is complete and consistent. */
export function asOfProblem(a) {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return "asof.json is not an object";
  if (a.schema !== 1) return "schema is not 1";
  const extra = Object.keys(a).filter((k) => !ASOF_KEYS.includes(k));
  if (extra.length) return `unknown field ${extra[0]}`;
  for (const k of ASOF_KEYS) if (!(k in a)) return `missing field ${k}`;
  if (!isText(a.target_series_id)) return "target_series_id is blank";
  const m = typeof a.cutoff_utc === "string" && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/.exec(a.cutoff_utc);
  if (!m) return "cutoff_utc is not an ISO UTC time";
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || t.getUTCHours() !== h) return "cutoff_utc is not a real time";
  if (a.cutoff_source !== "scheduled_start" && a.cutoff_source !== "first_game_started_at") return "cutoff_source is unknown";
  const sc = a.scope;
  if (sc === null || typeof sc !== "object" || Array.isArray(sc)) return "scope is not an object";
  if (Object.keys(sc).some((k) => k !== "leagues" && k !== "season")) return "unknown scope field";
  if (!Array.isArray(sc.leagues) || sc.leagues.length === 0 || !sc.leagues.every(isText)) return "scope.leagues is empty or blank";
  if (!Number.isInteger(sc.season) || sc.season < 2000 || sc.season > 2100) return "scope.season is not a year";
  if (!isCount(a.included_series) || !isCount(a.included_games)) return "included counts are not counts";
  if (a.included_series === 0 ? a.included_games !== 0 : a.included_games < a.included_series) return "included_games is impossible for included_series";
  if (typeof a.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(a.fingerprint)) return "fingerprint is not lower-case sha256 hex";
  return null;
}
