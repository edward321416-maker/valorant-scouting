// Pure state and validation for the scrim form and the five-agent picker.
import { listScrims } from "./counts.ts";
import {
  cleanOpponent, isDay, localDay, validateFive, validateScrimInput,
  type Five, type Rounds, type Scrim, type ScrimAgent, type ScrimBook, type ScrimInput, type ScrimMap,
} from "./model.ts";

export type FiveSlot = 0 | 1 | 2 | 3 | 4;
export type FiveSlots = readonly [
  ScrimAgent | null,
  ScrimAgent | null,
  ScrimAgent | null,
  ScrimAgent | null,
  ScrimAgent | null,
];

export interface FivePickerState {
  readonly slots: FiveSlots;
  readonly active: FiveSlot;
}

export type FiveSource = "wanted" | "last" | "manual" | "empty";

export interface ScrimFormState {
  readonly memo?: string;
  readonly video?: string;
  readonly date: string;
  readonly opponent: string;
  readonly map: ScrimMap | null;
  readonly ours: string;
  readonly theirs: string;
  readonly attackWon: string;
  readonly attackLost: string;
  readonly defenseWon: string;
  readonly defenseLost: string;
  readonly five: FivePickerState;
  readonly fiveTouched: boolean;
  readonly fiveSource: FiveSource;
}

export const FORM_FIELD_ORDER = [
  "date", "opponent", "map", "ours", "theirs", "attack", "defense", "sides", "memo", "video", "five",
] as const;
export type FormField = (typeof FORM_FIELD_ORDER)[number];

export type FormProblems = Partial<Record<FormField, string>>;
export type FormBuildResult =
  | { ok: true; value: ScrimInput }
  | { ok: false; problems: FormProblems; firstField: FormField };

const EMPTY_SLOTS: FiveSlots = [null, null, null, null, null];
const REGULATION_ROUNDS = 24;
const MAX_ROUNDS = 99;

export function createFivePicker(initial?: Five | null): FivePickerState {
  return {
    slots: initial ? [initial[0], initial[1], initial[2], initial[3], initial[4]] : EMPTY_SLOTS,
    active: 0,
  };
}

/** Pressing one of the five large places marks it. */
export function selectFiveSlot(state: FivePickerState, slot: FiveSlot): FivePickerState {
  return state.active === slot ? state : { ...state, active: slot };
}

/** Pressing a small face places that agent in the marked slot and advances to the next empty slot, or marks its existing slot. */
export function pickFiveAgent(state: FivePickerState, agent: ScrimAgent): FivePickerState {
  const existing = state.slots.indexOf(agent);
  if (existing !== -1) {
    return selectFiveSlot(state, existing as FiveSlot);
  }
  const next: [ScrimAgent | null, ScrimAgent | null, ScrimAgent | null, ScrimAgent | null, ScrimAgent | null] = [
    state.slots[0], state.slots[1], state.slots[2], state.slots[3], state.slots[4],
  ];
  next[state.active] = agent;
  let nextActive: FiveSlot = state.active;
  for (let offset = 1; offset <= 4; offset++) {
    const candidate = ((state.active + offset) % 5) as FiveSlot;
    if (next[candidate] === null) {
      nextActive = candidate;
      break;
    }
  }
  return { slots: next, active: nextActive };
}

/** Extract a complete Five when all five slots are filled, else null. */
export function toFive(slots: FiveSlots): Five | null {
  const [a, b, c, d, e] = slots;
  return a && b && c && d && e ? [a, b, c, d, e] : null;
}

/** Default five and its source when choosing a map: wanted five, else last scrim on that map, else empty. */
export function defaultFiveWithSource(map: ScrimMap, book: ScrimBook): { five: Five | null; source: FiveSource } {
  const wanted = book.wanted[map];
  if (wanted) return { five: wanted, source: "wanted" };
  const latest = listScrims(book.scrims, map)[0];
  return latest ? { five: latest.five, source: "last" } : { five: null, source: "empty" };
}

/** Default five when choosing a map: the five we want there, else the last scrim on that map, else null. */
export function defaultFiveForMap(map: ScrimMap, book: ScrimBook): Five | null {
  return defaultFiveWithSource(map, book).five;
}

