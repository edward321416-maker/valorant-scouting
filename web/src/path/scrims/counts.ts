
import { SCRIM_MAPS, validateFive, type Lineup, type Tier, type Players, type Five, type Rounds, type Scrim, type ScrimAgent, type ScrimBook, type ScrimMap } from "./model.ts";

export const MAP_LEVEL_LIMITS = { minGames: 3, strong: 60, weak: 40 } as const;
export type MapLevel = "few" | "strong" | "weak" | "even";

export interface RecordCount {
  games: number;
  won: number;
  lost: number;
  drawn: number;
  winRate: number | null;
}

export interface SideCount extends Rounds {
  games: number;
}

export interface MapCount extends RecordCount {
  map: ScrimMap;
  level: MapLevel;
  wanted: Five | null;
  withWantedFive: RecordCount | null;
  withAnotherFive: RecordCount | null;
  withoutSides: number;
  attack: SideCount;
  defense: SideCount;
}

export function countRecord(scrims: readonly Scrim[]): RecordCount {
  let won = 0;
  let lost = 0;
  for (const scrim of scrims) {
    if (scrim.ours > scrim.theirs) won++;
    if (scrim.ours < scrim.theirs) lost++;
  }
  const games = scrims.length;
  return { games, won, lost, drawn: games - won - lost, winRate: games ? Math.round((100 * won) / games) : null };
}

export function wantedLineup(book: ScrimBook, map: ScrimMap, tier: Tier): Lineup | null {
  const choice = book.choices?.[map];
  if (tier === "Sub") return choice?.sub ?? null;
  const five = book.wanted[map];
  if (!five) return null;
  return { five, ...(choice?.players && { players: choice.players }), ...(choice?.status && { status: choice.status }) };
}

export function playersFor(slots: readonly (ScrimAgent | null)[], wanted: Lineup | null): Players | null {
  const checked = validateFive(slots);
  return checked.ok && wanted && sameFive(checked.value, wanted.five) ? wanted.players ?? null : null;
}

export function mapLevel({ games, winRate }: RecordCount): MapLevel {
  if (games < MAP_LEVEL_LIMITS.minGames || winRate === null) return "few";
  if (winRate >= MAP_LEVEL_LIMITS.strong) return "strong";
  if (winRate <= MAP_LEVEL_LIMITS.weak) return "weak";
  return "even";
}

export const sameFive = (first: Five, second: Five): boolean => first.every((agent) => second.includes(agent));

/** Order-insensitive equality for a map's wanted-five choice (including none chosen). */
export const sameWantedFive = (first: Five | null, second: Five | null): boolean =>
  first === null || second === null ? first === second : sameFive(first, second);

/** Null when this map has no wanted five. An empty list means the fives match. */
export function outsideWantedFive(five: Five, wanted: Five | null | undefined): ScrimAgent[] | null {
  return wanted ? five.filter((agent) => !wanted.includes(agent)) : null;
}

function countSide(scrims: readonly Scrim[], side: "attack" | "defense"): SideCount {
  let won = 0;
  let lost = 0;
  let games = 0;
  for (const scrim of scrims) {
    const rounds = scrim[side];
    if (!rounds) continue;
    won += rounds.won;
    lost += rounds.lost;
    games++;
  }
  return { won, lost, games };
}

const mapGroup = ({ level, games }: MapCount) => games === 0 ? 2 : level === "few" ? 1 : 0;

export function countMaps(book: ScrimBook): MapCount[] {
  const byMap = new Map<ScrimMap, Scrim[]>(SCRIM_MAPS.map((map) => [map, []]));
  for (const scrim of book.scrims) byMap.get(scrim.map)?.push(scrim);
  const rows = [...byMap].map(([map, scrims]) => {
    const record = countRecord(scrims);
    const wanted = book.wanted[map] ?? null;
    return {
      ...record, map, level: mapLevel(record), wanted,
      withWantedFive: wanted && countRecord(scrims.filter((scrim) => sameFive(scrim.five, wanted))),
      withAnotherFive: wanted && countRecord(scrims.filter((scrim) => !sameFive(scrim.five, wanted))),
      withoutSides: scrims.filter(s => !s.attack && !s.defense).length,
      attack: countSide(scrims, "attack"),
      defense: countSide(scrims, "defense"),
    };
  });
  return rows.sort((a, b) => mapGroup(a) - mapGroup(b) || (b.winRate ?? 0) - (a.winRate ?? 0) || b.games - a.games);
}

export function countAll(scrims: readonly Scrim[]): RecordCount & { firstDate: string | null } {
  let firstDate: string | null = null;
  for (const scrim of scrims) {
    if (firstDate === null || scrim.date < firstDate) firstDate = scrim.date;
  }
  return { ...countRecord(scrims), firstDate };
}

export function listScrims(scrims: readonly Scrim[], map?: ScrimMap): Scrim[] {
  return scrims.filter((scrim) => map === undefined || scrim.map === map).sort((a, b) =>
    b.date.localeCompare(a.date) || b.changedAt.localeCompare(a.changedAt) || a.id.localeCompare(b.id));
}
