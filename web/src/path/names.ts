// Pure helpers for map, team and agent names, dates and lists in path text.

const PT = "America/Los_Angeles";

/** Number of teams on the Teams board (checked against web/public/data/index.json in tests). */
export const TEAM_COUNT = 160;

/** Capitalize the first character only: "atlas" becomes "Atlas". */
export function mapName(map: string): string {
  return map.charAt(0).toUpperCase() + map.slice(1);
}

/** Join words with the given last word, without a final comma: ["A", "B", "C"] becomes "A, B and C". */
export function listWords(words: readonly string[], last: "and" | "or"): string {
  if (words.length < 2) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
}

/** Remove the data's "(1)" suffix and a trailing "Esports" word in any case. */
export function shortTeam(name: string): string {
  return name.replace(/\s*\(\d+\)$/, "").replace(/\s+esports$/i, "");
}

/** First letters of up to three words of the short team name, upper case: "White Storks (1)" -> "WS". */
export function initials(name: string): string {
  return shortTeam(name)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

/** Display name of an agent from its lowercase key: "kay/o" -> "KAY/O", else capitalized. */
export function agentName(agent: string): string {
  return agent.toLowerCase() === "kay/o" ? "KAY/O" : mapName(agent);
}

/** "1 player to watch", "3 players to watch". */
export function playersToWatch(n: number): string {
  return `${n} player${n === 1 ? "" : "s"} to watch`;
}

/** "2031-08-29" in Pacific Time, for <time dateTime>. */
export function dayKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: PT });
}

/** "April" in Pacific Time, for when a gone player last played. */
export function monthName(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", timeZone: PT });
}