/** New blank form: date starts as today, no map chosen (unless presetMap given), empty scores and five. */
export function emptyScrimForm(now = new Date(), presetMap: ScrimMap | null = null, book?: ScrimBook): ScrimFormState {
  const base: ScrimFormState = {
    date: localDay(now),
    opponent: "",
    map: null,
    ours: "",
    theirs: "",
    attackWon: "",
    attackLost: "",
    defenseWon: "",
    defenseLost: "",
    five: createFivePicker(null),
    fiveTouched: false,
    fiveSource: "empty",
  };
  return presetMap && book ? chooseFormMap(base, presetMap, book) : presetMap ? { ...base, map: presetMap } : base;
}

/** Populate the form from an existing scrim for editing. */
export function scrimFormFromScrim(scrim: Scrim): ScrimFormState {
  return {
    ...(scrim.memo !== undefined && { memo: scrim.memo }),
    ...(scrim.video !== undefined && { video: scrim.video }),
    date: scrim.date,
    opponent: scrim.opponent,
    map: scrim.map,
    ours: String(scrim.ours),
    theirs: String(scrim.theirs),
    attackWon: scrim.attack ? String(scrim.attack.won) : "",
    attackLost: scrim.attack ? String(scrim.attack.lost) : "",
    defenseWon: scrim.defense ? String(scrim.defense.won) : "",
    defenseLost: scrim.defense ? String(scrim.defense.lost) : "",
    five: createFivePicker(scrim.five),
    fiveTouched: true,
    fiveSource: "manual",
  };
}

/** Choose a map in the form, auto-filling the five unless the coach already chose agents by hand. */
export function chooseFormMap(state: ScrimFormState, map: ScrimMap, book: ScrimBook): ScrimFormState {
  if (state.fiveTouched) return { ...state, map };
  const { five, source } = defaultFiveWithSource(map, book);
  return {
    ...state,
    map,
    five: createFivePicker(five),
    fiveSource: source,
  };
}

export function selectFormSlot(state: ScrimFormState, slot: FiveSlot): ScrimFormState {
  return { ...state, five: selectFiveSlot(state.five, slot) };
}

export function pickFormAgent(state: ScrimFormState, agent: ScrimAgent): ScrimFormState {
  const nextFive = pickFiveAgent(state.five, agent);
  const changed = nextFive.slots !== state.five.slots;
  return {
    ...state,
    five: nextFive,
    fiveTouched: state.fiveTouched || changed,
    fiveSource: changed ? "manual" : state.fiveSource,
  };
}

/** "Save and add another": keep date and opponent and empty everything else. */
export function resetFormForAnother(state: ScrimFormState): ScrimFormState {
  return {
    date: state.date,
    opponent: state.opponent,
    map: null,
    ours: "",
    theirs: "",
    attackWon: "",
    attackLost: "",
    defenseWon: "",
    defenseLost: "",
    five: createFivePicker(null),
    fiveTouched: false,
    fiveSource: "empty",
  };
}

function parseWholeCount(raw: string): { kind: "empty" } | { kind: "invalid" } | { kind: "ok"; value: number } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { kind: "empty" };
  if (!/^\d+$/.test(trimmed)) return { kind: "invalid" };
  const value = Number(trimmed);
  return Number.isInteger(value) && value >= 0 && value <= MAX_ROUNDS ? { kind: "ok", value } : { kind: "invalid" };
}

function parseSide(
  wonRaw: string,
  lostRaw: string,
  label: "attack" | "defense",
  ours: number | null,
  theirs: number | null,
): { ok: true; value: Rounds | null } | { ok: false; message: string } {
  const won = parseWholeCount(wonRaw);
  const lost = parseWholeCount(lostRaw);
  if (won.kind === "empty" && lost.kind === "empty") return { ok: true, value: null };
  if (won.kind === "empty" || lost.kind === "empty") {
    return { ok: false, message: `Enter both ${label} rounds, or leave both empty.` };
  }
  if (won.kind === "invalid" || lost.kind === "invalid") {
    return { ok: false, message: `Enter whole numbers from 0 to 99 for ${label}.` };
  }
  if ((ours !== null && won.value > ours) || (theirs !== null && lost.value > theirs)) {
    const cap = label === "attack" ? "Attack" : "Defense";
    return { ok: false, message: `${cap} rounds cannot be more than the score.` };
  }
  return { ok: true, value: { won: won.value, lost: lost.value } };
}

