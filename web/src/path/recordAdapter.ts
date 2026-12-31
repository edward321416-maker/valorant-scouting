// Local detail adapter: wraps useRecord (match_record.json) for full local mode.
import { canonical, frequentFive } from "./coachComposition";
import { useMemo } from "react";
import type { MatchPrep } from "../prep/model";
import { confirmedOn, todayOn, gamesOn, leftOutOn, mapRate, meetingRows, missingRate, recordOf, wordOf, type MatchRecord, type RecordSide } from "./record";
import type { ScreenRecord, ScreenRecordResult, ScreenSide } from "./screenRecord";
import { useRecord } from "./useRecord";

function detailSide(side: RecordSide): ScreenSide {
  return {
    rate: (map) => mapRate(side, map),
    missing: (map) => missingRate(side, map),
    confirmed: () => confirmedOn(side),
    excluded: (map) => {
      const rate = mapRate(side, map);
      const others = gamesOn(side, map).length - (rate?.games ?? 0);
      const unknown = leftOutOn(side, map);
      return others || unknown ? { others, unknown } : null;
    },
    latestFive: (map) => gamesOn(side, map)[0]?.five,
    isOtherRoster: (id) => Boolean(side.lineup && !side.lineup.players.some((member) => member.id === id)),
    leftOutTotal: (maps) => maps.reduce((n, m) => n + leftOutOn(side, m), 0),
    headline: (map, team) => recordOf(side, map, team).headline,
    // The local detail record has no side rounds; only the public summary carries them.
    sideRounds: () => null,
  };
}

function adaptDetail(record: MatchRecord): ScreenRecord {
  return {
    mode: "detail",
    opponentFive: (map) => {
      const games = todayOn(record.them, map);
      if (!games.length) return record.them.lineup_missing === "no_prior_games" ||
        (record.them.lineup && !leftOutOn(record.them, map)) ? "empty" : null;
      return frequentFive(games.map((g) => canonical(g.five.map((p) => p.agent))));
    },
    opponentAgents: () => null,
    us: detailSide(record.us),
    them: detailSide(record.them),
    word: (map) => wordOf(record.us, record.them, map),
    meetings: (map) =>
      meetingRows(record, map).map(({ game: g, direct, counted }) => ({
        id: `${g.series_id}-${g.game_number}`,
        opponent: g.opponent.name,
        direct,
        counted,
        won: g.won,
        score: g.score,
      })),
  };
}

export function useScreenRecord(series: string, prep: MatchPrep): ScreenRecordResult {
  const { record, notice, retry, busy, announce } = useRecord(series, prep);
  const adapted = useMemo(() => (record ? adaptDetail(record) : null), [record]);
  return { record: adapted, notice, retry, busy, announce };
}
