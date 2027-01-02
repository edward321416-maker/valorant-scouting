// The answer sheet of Map veto. A plan (A, B) is a whole sheet: for each of the eight veto orders, our answers, the maps
// chosen for their turns and our starting sides. Set prep and Brief read the one line through it, as a Plan. Pure.
// The order of turns, who picked a set and who chooses a side come only from simulate (coachPlan.ts).
import { formatOf, noteKey, simulate, withSettings, type Move, type Plan, type Start, type Team } from "./coachPlan.ts";

export const ORDER_IDS = [
  "bo3:us", "bo3:them", "bo5:us", "bo5:them",
  "upper-bo5:us:us", "upper-bo5:us:them", "upper-bo5:them:us", "upper-bo5:them:them",
] as const;
export type OrderId = (typeof ORDER_IDS)[number];

/** Keys: "turn:their maps before it" for answers and rows, "set index:map" (0 to 4, as notes) for sides. */
export interface Order {
  /** Our turn and the situation: our map. */
  answers: Readonly<Record<string, string>>;
  /** Their turn and the situation: the maps chosen for them, newest first. */
  rows: Readonly<Record<string, readonly string[]>>;
  /** Set and map: OUR starting side. */
  sides: Readonly<Record<string, Start>>;
}
export type Settings = Pick<Plan, "first" | "format" | "upper">;
export interface Sheet extends Settings {
  notes: Plan["notes"];
  set: number;
  orders: Readonly<Record<OrderId, Order>>;
}
export interface SheetBook {
  active: "A" | "B";
  A: Sheet;
  B: Sheet;
}

const blankOrders = () =>
  Object.fromEntries(ORDER_IDS.map((id) => [id, { answers: {}, rows: {}, sides: {} }])) as unknown as Sheet["orders"];
export const freshSheet = (): Sheet => ({ first: "us", notes: {}, set: 0, orders: blankOrders() });
export const startSheets = (): SheetBook => ({ active: "A", A: freshSheet(), B: freshSheet() });

export const orderId = (s: Settings): OrderId =>
  (formatOf(s) === "upper-bo5" ? `upper-bo5:${s.first}:${s.upper}` : `${formatOf(s)}:${s.first}`) as OrderId;

export function orderSettings(id: OrderId): Settings {
  const [format, first, upper] = id.split(":") as [Settings["format"], Team, Team | undefined];
  return upper ? { first, format, upper } : { first, format };
}

export interface Shape {
  /** Turns 0 to 5. */
  turns: readonly { team: Team; action: string }[];
  /** The sets in playing order; the decider has turn 6 and no picker. */
  sets: readonly { turn: number; picker: Team | null; chooser: Team }[];
}
export function shapeOf({ first, format, upper }: Settings): Shape {
  const view = simulate({ first, format, upper, moves: [], notes: {}, set: 0 }, []);
  const played = view.turns.flatMap((t, i) => t.action === "Ban" ? [] : [i]);
  return {
    turns: view.turns.slice(0, 6).map(({ team, action }) => ({ team, action })),
    sets: view.sets.map(({ picker, chooser }, i) => ({ turn: played[i], picker, chooser })),
  };
}

/** `theirs`: their maps before this turn, in turn order. Only their two opening bans in a row are one in either order. */
export function situationKey(shape: Shape, turn: number, theirs: readonly string[]) {
  const maps = [...theirs];
  const opening = shape.turns.slice(0, 2).every((t) => t.team === "them" && t.action === "Ban");
  if (opening && maps.length > 1 && maps[0] > maps[1]) [maps[0], maps[1]] = [maps[1], maps[0]];
  return turn + ":" + maps.join(",");
}
export const theirTurnsBefore = (shape: Shape, turn: number) => shape.turns.slice(0, turn).filter((t) => t.team === "them").length;

