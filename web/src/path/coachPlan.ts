// Match prep. The order below is the coach's provisional Bo3 simulation.
// It does not infer a competition's rules or predict the opponent's moves.
import { isScrimMap, type ScrimAgent, type ScrimMap } from "./scrims/model.ts";

export type Team = "us" | "them";
export type Start = "Attack" | "Defense";
export type Move = { map: string } | { side: Start };
export type Slots = readonly (ScrimAgent | null)[];
export interface Notes {
  opponent?: Slots;
  Main: Slots;
  Sub: Slots;
  tier: "Main" | "Sub";
  attack: string;
  defense: string;
}
export interface Plan {
  first: Team;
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
export const emptyFive = (): Slots => [null, null, null, null, null];
export const blankNotes = (): Notes => ({ Main: emptyFive(), Sub: emptyFive(), tier: "Main", attack: "", defense: "" });
export const noteKey = (set: number, map: string) => set + ":" + map;
export const other = (team: Team): Team => team === "us" ? "them" : "us";

export function playable(pool: { status: string; maps: readonly string[] }, maps: readonly string[]): maps is readonly ScrimMap[] {
  return pool.status === "known" && Array.isArray(pool.maps) && pool.maps.length === 7 &&
    new Set(pool.maps).size === 7 && maps.length === 7 && new Set(maps).size === 7 &&
    maps.every((m) => isScrimMap(m) && pool.maps.includes(m));
}

export interface SetChoice {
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
  const turns = [a, b, a, b, a, b, a].map((team, i) => ({
    team, action: ["Ban", "Ban", "Pick", "Pick", "Ban", "Ban", "Decider"][i],
    map: i === 6 && maps.length === 6 ? pool.find((m) => !maps.includes(m)) : maps[i],
  }));
  const sets = [2, 3, 6].map((turn, i): SetChoice => {
    const picker = i === 2 ? null : turns[turn].team;
    const chooser = picker ? other(picker) : a;
    const side = sides[i];
    const ours = !side || chooser === "us" ? side : side === "Attack" ? "Defense" : "Attack";
    return { map: turns[turn].map, picker, chooser, side, ours };
  });
  const waiting = sets.findIndex((s) => s.map && !s.side);
  const current = waiting >= 0 ? [2, 3, 6][waiting] : maps.length === 6 ? 7 : maps.length;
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

export function copyToOther(book: Book): Book {
  const active = book.active === "A" ? "B" : "A";
  return { ...book, active, [active]: structuredClone(book[book.active]) };
}

export function editNotes(plan: Plan, pool: readonly string[], map: string, patch: Partial<Notes>): Plan {
  const view = simulate(plan, pool);
  if (!view.done || view.sets[plan.set]?.map !== map) return plan;
  const key = noteKey(plan.set, map);
  return { ...plan, notes: { ...plan.notes, [key]: { ...(plan.notes[key] ?? blankNotes()), ...patch } } };
}
