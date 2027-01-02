// What Map veto shows and presses of an answer sheet (coachSheet.ts): the shown line, the columns, the question, the title.
// Facts only: rows are sorted by what the opponent did, nothing is rated or predicted. Pure.
import {
  addRow, answerAt, chooseRow, setAnswer, setsOf, shapeOf, theirTurnsBefore, walk, type Answer, type Shape, type Sheet,
} from "./coachSheet.ts";
import { listWords, mapName } from "./names.ts";

/** In `of` observed vetoes with this map they banned (or picked) it `n` times. */
export interface Count {
  n: number;
  of: number;
}
/** `action` is "Ban" or "Pick". Null when no veto of theirs with this map was counted. */
export type CountOf = (map: string, action: string) => Count | null;

/** By share of the observed vetoes, then by the number, then by name; maps without a count stand at the end. */
export function byShare(maps: readonly string[], countOf: CountOf, action: string): string[] {
  return [...maps].sort((a, b) => {
    const x = countOf(a, action), y = countOf(b, action);
    if (x && y) return y.n * x.of - x.n * y.of || y.n - x.n || a.localeCompare(b);
    return x ? -1 : y ? 1 : a.localeCompare(b);
  });
}

const ourTurnAfter = (shape: Shape, turn: number) => shape.turns.slice(turn + 1).some((t) => t.team === "us");
const answersAt = (shape: Shape, turn: number) => shape.turns[turn + 1]?.team === "us" ? turn + 1 : null;
/** Our turns before their first one. */
export const firstTurns = (shape: Shape) => shape.turns.slice(0, shape.turns.findIndex((t) => t.team === "them")).map((_, i) => i);
/** "first ban", "second ban", "first pick": the place of one of our turns among ours of the same kind. */
function nthTurn(shape: Shape, turn: number, team: "us" | "them") {
  const { action } = shape.turns[turn];
  const before = shape.turns.slice(0, turn).filter((t) => t.team === team && t.action === action).length;
  return (before ? "second " : "first ") + action.toLowerCase();
}

/** Their maps and every used map before `turn` on the line of `sheet`. */
export function before(sheet: Sheet, turn: number) {
  const { used, theirs } = walk(sheet);
  return { used: used.slice(0, turn), theirs: theirs.slice(0, theirTurnsBefore(shapeOf(sheet), turn)) };
}

/** The shown line as a sheet: the saved line, going on over a turn of theirs without a usable row with a suggested one, the
 *  first row from the top whose answer is open (the top row when all are answered or the column has no answers). Their last
 *  turn with nothing of ours after it is never suggested. The same sheet when nothing is suggested. */
export function shownSheet(sheet: Sheet, pool: readonly string[], countOf: CountOf): Sheet {
  let shown = sheet;
  for (;;) {
    const shape = shapeOf(shown), { line, used, theirs } = walk(shown), turn = line.length, next = shape.turns[turn];
    if (!next || next.team !== "them" || !ourTurnAfter(shape, turn)) return shown;
    const rows = byShare(pool.filter((m) => !used.includes(m)), countOf, next.action), answer = answersAt(shape, turn);
    const open = answer === null ? rows[0] :
      rows.find((m) => answerAt(shown, answer, [...theirs, m], [...used, m]).state !== "given") ?? rows[0];
    if (open === undefined) return shown;
    const added = addRow(shown, turn, theirs, open);
    if (added === shown) return shown;
    shown = added;
  }
}

/** One press. A press that changes the sheet also saves the suggested rows on the line after it. */
export function pressed(sheet: Sheet, pool: readonly string[], countOf: CountOf, change: (sheet: Sheet) => Sheet): Sheet {
  const after = change(sheet);
  return after === sheet ? sheet : shownSheet(after, pool, countOf);
}

export interface Row {
  map: string;
  count: Count | null;
  /** The row on the line. */
  on: boolean;
  /** Our answer to it, or null where the column has no answers. */
  answer: Answer | null;
}
export interface Column {
  turn: number;
  action: string;
  /** Our turn right after it; null when their next turn follows at once. */
  answerTurn: number | null;
  /** "Then if": not their first turn. */
  later: boolean;
  /** False when a turn before it has no map: then there are no rows. */
  reached: boolean;
  rows: Row[];
}

