// Pure view models for the Our scrims screens: map partitioning, scrim list rows, and known opponents.
import { agentName, mapName } from "../names.ts";
import { listScrims, outsideWantedFive, type MapCount } from "./counts.ts";
import type { Scrim, ScrimAgent, ScrimBook, ScrimMap } from "./model.ts";
import { formatScrimDate } from "./words.ts";

const EN_DASH = "\u2013";
const EM_DASH = "\u2014";

export type ScrimOutcome = "win" | "loss" | "draw";

export interface MapPartition {
  readonly lines: readonly MapCount[];
  readonly empty: readonly ScrimMap[];
}

export interface ScrimAgentCell {
  readonly agent: ScrimAgent;
  readonly name: string;
  readonly ringed: boolean;
}

export interface ScrimRow {
  readonly scrim: Scrim;
  readonly mapName: string;
  readonly dateText: string;
  readonly outcome: ScrimOutcome;
  readonly scoreText: string;
  readonly attackText: string;
  readonly defenseText: string;
  readonly agents: readonly ScrimAgentCell[];
  readonly differentFive: boolean;
}

/** Split `countMaps` output into table lines (scrims or a chosen five) and empty maps below. */
export function partitionMaps(rows: readonly MapCount[]): MapPartition {
  const lines: MapCount[] = [];
  const empty: ScrimMap[] = [];
  for (const row of rows) {
    if (row.games > 0 || row.wanted !== null) lines.push(row);
    else empty.push(row.map);
  }
  return { lines, empty };
}

/** Build newest-first rows for one map or all scrims, marking agents outside the five we want. */
export function scrimListRows(
  book: ScrimBook,
  options: { map?: ScrimMap; now?: Date } = {},
): ScrimRow[] {
  const { map, now = new Date() } = options;
  return listScrims(book.scrims, map).map((scrim) => {
    const outside = outsideWantedFive(scrim.five, book.wanted[scrim.map] ?? null);
    const ringedSet = outside ? new Set<ScrimAgent>(outside) : null;
    const outcome: ScrimOutcome = scrim.ours > scrim.theirs ? "win" : scrim.ours < scrim.theirs ? "loss" : "draw";
    return {
      scrim,
      mapName: mapName(scrim.map),
      dateText: formatScrimDate(scrim.date, now),
      outcome,
      scoreText: `${scrim.ours}${EN_DASH}${scrim.theirs}`,
      attackText: scrim.attack ? `${scrim.attack.won}${EN_DASH}${scrim.attack.lost}` : EM_DASH,
      defenseText: scrim.defense ? `${scrim.defense.won}${EN_DASH}${scrim.defense.lost}` : EM_DASH,
      agents: scrim.five.map((agent) => ({
        agent,
        name: agentName(agent),
        ringed: ringedSet !== null && ringedSet.has(agent),
      })),
      differentFive: outside !== null && outside.length > 0,
    };
  });
}

/** Unique opponent names written before, newest-used first (case-insensitive deduplication). */
export function knownOpponents(scrims: readonly Scrim[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const scrim of listScrims(scrims)) {
    const key = scrim.opponent.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(scrim.opponent);
  }
  return names;
}
