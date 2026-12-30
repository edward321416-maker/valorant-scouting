// A SYNTHETIC match_record.json for a match, for tests and the browser harness. It follows the example of spec section 7
// and is NOT the producer: no pipeline code writes this file yet, so nothing here proves what a real record holds. Invented
// names, scores and dates only; nothing is read from GRID data.
import type { MatchRecord } from "../src/path/record.ts";

interface PrepLike {
  as_of: { target_series_id?: string; cutoff_utc: string };
  teams: { us: { team_id: string }; them: { team_id: string } };
  maps: { map: string }[];
}

const players = (tag: string) => [1, 2, 3, 4, 5].map((i) => ({ id: `${tag}${i}`, name: `${tag}-player${i}`, agent: ["omen", "jett", "sage", "sova", "viper"][i - 1]! }));

/** `day(n)`: the calendar day n days before the cutoff day (UTC), so every game lies before the cutoff whatever it is. */
const dayBefore = (cutoff: string, n: number) => new Date((Number.isNaN(Date.parse(cutoff)) ? Date.UTC(2031, 7, 21) : Date.parse(cutoff)) - n * 86_400_000).toISOString().slice(0, 10);

function side(teamId: string, tag: string, maps: string[], rivalId: string, cutoff: string) {
  const five = players(tag);
  return {
    team_id: teamId,
    left_out: maps[0] ? { [maps[0]]: 1 } : {},
    lineup: { date: dayBefore(cutoff, 1), players: five.map(({ id, name }) => ({ id, name })) },
    games: maps.map((map, i) => ({
      series_id: `8000${i + 1}`,
      game_number: 1,
      date: dayBefore(cutoff, 1 + i),
      map,
      opponent: { id: rivalId, name: "Synthetic Rivals" },
      score: [13, 9 + i] as [number, number],
      won: true,
      five,
    })),
  };
}

/** One record that passes readMatchRecord for `prep`; `over` replaces top-level fields (to build the broken ones). */
export function syntheticRecord(prep: PrepLike, over: Record<string, unknown> = {}): MatchRecord {
  const maps = prep.maps.map((m) => m.map).slice(0, 3);
  return {
    schema_version: 1,
    kind: "match_record",
    target_series_id: prep.as_of.target_series_id ?? "",
    as_of: { cutoff_utc: prep.as_of.cutoff_utc },
    us: side(prep.teams.us.team_id, "us", maps, "r1", prep.as_of.cutoff_utc),
    them: side(prep.teams.them.team_id, "them", maps, "r2", prep.as_of.cutoff_utc),
    ...over,
  } as MatchRecord;
}
