// A SYNTHETIC match_record_summary.json for tests and the browser harness. Invented numbers; derived from nothing real, and it
// holds no id, cutoff, date, name, game, player, agent or opponent (the leak tests scan for exactly those). PROVISIONAL name and
// fields, see src/path/summary.ts.
import type { RecordSummary } from "../src/path/summary.ts";

interface MapsLike {
  maps: { map: string }[];
}

/** First map: both sides have games; second: only one side; third: none (explicit zero); the rest have no entry at all (unknown). */
export function syntheticSummary(ctx: MapsLike, over: Record<string, unknown> = {}): RecordSummary {
  const maps = ctx.maps.map((m) => m.map);
  const row = (rows: ([number, number | null] | undefined)[]) =>
    Object.fromEntries(maps.flatMap((m, i) => (rows[i] ? [[m, { games: rows[i]![0], rate: rows[i]![1] }]] : [])));
  return {
    schema_version: 1,
    kind: "match_record_summary",
    us: { maps: row([[4, 50], [3, 67], [0, null]]) },
    them: { maps: row([[5, 60], undefined, [0, null]]) },
    ...over,
  } as RecordSummary;
}