/** Validate the typed form state and turn it into ScrimInput for addScrim / updateScrim. */
export function buildScrimInput(state: ScrimFormState, now = new Date()): FormBuildResult {
  const problems: FormProblems = {};

  const date = state.date.trim();
  const tomorrow = new Date(now.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.length === 0) problems.date = "Enter a date.";
  else if (!isDay(date)) problems.date = "Enter a valid date from 2020 to 2099.";
  else if (date > localDay(tomorrow)) problems.date = "Enter a date no later than tomorrow.";

  const opponent = cleanOpponent(state.opponent);
  if (opponent.length === 0) problems.opponent = "Enter who we played.";
  else if ([...opponent].length > 40) problems.opponent = "Use 40 characters or fewer.";

  if (state.map === null) problems.map = "Choose a map.";

  const oursParsed = parseWholeCount(state.ours);
  const theirsParsed = parseWholeCount(state.theirs);
  const ours = oursParsed.kind === "ok" ? oursParsed.value : null;
  const theirs = theirsParsed.kind === "ok" ? theirsParsed.value : null;
  if (oursParsed.kind === "empty" && theirsParsed.kind === "empty") {
    problems.ours = "Enter the score.";
  } else {
    if (oursParsed.kind === "empty") problems.ours = "Enter our rounds.";
    else if (oursParsed.kind === "invalid") problems.ours = "Enter a whole number from 0 to 99.";
    if (theirsParsed.kind === "empty") problems.theirs = "Enter their rounds.";
    else if (theirsParsed.kind === "invalid") problems.theirs = "Enter a whole number from 0 to 99.";
    if (ours === 0 && theirs === 0) problems.ours = "Enter at least one round.";
  }

  const attack = parseSide(state.attackWon, state.attackLost, "attack", ours, theirs);
  if (!attack.ok) problems.attack = attack.message;
  const defense = parseSide(state.defenseWon, state.defenseLost, "defense", ours, theirs);
  if (!defense.ok) problems.defense = defense.message;

  if (ours !== null && theirs !== null && attack.ok && defense.ok && attack.value && defense.value) {
    const wonSum = attack.value.won + defense.value.won;
    const lostSum = attack.value.lost + defense.value.lost;
    if (wonSum > ours || lostSum > theirs) {
      problems.sides = "Attack and defense cannot be more than the score.";
    } else if (ours + theirs <= REGULATION_ROUNDS && (wonSum !== ours || lostSum !== theirs)) {
      problems.sides = "Attack and defense do not add up to the score.";
    }
  }

  const five = toFive(state.five.slots);
  if (!five) {
    problems.five = "Choose five agents.";
  } else {
    const checkedFive = validateFive(five);
    if (!checkedFive.ok) problems.five = checkedFive.problem.message;
  }

  const firstField = FORM_FIELD_ORDER.find((field) => problems[field] !== undefined);
  if (firstField) return { ok: false, problems, firstField };

  const video = state.video?.trim();
  const checked = validateScrimInput({
    ...(state.memo && { memo: state.memo }),
    ...(video && { video }),
    date,
    opponent,
    map: state.map,
    ours,
    theirs,
    attack: attack.ok ? attack.value : null,
    defense: defense.ok ? defense.value : null,
    five,
  }, now);
  if (!checked.ok) {
    const fallbackField: FormField = (FORM_FIELD_ORDER as readonly string[]).includes(checked.problem.field)
      ? checked.problem.field as FormField
      : "date";
    return { ok: false, problems: { [fallbackField]: checked.problem.message }, firstField: fallbackField };
  }
  return { ok: true, value: checked.value };
}

export interface VersionConflict<T> {
  readonly stored: T;
  readonly again: boolean;
}

/**
 * Decide the next conflict panel state when storage rejects a save as changed-elsewhere.
 * Keeps the existing panel (and its headline) when the stored version matches what the panel already shows;
 * switches to `again: true` only when the stored version differs.
 */
export function nextVersionConflict<T>(
  prev: VersionConflict<T> | null,
  fresh: T,
  sameVersion: (a: T, b: T) => boolean,
): VersionConflict<T> {
  if (!prev) return { stored: fresh, again: false };
  if (sameVersion(prev.stored, fresh)) return prev;
  return { stored: fresh, again: true };
}