/** One column for each turn of theirs that has a turn of ours after it. `shown` is shownSheet(). */
export function columnsOf(shown: Sheet, pool: readonly string[], countOf: CountOf): Column[] {
  const shape = shapeOf(shown), { line } = walk(shown);
  return shape.turns.flatMap(({ team, action }, turn) => {
    if (team !== "them" || !ourTurnAfter(shape, turn)) return [];
    const answerTurn = answersAt(shape, turn), reached = line.length >= turn, { used, theirs } = before(shown, turn);
    const rows = !reached ? [] : byShare(pool.filter((m) => !used.includes(m)), countOf, action).map((map): Row => ({
      map, count: countOf(map, action), on: line[turn]?.map === map,
      answer: answerTurn === null ? null : answerAt(shown, answerTurn, [...theirs, map], [...used, map]),
    }));
    return [{ turn, action, answerTurn, later: theirTurnsBefore(shape, turn) > 0, reached, rows }];
  });
}

/** Their last ban or pick when nothing of ours follows it: the two maps left, once the line gets there. */
export function lastPart(shown: Sheet, pool: readonly string[], countOf: CountOf) {
  const shape = shapeOf(shown), { line } = walk(shown);
  const turn = shape.turns.findIndex((t, i) => t.team === "them" && !ourTurnAfter(shape, i));
  if (turn < 0 || line.length < turn) return null;
  const { action } = shape.turns[turn], { used } = before(shown, turn);
  return {
    turn, action, maps: byShare(pool.filter((m) => !used.includes(m)), countOf, action),
    chosen: line[turn]?.map,
    /** The set it decides: it stands right before this one. */
    decides: shape.sets.findIndex((s) => s.turn >= turn),
    /** The other map is this set. */
    other: shape.sets.length,
  };
}

/** The first open turn of ours on the shown line; when none is open, our last turn on it. */
export function defaultAsked(shown: Sheet): number {
  const shape = shapeOf(shown), { line } = walk(shown);
  if (shape.turns[line.length]?.team === "us") return line.length;
  return shape.turns.slice(0, line.length).reduce((last, t, i) => t.team === "us" ? i : last, 0);
}
/** A turn of ours the shown line still reaches. */
export const canAsk = (shown: Sheet, turn: number) => shapeOf(shown).turns[turn]?.team === "us" && walk(shown).line.length >= turn;

/** A press on a row: it goes to the front and our next turn after it is asked. */
export function pressRow(sheet: Sheet, shown: Sheet, turn: number, map: string) {
  const shape = shapeOf(sheet), asked = shape.turns.findIndex((t, i) => i > turn && t.team === "us");
  return { sheet: chooseRow(sheet, turn, before(shown, turn).theirs, map), asked: asked < 0 ? null : asked };
}

/** A press on a map card: the answer to the asked turn; then the next open row of the column right before it (the first from
 *  the top) goes to the front and is asked. Our own first turns are asked one after the other, then the first column. */
export function pressCard(sheet: Sheet, pool: readonly string[], countOf: CountOf, asked: number, map: string) {
  const shape = shapeOf(sheet), shownBefore = shownSheet(sheet, pool, countOf);
  const answered = setAnswer(sheet, asked, before(shownBefore, asked).theirs, map);
  const firsts = firstTurns(shape);
  if (firsts.includes(asked)) {
    if (firsts.includes(asked + 1)) return { sheet: answered, asked: asked + 1 };
    const shown = answered === sheet ? sheet : shownSheet(answered, pool, countOf);
    const column = columnsOf(shown, pool, countOf).find((c) => c.answerTurn !== null);
    return { sheet: shown, asked: column?.answerTurn ?? asked };
  }
  const shown = shownSheet(answered, pool, countOf);
  const column = columnsOf(shown, pool, countOf).find((c) => c.answerTurn === asked);
  const open = column?.rows.find((r) => r.answer && r.answer.state !== "given");
  if (!column || !open || column.answerTurn === null) return { sheet: answered, asked };
  return { sheet: chooseRow(answered, column.turn, before(shown, column.turn).theirs, open.map), asked: column.answerTurn };
}

/** The rows "Use <map> for the other open rows" fills: those of the column before `asked` with no saved answer (not the
 *  struck-through ones), where the map is free and is not the row itself. */
export function fillTargets(shown: Sheet, pool: readonly string[], asked: number, map: string): string[] {
  const turn = asked - 1, shape = shapeOf(shown);
  if (shape.turns[turn]?.team !== "them" || walk(shown).line.length < turn) return [];
  const { used, theirs } = before(shown, turn);
  if (used.includes(map)) return [];
  return pool.filter((m) => !used.includes(m) && m !== map &&
    answerAt(shown, asked, [...theirs, m], [...used, m]).state === "missing");
}
export function fill(sheet: Sheet, shown: Sheet, pool: readonly string[], asked: number, map: string): Sheet {
  const { theirs } = before(shown, asked - 1);
  return fillTargets(shown, pool, asked, map).reduce((s, row) => setAnswer(s, asked, [...theirs, row], map), sheet);
}

