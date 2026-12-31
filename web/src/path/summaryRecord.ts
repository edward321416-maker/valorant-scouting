// The screen record of a read public summary: map rates, the opponent's five and side rounds per map. Pure (no fetch, no
// React), used by publicRecordAdapter.ts. Never touches detail loaders, scores, dates or rosters.
import type { OpponentAgents, RateShare, RateWord, ScreenRecord, ScreenSide } from "./screenRecord.ts";
import { sideRoundsShare } from "./sideRounds.ts";
import { summaryOn, type RecordSummary } from "./summary.ts";

function shareFrom(side: RecordSummary["us"], map: string): RateShare | null {
  const c = summaryOn(side, map);
  if (!c.known || c.games === 0 || c.rate === null) return null;
  return { pct: c.rate, games: c.games };
}

function wordFromSummary(us: RecordSummary["us"], them: RecordSummary["them"], map: string): RateWord {
  const a = summaryOn(us, map);
  const b = summaryOn(them, map);
  const none = { us: null, them: null };
  if (!a.known || !b.known) return { text: "Too few games", kind: "few", ...none };
  if (a.games === 0 && b.games === 0) return { text: "Neither plays it", kind: "off", ...none };
  if (a.games === 0) return { text: "We don't play it", kind: "off", ...none };
  if (b.games === 0) return { text: "They don't play it", kind: "off", ...none };
  const sa = a.games >= 2 && a.rate !== null ? { pct: a.rate, games: a.games } : null;
  const sb = b.games >= 2 && b.rate !== null ? { pct: b.rate, games: b.games } : null;
  if (!sa || !sb) return { text: "Too few games", kind: "few", us: sa, them: sb };
  if (sa.pct - sb.pct >= 5) return { text: "We win more", kind: "us", us: sa, them: sb };
  if (sb.pct - sa.pct >= 5) return { text: "They win more", kind: "them", us: sa, them: sb };
  return { text: "Even", kind: "even", us: sa, them: sb };
}

function summarySide(side: RecordSummary["us"]): ScreenSide {
  return {
    rate: (map) => shareFrom(side, map),
    missing: (map) => (summaryOn(side, map).known ? "No games" : "Not known"),
    confirmed: () => null,
    excluded: () => null,
    latestFive: () => null,
    isOtherRoster: () => false,
    leftOutTotal: () => 0,
    headline: (map, team) => {
      const c = summaryOn(side, map);
      if (!c.known) return `${team}: map win rate not known`;
      if (c.games === 0 || c.rate === null) return `${team}: no games on ${map}`;
      return `${team}: ${c.rate}% across ${c.games} ${c.games === 1 ? "map" : "maps"}`;
    },
    sideRounds: (map) => {
      const c = summaryOn(side, map);
      return c.known ? sideRoundsShare(c.rounds, c.games) : null;
    },
  };
}

/** Agents of the opponent on one map, most games first, then by name; null when the whole summary carries no agent counts. */
export function agentsOf(them: RecordSummary["them"], map: string): OpponentAgents | null {
  if (!Object.values(them.maps).some((c) => c.agents)) return null;
  const cell = summaryOn(them, map);
  if (cell.known && cell.games === 0) return { state: "none" };
  if (!cell.known || !cell.agents) return { state: "unavailable" };
  const agents = Object.entries(cell.agents).map(([agent, { played, won }]) => ({ agent, played, won }))
    .sort((a, b) => b.played - a.played || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0));
  return { state: "list", games: cell.games, agents };
}

export function adaptSummary(summary: RecordSummary): ScreenRecord {
  return {
    mode: "summary",
    opponentAgents: (map) => agentsOf(summary.them, map),
    opponentFive: (map) => {
      const cell = summaryOn(summary.them, map);
      return cell.known && !cell.games ? "empty" : cell.composition ?? null;
    },
    us: summarySide(summary.us),
    them: summarySide(summary.them),
    word: (map) => wordFromSummary(summary.us, summary.them, map),
    meetings: () => null,
  };
}