/** The saved line: every turn from 0 on, up to the first one without a usable map. */
export function walk(sheet: Sheet) {
  const shape = shapeOf(sheet), order = sheet.orders[orderId(sheet)];
  const line: { turn: number; team: Team; action: string; map: string }[] = [];
  const used: string[] = [], theirs: string[] = [];
  for (const [turn, { team, action }] of shape.turns.entries()) {
    const key = situationKey(shape, turn, theirs);
    const answer = order.answers[key];
    const map = team === "them" ? order.rows[key]?.find((m) => !used.includes(m)) :
      answer !== undefined && !used.includes(answer) ? answer : undefined;
    if (map === undefined) break;
    used.push(map);
    if (team === "them") theirs.push(map);
    line.push({ turn, team, action, map });
  }
  return { line, used, theirs };
}

export type Answer = { map: string; state: "given" | "taken" } | { map?: undefined; state: "missing" };
/** Our answer at one of our turns. `used`: every map already on the line before it, theirs too. */
export function answerAt(sheet: Sheet, turn: number, theirs: readonly string[], used: readonly string[]): Answer {
  const map = sheet.orders[orderId(sheet)].answers[situationKey(shapeOf(sheet), turn, theirs)];
  return map === undefined ? { state: "missing" } : { map, state: used.includes(map) ? "taken" : "given" };
}

/** The same sheet when nothing changes; any change to the veto goes back to the first set. */
function edit(sheet: Sheet, change: (order: Order) => Order): Sheet {
  const id = orderId(sheet), before = sheet.orders[id], after = change(before);
  return after === before ? sheet : { ...sheet, set: 0, orders: { ...sheet.orders, [id]: after } };
}
const fits = (shape: Shape, turn: number, theirs: readonly string[], team: Team) =>
  shape.turns[turn]?.team === team && theirs.length === theirTurnsBefore(shape, turn) && new Set(theirs).size === theirs.length;

export function setAnswer(sheet: Sheet, turn: number, theirs: readonly string[], map: string): Sheet {
  const shape = shapeOf(sheet);
  if (!fits(shape, turn, theirs, "us") || theirs.includes(map)) return sheet;
  const key = situationKey(shape, turn, theirs);
  return edit(sheet, (o) => o.answers[key] === map ? o : { ...o, answers: { ...o.answers, [key]: map } });
}

/** Puts the row at the front of its list, so the line takes it. */
export function chooseRow(sheet: Sheet, turn: number, theirs: readonly string[], map: string): Sheet {
  const shape = shapeOf(sheet);
  if (!fits(shape, turn, theirs, "them") || theirs.includes(map)) return sheet;
  const key = situationKey(shape, turn, theirs);
  return edit(sheet, (o) => o.rows[key]?.[0] === map ? o :
    { ...o, rows: { ...o.rows, [key]: [map, ...(o.rows[key] ?? []).filter((m) => m !== map)] } });
}

/** Puts a suggested row at the END of its list: a row the coach chose stays in front of it (coachSheetView.ts). */
export function addRow(sheet: Sheet, turn: number, theirs: readonly string[], map: string): Sheet {
  const shape = shapeOf(sheet);
  if (!fits(shape, turn, theirs, "them") || theirs.includes(map)) return sheet;
  const key = situationKey(shape, turn, theirs);
  return edit(sheet, (o) => o.rows[key]?.includes(map) ? o : { ...o, rows: { ...o.rows, [key]: [...(o.rows[key] ?? []), map] } });
}

export function setSide(sheet: Sheet, set: number, map: string, ours: Start): Sheet {
  if (!shapeOf(sheet).sets[set] || (ours !== "Attack" && ours !== "Defense")) return sheet;
  const key = noteKey(set, map);
  return edit(sheet, (o) => o.sides[key] === ours ? o : { ...o, sides: { ...o.sides, [key]: ours } });
}

const turned = (side: Start): Start => side === "Attack" ? "Defense" : "Attack";

