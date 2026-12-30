// Pure date/cutoff eligibility check for a map's five-player game entry (shared by Five.tsx and record.ts without pulling detail-record loaders).

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const distinct = (ids: readonly string[]) => new Set(ids).size === ids.length;

/** A moment of a record, strictly: "YYYY-MM-DD" (midnight UTC), or an ISO time with `Z`, an offset or none. */
export function momentOf(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1]!, +m[2]!, +m[3]!];
  const [h, mi, sec] = [+(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || h > 23 || mi > 59 || sec > 59) return null;
  const time = `${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}${m[7] ?? ""}`;
  const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${time}${m[8] ?? "Z"}`);
  return Number.isNaN(ms) ? null : ms;
}

/** Reject a target or out-of-window game even when only the optional composition source is available. */
export function eligibleFive(game: { date: string; series_id: string; five: unknown }, target: string, cutoff: string) {
  if (!game) return false;
  const played = momentOf(game.date);
  const limit = momentOf(cutoff);
  const five = game.five;
  const validFive =
    Array.isArray(five) &&
    five.length === 5 &&
    five.every((p) => isObj(p) && str(p.id) && str(p.name) && str(p.agent)) &&
    distinct(five.map((p: { id: string }) => p.id));
  return str(game.series_id) && game.series_id !== target && played !== null && limit !== null && played < limit && validFive;
}
