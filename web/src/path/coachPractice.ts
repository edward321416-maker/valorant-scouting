import { exampleFive, scrimsForDisplay } from "./scrims/example.ts";
import { countRecord, sameFive, wantedLineup } from "./scrims/counts.ts";
import { isScrimMap, validateFive, type OwnScrims, type Tier, type ScrimBook } from "./scrims/model.ts";
import { editNotes, type Plan, type Slots } from "./coachPlan.ts";

// Only the explicitly selected book. No writer or fallback to official results.
export function practiceOn(book: ScrimBook, map: string, slots: Slots) {
  const checked = validateFive(slots);
  if (!isScrimMap(map) || !checked.ok) return null;
  const here = book.scrims.filter((row) => row.map === map);
  const exact = here.filter((row) => sameFive(checked.value, row.five));
  return { ...countRecord(exact), otherMap: book.scrims.length - here.length, otherFive: here.length - exact.length };
}

/** Read on demand from the same display selection as the scrim log. */
export function practiceLineup(own: OwnScrims, map: string, tier: Tier) {
  if (!isScrimMap(map)) return null;
  const { book, example } = scrimsForDisplay(own);
  const five = example ? exampleFive(map, tier) : wantedLineup(book, map, tier)?.five;
  if (!five) return null;
  return { example, map, tier, five, record: practiceOn(book, map, five)! };
}

export function applyPractice(plan: Plan, pool: readonly string[], choice: NonNullable<ReturnType<typeof practiceLineup>>) {
  const { tier, map, five, example } = choice;
  return editNotes(plan, pool, map, { tier, [tier]: [...five] }, example ? "example" : "ours");
}
