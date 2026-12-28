
import {
  EXAMPLE_ID_PREFIX, isObject, isScrimMap, validateFive, validateScrim,
  type Scrim, type ScrimBook, type ScrimMap, type Five,
} from "./model.ts";

export const FILE_FORMAT = "our-scrims";
export const FILE_VERSION = 1;
export const MAX_IMPORT_BYTES = 2_000_000;

export type ReadProblem = "broken" | "newer";
export type FileProblem = ReadProblem | "format" | "too-large";
export type ReadResult<T, E extends string> = { ok: true; value: T } | { ok: false; reason: E };

export const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

/** Decode the shared book shape for storage and other transports. Extra fields cannot be carried across. */
export function readBook(scrims: unknown, wanted: unknown): ScrimBook | null {
  if (!Array.isArray(scrims) || !isObject(wanted)) return null;
  const entries: Scrim[] = [];
  const ids = new Set<string>();
  for (const item of scrims) {
    if (!isObject(item) || !hasOnly(item, ["id", "date", "opponent", "map", "ours", "theirs", "attack", "defense", "five", "changedAt"])) return null;
    for (const side of [item.attack, item.defense]) {
      if (isObject(side) && !hasOnly(side, ["won", "lost"])) return null;
    }
    const scrim = validateScrim(item);
    if (!scrim.ok || scrim.value.id.startsWith(EXAMPLE_ID_PREFIX) || ids.has(scrim.value.id)) return null;
    ids.add(scrim.value.id);
    entries.push(scrim.value);
  }
  const fives: Partial<Record<ScrimMap, Five | null>> = {};
  for (const [map, five] of Object.entries(wanted)) {
    if (!isScrimMap(map)) return null;
    if (five === null) {
      fives[map] = null;
    } else {
      const checked = validateFive(five);
      if (!checked.ok) return null;
      fives[map] = checked.value;
    }
  }
  return { scrims: entries, wanted: fives };
}

export function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function parseScrimFile(text: string): ReadResult<ScrimBook, FileProblem> {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return { ok: false, reason: "too-large" };
  }
  const value = readJson(text);
  if (!isObject(value)) return { ok: false, reason: "broken" };
  if (value.format !== FILE_FORMAT) return { ok: false, reason: "format" };
  if (typeof value.version === "number" && value.version > FILE_VERSION) return { ok: false, reason: "newer" };
  if (value.version !== FILE_VERSION || !hasOnly(value, ["format", "version", "scrims", "wanted"])) {
    return { ok: false, reason: "broken" };
  }
  const book = readBook(value.scrims, value.wanted);
  return book ? { ok: true, value: book } : { ok: false, reason: "broken" };
}

export function makeScrimFile(book: ScrimBook, date: Date): ReadResult<{ name: string; text: string }, "broken"> {
  const checked = readBook(book.scrims, book.wanted);
  if (!checked) return { ok: false, reason: "broken" };
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return {
    ok: true,
    value: {
      name: FILE_FORMAT + "-" + year + "-" + month + "-" + day + ".json",
      text: JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, ...checked }),
    },
  };
}