/** The line as today's Plan: each pick followed by its side, cut at the first missing map or side, so always legal. */
export function planOf(sheet: Sheet, pool: readonly string[]): Plan {
  const shape = shapeOf(sheet), { sides } = sheet.orders[orderId(sheet)], { line, used } = walk(sheet);
  const moves: Move[] = [];
  const plan = (): Plan => ({
    first: sheet.first,
    ...(sheet.format && { format: sheet.format }),
    ...(sheet.upper && { upper: sheet.upper }),
    moves, notes: sheet.notes, set: sheet.set,
  });
  /** Adds the chooser's side of the set played on `map`; false when ours is not on the sheet. */
  function side(set: number, map: string) {
    const ours = sides[noteKey(set, map)];
    if (ours) moves.push({ side: shape.sets[set].chooser === "us" ? ours : turned(ours) });
    return !!ours;
  }
  for (const { turn, map } of line) {
    moves.push({ map });
    const set = shape.sets.findIndex((s) => s.turn === turn);
    if (set >= 0 && !side(set, map)) return plan();
  }
  const decider = line.length === 6 ? pool.find((m) => !used.includes(m)) : undefined;
  if (decider !== undefined) side(shape.sets.length - 1, decider);
  return plan();
}

/** The sets as Map veto draws them: from the sheet, so a later side can be there before an earlier one. */
export function setsOf(sheet: Sheet, pool: readonly string[]) {
  const { sides } = sheet.orders[orderId(sheet)], { line, used } = walk(sheet);
  return shapeOf(sheet).sets.map((set, i) => {
    const map = set.turn < 6 ? line[set.turn]?.map : line.length === 6 ? pool.find((m) => !used.includes(m)) : undefined;
    return { number: i + 1, ...set, map, ours: map === undefined ? undefined : sides[noteKey(i, map)] };
  });
}

/** Takes back what Set prep and Brief edit: agents, calls, examples and the open set. */
export const withEdits = (sheet: Sheet, { notes, set }: Plan): Sheet =>
  notes === sheet.notes && set === sheet.set ? sheet : { ...sheet, notes, set };

/** An old draft as a sheet, along its one line. Nothing is added for turns the line had not reached. */
export function sheetFromPlan(plan: Plan, pool: readonly string[]): Sheet {
  const view = simulate(plan, pool), shape = shapeOf(plan);
  const answers: Record<string, string> = {}, rows: Record<string, string[]> = {}, sides: Record<string, Start> = {};
  const theirs: string[] = [];
  for (const [turn, { team }] of shape.turns.entries()) {
    const map = view.turns[turn].map;
    if (map === undefined) break;
    const key = situationKey(shape, turn, theirs);
    if (team === "us") answers[key] = map;
    else {
      rows[key] = [map];
      theirs.push(map);
    }
  }
  view.sets.forEach((s, i) => {
    if (s.map !== undefined && s.ours) sides[noteKey(i, s.map)] = s.ours;
  });
  const { first, format, upper, notes, set } = plan;
  return {
    first, ...(format && { format }), ...(upper && { upper }), notes, set,
    orders: { ...blankOrders(), [orderId(plan)]: { answers, rows, sides } },
  };
}

/** Rows alone do not count: without answers, sides, agents and calls a plan is empty. */
export const isBlank = (sheet: Sheet) => !Object.keys(sheet.notes).length &&
  ORDER_IDS.every((id) => !Object.keys(sheet.orders[id].answers).length && !Object.keys(sheet.orders[id].sides).length);

export const resetSheet = (sheet: Sheet): Sheet => ({ ...sheet, notes: {}, set: 0, orders: blankOrders() });

/** Other settings, the same orders. The same sheet when nothing changes. */
export function settle(sheet: Sheet, patch: Partial<Settings>): Sheet {
  const next = withSettings(sheet, patch);
  return next.first === sheet.first && next.format === sheet.format && next.upper === sheet.upper ? sheet : { ...next, set: 0 };
}

/** Team A, format or upper team of the open plan. A format also reaches the other plan while that one is empty. */
export function configureSheets(book: SheetBook, patch: Partial<Settings>): SheetBook {
  const key = book.active, peer = key === "A" ? "B" : "A";
  const mine = settle(book[key], patch);
  const theirs = patch.format && isBlank(book[peer]) ? settle(book[peer], { format: patch.format }) : book[peer];
  return mine === book[key] && theirs === book[peer] ? book : { ...book, [key]: mine, [peer]: theirs };
}
