// Coach-facing words and sentences for the Our scrims screens. Pure, so every case can be tested.
import { mapName } from "../names.ts";
import { MAP_LEVEL_LIMITS, type MapCount, type RecordCount } from "./counts.ts";
import type { ScrimMap } from "./model.ts";
import type { ImportCounts, SaveProblem, UnreadableCounts } from "./store.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const EN_DASH = "\u2013";

export const LOAD_RETRY_HINT = "If you closed the page while loading, load the file again.";
export const LINEUP_STATUS = { planning: "Planning", testing: "Testing in scrims", ready: "Match ready" } as const;
export const EXAMPLE_BANNER = "Example scrims. Start with your own.";
export const EXAMPLE_FORM_HINT = "The example goes away when you save your first scrim.";
export const DIFFERENT_FIVE_LABEL = "Different five";
export const NO_WANTED_FIVE_LABEL = "None chosen";
export const DELETED_UNDO_NOTICE = "Deleted. Undo";

/** Exhaustive failure copy for every storage and import reason. Missing a reason fails typecheck. */
export const REASON_TEXT: Readonly<Record<SaveProblem, string>> = {
  storage: "This browser has no room left, so nothing was saved. Save a copy to a file, then delete old scrims.",
  unavailable: "This browser does not allow saving here. Try a window that is not private.",
  "rollback-failed": "Saving stopped halfway. Check the list, then try again.",
  "stored-unreadable": "A stored record cannot be read, so nothing was changed. It is kept as it is.",
  id: "Nothing was saved. Load the page again and try once more.",
  missing: "This scrim is already gone.",
  "undo-expired": "It can no longer be brought back. Write it down again.",
  "changed-elsewhere": "This scrim was changed in another tab.",
  "deleted-elsewhere": "This scrim was deleted in another tab.",
  "future-change": "This file has changes dated in the future. Check the clock of the device it comes from. Nothing was loaded.",
  format: "This is not a file of scrims.",
  broken: "This file is damaged. Nothing was loaded.",
  newer: "This file comes from a newer version of Opponent Scout. Nothing was loaded.",
  "too-large": "This file is too large. Nothing was loaded.",
};

export const reasonText = (reason: SaveProblem): string => REASON_TEXT[reason];

export type StoreAction = "export" | "undo" | "add" | "update" | "delete" | "wanted" | "start" | "import";

/** Context-aware error text where the generic table sentence would be untrue, backed by exhaustive REASON_TEXT. */
export function reasonTextFor(reason: SaveProblem, action: StoreAction): string {
  if (reason === "broken" && action === "export") return "Could not make the backup file.";
  if (reason === "broken" && action === "undo") return REASON_TEXT["undo-expired"];
  if (reason === "changed-elsewhere" && (action === "wanted" || action === "start" || action === "add" || action === "import")) {
    return "Something changed in another tab. Try again.";
  }
  return REASON_TEXT[reason];
}

/** "1 scrim", "46 scrims". */
export const scrimCount = (n: number): string => `${n} ${n === 1 ? "scrim" : "scrims"}`;

/** "46 scrims recorded in this browser". */
export const recordedLine = (n: number): string => `${scrimCount(n)} recorded in this browser`;

/** "46 example scrims". */
export const exampleCountLine = (n: number): string => `${n} example ${n === 1 ? "scrim" : "scrims"}`;

/** "Sent Dec 29, 2026 · 46 scrims" on the receiver's view-only screens. */
export const sentLine = (made: string, n: number): string => `Sent ${formatFormDate(made)} · ${scrimCount(n)}`;

export const LINK_COPIED_BANNER = "Link copied. Anyone with the link can see these scrims. After new scrims, send a new link.";
export const COPY_BLOCKED_LABEL = "The browser blocked copying. Copy this link:";

/** "The five we want on Haven". */
export const wantedFiveHeading = (map: ScrimMap): string => `The five we want on ${mapName(map)}`;

/** Source hint above the five-agent picker on the scrim form. */
export function fiveSourceLine(
  map: ScrimMap | null,
  source: "wanted" | "last" | "manual" | "empty",
  hasEmptySlot: boolean,
): string {
  if (hasEmptySlot) return "Press a face to add an agent.";
  if (map && source === "wanted") return `The five we want on ${mapName(map)}. Press a face to swap.`;
  if (map && source === "last") return `The five of our last scrim on ${mapName(map)}. Press a face to swap.`;
  return "Press a face to swap.";
}

/** On screen: "7W–3L", with draws: "7W–3L–1D". */
export function recordText({ won, lost, drawn }: Pick<RecordCount, "won" | "lost" | "drawn">): string {
  return drawn > 0 ? `${won}W${EN_DASH}${lost}L${EN_DASH}${drawn}D` : `${won}W${EN_DASH}${lost}L`;
}

/** For screen readers: "7 won, 3 lost", with draws: "7 won, 3 lost, 1 drawn". */
export function recordLabel({ won, lost, drawn }: Pick<RecordCount, "won" | "lost" | "drawn">): string {
  return drawn > 0 ? `${won} won, ${lost} lost, ${drawn} drawn` : `${won} won, ${lost} lost`;
}

function parseDayParts(day: string): { year: number; month: string; date: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  const date = Number(match[3]);
  if (!month || !Number.isInteger(date) || date < 1 || date > 31) return null;
  return { year: Number(match[1]), month, date };
}

/** "Dec 27" when in the current year, "Dec 27, 2025" in another year. */
export function formatScrimDate(day: string, now = new Date()): string {
  const parts = parseDayParts(day);
  if (!parts) return day;
  return parts.year === now.getFullYear()
    ? `${parts.month} ${parts.date}`
    : `${parts.month} ${parts.date}, ${parts.year}`;
}