/** The first thing missing on the shown line, for the bar: maps in the order of the turns, then sides in that of the sets. */
export function stillOpen(shown: Sheet, pool: readonly string[]): string | null {
  const shape = shapeOf(shown), { line } = walk(shown), turn = line.length, next = shape.turns[turn];
  if (next) {
    const act = next.action.toLowerCase();
    if (next.team === "them") return (ourTurnAfter(shape, turn) ? "their " : "their last ") + act;
    return "our " + (firstTurns(shape).includes(turn) ? nthTurn(shape, turn, "us") : act);
  }
  const set = setsOf(shown, pool).find((s) => !s.ours);
  return set ? `set ${set.number} side` : null;
}

/** "bans Sunset and Ascent, then picks Lotus": what they did before the asked turn. */
function theirMoves(shown: Sheet, turn: number) {
  const said: { act: string; maps: string[] }[] = [];
  for (const { team, action, map } of walk(shown).line.slice(0, turn)) {
    if (team !== "them") continue;
    const act = action.toLowerCase() + "s", last = said.at(-1);
    if (last?.act === act) last.maps.push(mapName(map));
    else said.push({ act, maps: [mapName(map)] });
  }
  return said.map((s) => s.act + " " + listWords(s.maps, "and")).join(", then ");
}

/** The title line: the question of the asked turn, with its answer once given. */
export function titleText(shown: Sheet, asked: number, them: string): string {
  const shape = shapeOf(shown), act = shape.turns[asked].action.toLowerCase();
  const answer = walk(shown).line[asked]?.map, moves = theirMoves(shown, asked);
  if (moves) return `If ${them} ${moves}, we ${act}${answer ? " " + mapName(answer) : "…"}`;
  const nth = nthTurn(shape, asked, "us").split(" ")[0];
  return answer ? `We ${act} ${mapName(answer)} ${nth}` : `Which map do we ${act} ${nth}?`;
}

/** "5 of 6 first bans answered", for the first column with answers. */
export function answeredText(shown: Sheet, columns: readonly Column[]): string | null {
  const column = columns.find((c) => c.answerTurn !== null);
  if (!column?.reached) return null;
  const given = column.rows.filter((r) => r.answer?.state === "given").length;
  return `${given} of ${column.rows.length} ${nthTurn(shapeOf(shown), column.turn, "them")}s answered`;
}

/** The open part of "If this happens": the one the coach pressed while it still has its map, else the first undecided one:
 *  their last ban or pick as soon as it can be chosen, then the first set whose map is known and whose side is open. */
export function openPart(shown: Sheet, pool: readonly string[], countOf: CountOf, chosen: number | "last" | null): number | "last" | null {
  const sets = setsOf(shown, pool), last = lastPart(shown, pool, countOf);
  if (chosen === "last" ? !!last : chosen !== null && !!sets[chosen]?.map) return chosen;
  if (last && !last.chosen) return "last";
  const set = sets.findIndex((s) => s.map && !s.ours);
  return set < 0 ? null : set;
}

/** Opponent names longer than 13 characters (after shortTeam) become "they" in column heads and the right column. */
export const LONG_OPPONENT = 13;

export function columnHead(column: Column, index: number, them: string): string {
  if (!column.reached && index > 0) return "Then…";
  const act = column.action.toLowerCase();
  const lead = column.later ? "Then if" : "If";
  return them.length > LONG_OPPONENT ? `${lead} they ${act}…` : `${lead} ${them} ${act}s…`;
}

export function lastHead(action: string, them: string): string {
  const act = action.toLowerCase();
  return them.length > LONG_OPPONENT ? `They ${act} last` : `${them} ${act}s last`;
}

/** What "4 of 5" means, once; `action` is that of their first turn. */
export function countsText(pool: readonly string[], countOf: CountOf, action: string, them: string): string {
  const top = countOf(byShare(pool, countOf, action)[0], action);
  if (!top) return `No vetoes of ${them} on record this stage`;
  const totals = new Set(pool.flatMap((m) => countOf(m, action)?.of ?? []));
  return `${top.n} of ${top.of} = banned or picked in ${top.n} of ${totals.size === 1 ? "their" : "the"} ${top.of} observed vetoes ` +
    (totals.size === 1 ? "this stage" : "with that map");
}
