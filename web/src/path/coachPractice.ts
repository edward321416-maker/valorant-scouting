import { exampleFive, scrimsForDisplay } from "./scrims/example.ts";
import { countRecord, listScrims, sameFive, wantedLineup } from "./scrims/counts.ts";
import { isScrimMap, validateFive, type OwnScrims, type Tier, type ScrimBook } from "./scrims/model.ts";
import { editNotes, emptyFive, type Plan, type Slots } from "./coachPlan.ts";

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
  const five = wantedLineup(book, map, tier)?.five;
  if (!five) return null;
  return { example, map, tier, five, record: practiceOn(book, map, five)! };
}

export function applyPractice(plan: Plan, pool: readonly string[], choice: NonNullable<ReturnType<typeof practiceLineup>>) {
  const { tier, map, five, example } = choice;
  return editNotes(plan, pool, map, { tier, [tier]: [...five] }, example ? "example" : "ours");
}

/** Determine available actions without exposing practice results. */
export function practiceOptions(own: OwnScrims, map: string, tier: Tier) {
  if (!isScrimMap(map)) return null;
  const wanted = wantedLineup(own, map, tier);
  const latest = listScrims(own.scrims, map)[0];
  if (wanted || latest) return { example: false, five: wanted?.five ?? latest.five };
  if (own.scrims.length || Object.values(own.wanted).some(Boolean) ||
      Object.values(own.choices ?? {}).some(c => c?.sub)) return null;
  const sample = exampleFive(map, tier);
  return sample && { example: true, five: sample };
}

/** Keep calls, opponent choices and unmarked fives, including notes hidden by Undo. */
export function removeExamples<T extends { active: "A" | "B"; A: Pick<Plan, "notes">; B: Pick<Plan, "notes"> }>(book: T): T {
  function clean<P extends Pick<Plan, "notes">>(plan: P): P {
    const notes = { ...plan.notes };
    for (const [key, note] of Object.entries(notes)) {
      if (!note.example) continue;
      const { example, ...rest } = note;
      notes[key] = { ...rest, Main: example.Main ? emptyFive() : rest.Main, Sub: example.Sub ? emptyFive() : rest.Sub };
    }
    return { ...plan, notes };
  }
  return { ...book, A: clean(book.A), B: clean(book.B) };
}
