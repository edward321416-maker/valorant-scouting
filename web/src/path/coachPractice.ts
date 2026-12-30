import { countRecord, sameFive } from "./scrims/counts.ts";
import { isScrimMap, validateFive, type ScrimBook } from "./scrims/model.ts";
import type { Slots } from "./coachPlan.ts";

// Use only the saved book, never the editor's examples. No writer or fallback to official results.
export function practiceOn(book: ScrimBook, map: string, slots: Slots) {
  const checked = validateFive(slots);
  if (!isScrimMap(map) || !checked.ok) return null;
  const here = book.scrims.filter((row) => row.map === map);
  const exact = here.filter((row) => sameFive(checked.value, row.five));
  return { ...countRecord(exact), otherMap: book.scrims.length - here.length, otherFive: here.length - exact.length };
}
