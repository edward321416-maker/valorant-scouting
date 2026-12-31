
import { KNOWN_MAPS } from "../../prep/link.ts";
import { isObj } from "../../prep/store.ts";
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

export const MEMO_LIMIT = 1000;

export function cleanMemo(value: string | undefined): string | undefined {
  return value?.replace(/\r\n?/g, "\n").replace(/\t/g, " ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "") || undefined;
}

export const VIDEO_LIMIT = 2048;
export const PLAYER_LIMIT = 40;

export interface ScrimInput {
  readonly memo?: string;
  readonly video?: string;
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
  readonly choices?: WantedChoices;
  readonly scrims: readonly Scrim[];
  readonly wanted: WantedFives;
}

export type ScrimSource = "example" | "ours";
export interface OwnScrims extends ScrimBook {
  readonly showing?: ScrimSource;
  readonly started: boolean;
}

export interface Deletion {
  readonly id: string;
  readonly deletedAt: string;
}

export type Players = Readonly<Partial<Record<ScrimAgent, string>>>;
export type Tier = "Main" | "Sub";
export interface Lineup {
  readonly five: Five;
  readonly status?: "planning" | "testing" | "ready";
  readonly players?: Players;
}

// Main retains its original "five" field. Both tiers share a map revision.
export interface WantedChoice extends Omit<Lineup, "five"> {
  readonly sub?: Lineup;
  readonly five: Five | null;
  readonly changedAt: string;
}

export type WantedChoices = Readonly<Partial<Record<ScrimMap, WantedChoice>>>;

export const EXAMPLE_ID_PREFIX = "example-";
export const REGULATION_ROUNDS = 24;
const MAX_ROUNDS = 99;
const agentKeys = new Set<string>(SCRIM_AGENTS.map((agent) => agent.key));

export type Field = keyof Scrim | "scrim" | "sides";
export type Problem<F extends string> = { field: F; message: string };
export type Checked<T, F extends string> = { ok: true; value: T } | { ok: false; problem: Problem<F> };

export const invalid = <F extends string>(field: F, message: string) => ({ ok: false as const, problem: { field, message } });
export const valid = <T>(value: T) => ({ ok: true as const, value });

export const isScrimMap = (value: unknown): value is ScrimMap =>
  typeof value === "string" && (SCRIM_MAPS as readonly string[]).includes(value);

// Require canonical UTC with milliseconds so consecutive changes can be ordered exactly.
export function isChangeTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

export function isDay(value: unknown): value is string {
  return typeof value === "string" && /^20[2-9]\d-\d{2}-\d{2}$/.test(value) && isChangeTime(value + "T00:00:00.000Z");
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

export const isOwnScrimId = (value: unknown): value is string => isScrimId(value) && !value.startsWith(EXAMPLE_ID_PREFIX);

export const cleanOpponent = (name: string): string => name.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "").replace(/\s+/gu, " ").trim();

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_ROUNDS;

function readRounds(value: unknown, field: "attack" | "defense", ours: number, theirs: number): Checked<Rounds | null, typeof field> {
  if (value === undefined || value === null) return valid(null);
  if (!isObj(value) || !isCount(value.won) || !isCount(value.lost)) {
    return invalid(field, "Enter whole numbers from 0 to 99 for rounds won and lost.");
  }
  if (value.won > ours || value.lost > theirs) return invalid(field, "Side rounds cannot exceed the score.");
  return valid({ won: value.won, lost: value.lost });
}

export function validVideo(value: unknown): value is string {
  if (typeof value !== "string" || value.length > VIDEO_LIMIT ||
      !/^https?:\/\/[^/?#\\]/i.test(value) || /[\s\\\p{Cc}]/u.test(value)) return false;
  // URL normalizes empty credentials away, including the misleading :@ form.
  if (/^https?:\/\/[^/?#]*@/i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !!url.hostname && (url.protocol === "http:" || url.protocol === "https:");
  } catch {
    return false;
  }
}

export function checkInput(value: unknown): Checked<ScrimInput, Field> {
  if (!isObj(value)) return invalid("scrim", "Enter a scrim.");
  const { date, opponent, map, ours, theirs } = value;
  if (!isDay(date)) return invalid("date", "Enter a valid date from 2020 to 2099.");
  const trimmed = typeof opponent === "string" ? cleanOpponent(opponent) : "";
  if (trimmed.length === 0 || [...trimmed].length > 40) return invalid("opponent", "Enter 1 to 40 characters.");
  if (!isScrimMap(map)) return invalid("map", "Choose a map.");
  if (!isCount(ours)) return invalid("ours", "Enter a whole number from 0 to 99.");
  if (!isCount(theirs)) return invalid("theirs", "Enter a whole number from 0 to 99.");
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
  const { memo: raw, video } = value;
  if (raw !== undefined && (typeof raw !== "string" || raw.length > MEMO_LIMIT)) {
    return invalid("memo", "Use up to 1000 characters.");
  }
  const memo = cleanMemo(raw);
  if (video !== undefined && !validVideo(video)) return invalid("video", "Enter an HTTP or HTTPS link up to 2048 characters.");
  return valid({ ...(memo !== undefined && { memo }), ...(video !== undefined && { video }),
    date, opponent: trimmed, map, ours, theirs, attack: attack.value, defense: defense.value, five: five.value });
}

export function localDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

export function validateScrimInput(value: unknown, now = new Date()): Checked<ScrimInput, Field> {
  const result = checkInput(value);
  if (!result.ok) return result;
  const tomorrow = new Date(now.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  return result.value.date > localDay(tomorrow) ? invalid("date", "Enter a date no later than tomorrow.") : result;
}

export function validateScrim(value: unknown): Checked<Scrim, Field> {
  if (!isObj(value)) return invalid("scrim", "Enter a scrim.");
  const { id, changedAt } = value;
  if (!isScrimId(id)) return invalid("id", "Invalid scrim ID.");
  if (!isChangeTime(changedAt)) return invalid("changedAt", "Invalid last change time.");
  const input = checkInput(value);
  return input.ok ? valid({ id, changedAt, ...input.value }) : input;
}
