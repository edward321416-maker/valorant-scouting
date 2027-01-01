// Riot map veto. Missing format means the original Bo3.
// It does not infer a competition's rules or predict the opponent's moves.
import { sameFive } from "./scrims/counts.ts";
import { validateFive, type Tier, isScrimMap, type ScrimAgent, type ScrimMap } from "./scrims/model.ts";

export type Team = "us" | "them";
export type Format = "bo3" | "bo5" | "upper-bo5";
export type Start = "Attack" | "Defense";
export type Move = { map: string } | { side: Start };
export type Slots = readonly (ScrimAgent | null)[];
export interface Notes {
  opponent?: Slots;
  example?: Partial<Record<Tier, true>>;
  Main: Slots;
  Sub: Slots;
  tier: "Main" | "Sub";
  attack: string;
  defense: string;
}
export interface Plan {
  first: Team;
  format?: Format;
  upper?: Team;
  moves: readonly Move[];
  notes: Readonly<Record<string, Notes>>;
  set: number;
}
export interface Book {
  active: "A" | "B";
  A: Plan;
  B: Plan;
}
export const fresh = (): Plan => ({ first: "us", moves: [], notes: {}, set: 0 });
export const startBook = (): Book => ({ active: "A", A: fresh(), B: fresh() });
export const vetoActionLabel = (plan: Plan, key: Book["active"]): string =>
  `${plan.moves.length ? "Review" : "Start"} Plan ${key} veto`;
export const emptyFive = (): Slots => [null, null, null, null, null];
export const blankNotes = (): Notes => ({ Main: emptyFive(), Sub: emptyFive(), tier: "Main", attack: "", defense: "" });
export const noteKey = (set: number, map: string) => set + ":" + map;
export const other = (team: Team): Team => team === "us" ? "them" : "us";

export function playable(pool: { status: string; maps: readonly string[] }, maps: readonly string[]): maps is readonly ScrimMap[] {
  return pool.status === "known" && Array.isArray(pool.maps) && pool.maps.length === 7 &&
    new Set(pool.maps).size === 7 && maps.length === 7 && new Set(maps).size === 7 &&
    maps.every((m) => isScrimMap(m) && pool.maps.includes(m));
}

export const formatOf = (plan: Pick<Plan, "format">) => plan.format ?? "bo3";

/** The settings with a patch applied. The upper team exists only for the upper-bracket format. */
export function withSettings<T extends Pick<Plan, "first" | "format" | "upper">>(plan: T, updates: Partial<Pick<Plan, "first" | "format" | "upper">>): T {
  const next = { ...plan, ...updates };
  if (formatOf(next) === "upper-bo5") next.upper ??= "us";
  else delete next.upper;
  return next;
}

export function configure(book: Book, patch: Partial<Pick<Plan, "first" | "format" | "upper">>): Book {
  const key = book.active, peer = key === "A" ? "B" : "A";
  if (book[key].moves.length) return book;
  const next = { ...book, [key]: withSettings(book[key], patch) };
  if (patch.format && !book[peer].moves.length) next[peer] = withSettings(book[peer], { format: patch.format });
  return next;
}

export const reset = (plan: Plan): Plan => ({ ...plan, moves: [], notes: {}, set: 0 });
export const undo = (plan: Plan): Plan => ({ ...plan, moves: plan.moves.slice(0, -1), set: 0 });

export interface SetChoice {
  number: number;
  map?: string;
  picker: Team | null;
  chooser: Team;
  side?: Start;
  ours?: Start;
}
export function simulate(plan: Plan, pool: readonly string[]) {
  const a = plan.first, b = other(a);
  const maps = plan.moves.flatMap((x) => "map" in x ? [x.map] : []);
  const sides = plan.moves.flatMap((x) => "side" in x ? [x.side] : []);
  const bo3 = formatOf(plan) === "bo3";
  const upper = plan.format === "upper-bo5" ? plan.upper : undefined;
  const played = bo3 ? [2, 3, 6] : [2, 3, 4, 5, 6];
  const decider = bo3 ? a : b;
  const turns = [upper ?? a, upper ?? b, a, b, a, b, decider].map((team, i) => ({
    team, action: i === 6 ? "Decider" : played.includes(i) ? "Pick" : "Ban",
    map: i === 6 && maps.length === 6 ? pool.find((m) => !maps.includes(m)) : maps[i],
  }));
  const sets = played.map((turn, i): SetChoice => {
    const picker = turn === 6 ? null : turns[turn].team;
    const chooser = picker ? other(picker) : decider;
    const side = sides[i];
    const ours = !side || chooser === "us" ? side : side === "Attack" ? "Defense" : "Attack";
    return { number: i + 1, map: turns[turn].map, picker, chooser, side, ours };
  });
  const waiting = sets.findIndex((s) => s.map && !s.side);
  const current = waiting >= 0 ? played[waiting] : maps.length === 6 ? 7 : maps.length;
  return { pool, turns, sets, waiting, current, done: current === 7, available: pool.filter((m) => !maps.includes(m)) };
}
export type Simulation = ReturnType<typeof simulate>;

export function advance(plan: Plan, pool: readonly string[], move: Move): Plan {
  const view = simulate(plan, pool);
  if (view.done || !playable({ status: "known", maps: pool }, pool)) return plan;
  if ("map" in move ? view.waiting >= 0 || !view.available.includes(move.map)
    : view.waiting < 0 || !["Attack", "Defense"].includes(move.side)) return plan;
  return { ...plan, moves: [...plan.moves, move] };
}

/** Also for the books of answer sheets: a copy is the whole of one plan. */
export function copyToOther<P>(book: { active: "A" | "B"; A: P; B: P }): { active: "A" | "B"; A: P; B: P } {
  const active = book.active === "A" ? "B" : "A";
  return { ...book, active, [active]: structuredClone(book[book.active]) };
}

export function editNotes(plan: Plan, pool: readonly string[], map: string, patch: Partial<Omit<Notes, "example">>, source?: "ours" | "example"): Plan {
  const view = simulate(plan, pool);
  if (!view.done || view.sets[plan.set]?.map !== map) return plan;
  const key = noteKey(plan.set, map);
  const previous = plan.notes[key] ?? blankNotes();
  const notes = { ...previous, ...patch };
  const flags = { ...previous.example };
  for (const tier of ["Main", "Sub"] as const) {
    if (!patch[tier]) continue;
    const before = validateFive(previous[tier]), after = validateFive(notes[tier]);
    if (source === "example" && after.ok) flags[tier] = true;
    else if (source === "ours" || !before.ok || !after.ok || !sameFive(before.value, after.value)) delete flags[tier];
  }
  if (flags.Main || flags.Sub) notes.example = flags;
  else delete notes.example;
  return { ...plan, notes: { ...plan.notes, [key]: notes } };
}