/** "Dec 28, 2026" for the form display. */
export function formatFormDate(day: string): string {
  const parts = parseDayParts(day);
  return parts ? `${parts.month} ${parts.date}, ${parts.year}` : day;
}

/** "Deleted: Dec 27 vs Night Cats." */
export function deletedLine(scrim: { readonly date: string; readonly opponent: string }, now = new Date()): string {
  return `Deleted: ${formatScrimDate(scrim.date, now)} vs ${scrim.opponent}.`;
}

/** Top sentence on the all-maps screen, using `countMaps` order and maps with 3+ scrims. */
export function allMapsHeadline(rows: readonly MapCount[], viewOnly = false): string {
  if (rows.every((row) => row.games === 0)) return viewOnly ? "No scrims yet." : "Write down your first scrim.";
  const qualified = rows.filter((row) => row.games >= MAP_LEVEL_LIMITS.minGames && row.winRate !== null);
  if (qualified.length === 0) return "Too few scrims to say yet.";

  const strong = qualified.filter((row) => row.level === "strong");
  if (strong.length === 1) return `We win most on ${mapName(strong[0].map)}.`;
  if (strong.length >= 2) return `We win most on ${mapName(strong[0].map)} and ${mapName(strong[1].map)}.`;

  const bestRate = Math.max(...qualified.map((row) => row.winRate ?? 0));
  if (bestRate > 50) {
    const top = qualified.filter((row) => row.winRate === bestRate).slice(0, 2);
    return top.length === 1
      ? `We win most on ${mapName(top[0].map)}.`
      : `We win most on ${mapName(top[0].map)} and ${mapName(top[1].map)}.`;
  }
  return "No map is clearly ours yet.";
}

/** Top sentence on one map's screen. */
export function mapHeadline(row: MapCount): string {
  const name = mapName(row.map);
  if (row.games === 0) return `No scrims on ${name} yet.`;
  if (row.wanted === null) return `On ${name}, we won ${row.won} of ${row.games}.`;
  if (row.withWantedFive && row.withWantedFive.games > 0) {
    return `On ${name}, we won ${row.withWantedFive.won} of ${row.withWantedFive.games} with the five we want.`;
  }
  return `On ${name}, we have not played the five we want yet.`;
}

/** Second line on one map's screen: "7 won, 3 lost in 10 scrims on Haven.", or null when no scrims exist. */
export function mapSummaryLine(row: MapCount): string | null {
  if (row.games === 0) return null;
  const parts = [`${recordLabel(row)} in ${scrimCount(row.games)} on ${mapName(row.map)}`];
  for (const [name, side] of [["Attack", row.attack], ["Defense", row.defense]] as const) {
    const rounds = side.won + side.lost;
    if (rounds) parts.push(`${name} ${Math.round(100 * side.won / rounds)}% · ${rounds} R`);
  }
  const withSides = row.games - row.withoutSides;
  const single = 2 * withSides - row.attack.games - row.defense.games;
  if (withSides && row.withoutSides) parts.push(`${row.withoutSides} without sides`);
  if (single) parts.push(`${single} with one side only`);
  // A full stop ends the sentence only when nothing follows it after a middle dot.
  return parts.length > 1 ? parts.join(" · ") : parts[0] + ".";
}

/** Sentence below the map table for maps with neither a scrim nor a chosen five. */
export function emptyMapsLine(maps: readonly ScrimMap[]): string | null {
  if (maps.length === 0) return null;
  return `No scrims yet: ${maps.map(mapName).join(", ")}`;
}

/** One-sentence summary after importing a backup file. */
export function importSummaryLine(counts: ImportCounts): string {
  const sentences: string[] = [];
  const changes: string[] = [];
  if (counts.added > 0) changes.push(`Added ${scrimCount(counts.added)}`);
  if (counts.changed > 0) changes.push(changes.length === 0 ? `Changed ${scrimCount(counts.changed)}` : `changed ${counts.changed}`);
  if (counts.removed > 0) changes.push(changes.length === 0 ? `Removed ${scrimCount(counts.removed)}` : `removed ${counts.removed}`);
  if (changes.length > 0) sentences.push(`${changes.join(", ")}.`);

  if (counts.leftAlone > 0) {
    sentences.push(`${counts.leftAlone} ${counts.leftAlone === 1 ? "was" : "were"} already here.`);
  }
  if (counts.wantedChanged > 0) {
    sentences.push(`The five we want changed on ${counts.wantedChanged} ${counts.wantedChanged === 1 ? "map" : "maps"}.`);
  }
  if (counts.keptDeleted > 0) {
    sentences.push(`${counts.keptDeleted} ${counts.keptDeleted === 1 ? "stays" : "stay"} deleted.`);
  }
  return sentences.length > 0 ? sentences.join(" ") : "Nothing new in this file.";
}

/** Notice after saving a backup copy when unreadable records had to be omitted, else null. */
export function exportUnreadableLine(unreadable: UnreadableCounts): string | null {
  const total = unreadable.broken + unreadable.newer;
  if (total === 0) return null;
  return total === 1
    ? "1 record that cannot be read is not in the file."
    : `${total} records that cannot be read are not in the file.`;
}

/** Notice after load() when unreadable records were skipped, else null. */
export function loadUnreadableLine(unreadable: UnreadableCounts): string | null {
  const total = unreadable.broken + unreadable.newer;
  if (total === 0) return null;
  const base = total === 1
    ? "1 record cannot be read and is not counted. It is kept."
    : `${total} records cannot be read and are not counted. They are kept.`;
  if (unreadable.newer === 0) return base;
  return `${base} A newer version of Opponent Scout may read ${total === 1 ? "it" : "them"}.`;
}
