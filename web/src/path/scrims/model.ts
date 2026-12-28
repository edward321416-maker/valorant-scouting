
import { KNOWN_MAPS } from "../../prep/link.ts";
import { SCRIM_AGENTS } from "./agents.ts";

export const SCRIM_MAPS = KNOWN_MAPS;
export type ScrimMap = (typeof SCRIM_MAPS)[number];
export type ScrimAgent = (typeof SCRIM_AGENTS)[number]["key"];
export type Five = readonly [ScrimAgent, ScrimAgent, ScrimAgent, ScrimAgent, ScrimAgent];
export type WantedFives = Readonly<Partial<Record<ScrimMap, Five | null>>>;

export interface Rounds {
  readonly won: number;
  readonly lost: number;
}

export interface ScrimInput {
  readonly date: string;
  readonly opponent: string;
  readonly map: ScrimMap;
  readonly ours: number;
  readonly theirs: number;
  readonly attack?: Rounds | null;
  readonly defense?: Rounds | null;
  readonly five: Five;
}

export interface Scrim extends ScrimInput {
  readonly id: string;
  readonly changedAt: string;
}

export interface ScrimBook {
  readonly scrims: readonly Scrim[];
  readonly wanted: WantedFives;
}

export interface OwnScrims extends ScrimBook {
  readonly started: boolean;
}

export const EXAMPLE_ID_PREFIX = "example-";
const REGULATION_ROUNDS = 24;
const agentKeys = new Set<string>(SCRIM_AGENTS.map((agent) => agent.key));

export type Field = keyof Scrim | "scrim" | "sides";
export type Problem<F extends string> = { field: F; message: string };
export type Checked<T, F extends string> = { ok: true; value: T } | { ok: false; problem: Problem<F> };

export const invalid = <F extends string>(field: F, message: string) => ({ ok: false as const, problem: { field, message } });
export const valid = <T>(value: T) => ({ ok: true as const, value });

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isScrimMap = (value: unknown): value is ScrimMap =>
  typeof value === "string" && (SCRIM_MAPS as readonly string[]).includes(value);

export function isChangeTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

export function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && isChangeTime(value + "T00:00:00.000Z");
}

export const isScrimId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);

export function validateFive(value: unknown): Checked<Five, "five"> {
  if (!Array.isArray(value) || value.length !== 5) return invalid("five", "Choose five agents.");
  const isAgent = (key: unknown): key is ScrimAgent => typeof key === "string" && agentKeys.has(key);
  const [a, b, c, d, e] = value;
  if (!isAgent(a) || !isAgent(b) || !isAgent(c) || !isAgent(d) || !isAgent(e)) return invalid("five", "Choose playable agents.");
  if (new Set(value).size !== 5) return invalid("five", "Choose five different agents.");
  return valid([a, b, c, d, e]);
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function readRounds(value: unknown, field: "attack" | "defense", ours: number, theirs: number): Checked<Rounds | null, typeof field> {
  if (value === undefined || value === null) return valid(null);
  if (!isObject(value) || !isCount(value.won) || !isCount(value.lost)) {
    return invalid(field, "Enter whole numbers of rounds won and lost.");
  }
  if (value.won > ours || value.lost > theirs) return invalid(field, "Side rounds cannot exceed the score.");
  return valid({ won: value.won, lost: value.lost });
}

export function validateScrimInput(value: unknown): Checked<ScrimInput, Field> {
  if (!isObject(value)) return invalid("scrim", "Enter a scrim.");
  const { date, opponent, map, ours, theirs } = value;
  if (!isDay(date)) return invalid("date", "Enter a date in YYYY-MM-DD.");
  const trimmed = typeof opponent === "string" ? opponent.trim() : "";
  if (trimmed.length === 0 || [...trimmed].length > 40) return invalid("opponent", "Enter 1 to 40 characters.");
  if (!isScrimMap(map)) return invalid("map", "Choose a map.");
  if (!isCount(ours)) return invalid("ours", "Enter a whole number of rounds.");
  if (!isCount(theirs)) return invalid("theirs", "Enter a whole number of rounds.");
  if (ours + theirs === 0) return invalid("ours", "Play at least one round.");
  const attack = readRounds(value.attack, "attack", ours, theirs);
  if (!attack.ok) return attack;
  const defense = readRounds(value.defense, "defense", ours, theirs);
  if (!defense.ok) return defense;
  if (attack.value && defense.value) {
    const remainingWon = ours - attack.value.won - defense.value.won;
    const remainingLost = theirs - attack.value.lost - defense.value.lost;
    if (remainingWon < 0 || remainingLost < 0) return invalid("sides", "Attack and defense together cannot exceed the score.");
    if (ours + theirs <= REGULATION_ROUNDS && (remainingWon !== 0 || remainingLost !== 0)) {
      return invalid("sides", "Attack and defense must add up to the score through 24 rounds.");
    }
  }
  const five = validateFive(value.five);
  if (!five.ok) return five;
  return valid({ date, opponent: trimmed, map, ours, theirs, attack: attack.value, defense: defense.value, five: five.value });
}

export function validateScrim(value: unknown): Checked<Scrim, Field> {
  if (!isObject(value)) return invalid("scrim", "Enter a scrim.");
  const { id, changedAt } = value;
  if (!isScrimId(id)) return invalid("id", "Invalid scrim ID.");
  if (!isChangeTime(changedAt)) return invalid("changedAt", "Invalid last change time.");
  const input = validateScrimInput(value);
  return input.ok ? valid({ id, changedAt, ...input.value }) : input;
}
