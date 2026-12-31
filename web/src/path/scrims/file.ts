import { isObj } from "../../prep/store.ts";
import {
  isChangeTime, isOwnScrimId, isScrimMap, localDay, PLAYER_LIMIT, validateFive, validateScrim,
  type Deletion, type Lineup, type Scrim, type ScrimMap, type WantedChoice, type WantedChoices,
} from "./model.ts";

export const FILE_FORMAT = "our-scrims";
export const FILE_VERSION = 2;

// Old readers can still open every row or file that fits the original schema.
export function needsV2(value: unknown): boolean {
  return isObj(value) && ["memo", "video", "status", "players", "sub"].some(key => Object.hasOwn(value, key));
}
export const MAX_IMPORT_BYTES = 2_000_000;
export const DAY_MS = 86_400_000;

export type ReadProblem = "broken" | "newer";
export type FileProblem = ReadProblem | "format" | "too-large";
export type ReadResult<T, E extends string> = { ok: true; value: T } | { ok: false; reason: E };

export interface ScrimBackup {
  readonly scrims: readonly Scrim[];
  readonly wanted: WantedChoices;
  readonly deleted: readonly Deletion[];
}

export const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

export function readScrim(item: unknown): Scrim | null {
  if (!isObj(item) || !hasOnly(item, ["memo", "video", "id", "date", "opponent", "map", "ours", "theirs", "attack", "defense", "five", "changedAt"])) return null;
  for (const side of [item.attack, item.defense]) {
    if (isObj(side) && !hasOnly(side, ["won", "lost"])) return null;
  }
  const scrim = validateScrim(item);
  return scrim.ok && isOwnScrimId(scrim.value.id) && scrim.value.opponent === item.opponent ? scrim.value : null;
}

export function readDeletion(item: unknown): Deletion | null {
  if (!isObj(item) || !hasOnly(item, ["id", "deletedAt"]) || !isOwnScrimId(item.id) || !isChangeTime(item.deletedAt)) return null;
  return { id: item.id, deletedAt: item.deletedAt };
}

function readLineup(item: unknown): Lineup | null {
  if (!isObj(item) || !hasOnly(item, ["five", "status", "players"])) return null;
  const five = validateFive(item.five);
  if (!five.ok) return null;
  const { status, players } = item;
  if (status !== undefined && status !== "planning" && status !== "testing" && status !== "ready") return null;
  if (players !== undefined) {
    if (!isObj(players)) return null;
    for (const [key, name] of Object.entries(players)) {
      if (!five.value.some(a => a === key) || typeof name !== "string" || !name.trim() ||
          name.length > PLAYER_LIMIT || /[\p{Cc}\u2028\u2029]/u.test(name)) return null;
    }
  }
  return { five: five.value, ...(status && { status }), ...(players && { players: { ...players } }) };
}

export function readWanted(item: unknown): WantedChoice | null {
  if (!isObj(item) || !isChangeTime(item.changedAt)) return null;
  const { changedAt, sub, ...main } = item;
  const second = sub === undefined ? undefined : readLineup(sub);
  if (second === null) return null;
  const first = main.five === null && hasOnly(main, ["five"]) ? { five: null } : readLineup(main);
  return first && { ...first, ...(second && { sub: second }), changedAt };
}

/** Decode the shared backup shape without a clock, browser storage or a file dialog. */
export function readBook(scrims: unknown, wanted: unknown, deleted: unknown): ScrimBackup | null {
  if (!Array.isArray(scrims) || !isObj(wanted) || !Array.isArray(deleted)) return null;
  const entries: Scrim[] = [];
  const deletions: Deletion[] = [];
  const ids = new Set<string>();
  for (const item of scrims) {
    const scrim = readScrim(item);
    if (!scrim || ids.has(scrim.id)) return null;
    ids.add(scrim.id);
    entries.push(scrim);
  }
  for (const item of deleted) {
    const deletion = readDeletion(item);
    if (!deletion || ids.has(deletion.id)) return null;
    ids.add(deletion.id);
    deletions.push(deletion);
  }
  const fives: Partial<Record<ScrimMap, WantedChoice>> = {};
  for (const [map, item] of Object.entries(wanted)) {
    if (!isScrimMap(map)) return null;
    const choice = readWanted(item);
    if (!choice) return null;
    fives[map] = choice;
  }
  return { scrims: entries, wanted: fives, deleted: deletions };
}

export function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function parseScrimFile(text: string): ReadResult<ScrimBackup, FileProblem> {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return { ok: false, reason: "too-large" };
  }
  const value = readJson(text);
  if (value === null) {
    return /^\s*\{\s*"format"\s*:\s*"our-scrims"/.test(text)
      ? { ok: false, reason: "broken" }
      : { ok: false, reason: "format" };
  }
  if (!isObj(value) || value.format !== FILE_FORMAT) return { ok: false, reason: "format" };
  if (typeof value.version === "number" && value.version > FILE_VERSION) return { ok: false, reason: "newer" };
  if ((value.version !== 1 && value.version !== FILE_VERSION) || !hasOnly(value, ["format", "version", "scrims", "wanted", "deleted"])) {
    return { ok: false, reason: "broken" };
  }
  const book = readBook(value.scrims, value.wanted, value.deleted);
  return book ? { ok: true, value: book } : { ok: false, reason: "broken" };
}

export function makeScrimFile(book: ScrimBackup, date: Date): ReadResult<{ name: string; text: string }, "broken"> {
  const checked = readBook(book.scrims, book.wanted, book.deleted);
  if (!checked) return { ok: false, reason: "broken" };
  const version = checked.scrims.some(needsV2) || Object.values(checked.wanted).some(needsV2) ? FILE_VERSION : 1;
  return {
    ok: true,
    value: {
      name: FILE_FORMAT + "-" + localDay(date) + ".json",
      text: JSON.stringify({ format: FILE_FORMAT, version, ...checked }),
    },
  };
}
