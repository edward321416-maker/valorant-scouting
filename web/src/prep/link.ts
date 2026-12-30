// A player's reminders as a link: #p=1.<payload>, where payload = base64url(deflate-raw(JSON)).
// The part after # never reaches a server. The link holds only what playerView returns for ONE player, plus the
// player's name, the opponent, a match label and the day it was made. Opening a link treats it as untrusted input:
// sizes are limited before and after unpacking, and every field is checked. Pure, so it can be tested.
import type { PlayerReminder } from "../reminders/approval.ts";
import { MAX_PER_PLAYER_MAP, VIDEO_ID } from "../reminders/approval.ts";

export const LINK_VERSION = 1;
export const LINK_PREFIX = `#p=${LINK_VERSION}.`;
/** Longer than this may not fit into one Discord message. */
export const DISCORD_LIMIT = 1900;
const MAX_LINK_CHARS = 12_000; // packed, before unpacking
export const MAX_JSON_BYTES = 48_000; // after unpacking
/** Longest reminder or drill line, in characters. The coach's fields stop at the same length. */
export const MAX_LINE = 160;
const MAX_NAME = 60;
const MAX_REMINDERS = 40;
export const DAMAGED = "This link is incomplete or damaged. Ask your coach for a new one.";

/** Maps a link may name. A link naming anything else is refused. */
export const KNOWN_MAPS = ["abyss", "ascent", "bind", "breeze", "corrode", "fracture", "haven", "icebox", "lotus", "pearl", "split", "summit", "sunset"] as const;

export interface LinkPayload {
  v: number;
  player: string;
  opponent: string;
  match: string;
  made: string; // YYYY-MM-DD
  reminders: PlayerReminder[];
}

const REMINDER_KEYS = ["ability", "agent", "area", "drill", "forPlayer", "id", "map", "opponentPlayer", "opponentTeamId", "side", "spot", "text", "windowIndex"];
const PAYLOAD_KEYS = ["made", "match", "opponent", "player", "reminders", "v"];

const SCENE_KEYS = ["opponent", "round", "start", "video"];

/** Copy field by field, so nothing but the allowlist can ever enter a link. A scene is there only when the coach picked one. */
function pick(r: PlayerReminder): PlayerReminder {
  return {
    id: r.id, opponentTeamId: r.opponentTeamId, forPlayer: r.forPlayer, map: r.map, side: r.side, text: r.text, drill: r.drill,
    opponentPlayer: r.opponentPlayer, agent: r.agent, ability: r.ability, area: r.area, windowIndex: r.windowIndex,
    spot: r.spot ? { u: r.spot.u, v: r.spot.v } : null,
    ...(r.scene ? { scene: { video: r.scene.video, start: r.scene.start, round: r.scene.round, opponent: r.scene.opponent } } : {}),
  };
}

export function makePayload(player: string, opponent: string, match: string, made: string, reminders: readonly PlayerReminder[]): LinkPayload {
  return { v: LINK_VERSION, player, opponent, match, made, reminders: reminders.filter((r) => r.forPlayer === player).map(pick) };
}

/** What a link carries, without the day: used to tell whether a copied link is out of date. */
export const signature = (reminders: readonly PlayerReminder[]) =>
  JSON.stringify([...reminders].map(pick).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));

// ---------- packing ----------

export function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function pump(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) {
      await reader.cancel().catch(() => undefined);
      return null; // far too large once unpacked: stop reading
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export async function encodeLink(p: LinkPayload): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(p));
  const packed = await pump(new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw")), Infinity);
  return `${LINK_PREFIX}${toB64url(packed!)}`;
}

// ---------- reading, untrusted ----------

const isText = (v: unknown, max: number, allowEmpty = false): v is string =>
  typeof v === "string" && v.length <= max && (allowEmpty || v.trim() !== "");
const exactKeys = (o: Record<string, unknown>, keys: string[]) => {
  const k = Object.keys(o).sort();
  return k.length === keys.length && k.every((x, i) => x === keys[i]);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const ratio = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;

/** A scene in a link: a YouTube video id, a start second, a round and an opponent. Never a URL. */
function checkScene(s: unknown): boolean {
  if (!isObj(s) || !exactKeys(s, SCENE_KEYS)) return false;
  if (typeof s.video !== "string" || !VIDEO_ID.test(s.video)) return false;
  if (typeof s.start !== "number" || !Number.isFinite(s.start) || s.start < 0 || s.start > 86_400) return false;
  if (!Number.isInteger(s.round) || (s.round as number) < 1 || (s.round as number) > 60) return false;
  return isText(s.opponent, MAX_NAME);
}

function checkReminder(r: unknown, player: string): r is PlayerReminder {
  // Links made before scenes existed have no "scene"; a link with one must carry a valid one.
  if (!isObj(r) || !(exactKeys(r, REMINDER_KEYS) || (exactKeys(r, [...REMINDER_KEYS, "scene"].sort()) && checkScene(r.scene)))) return false;
  if (!isText(r.id, 200) || !isText(r.opponentTeamId, MAX_NAME) || r.forPlayer !== player) return false;
  if (typeof r.map !== "string" || !(KNOWN_MAPS as readonly string[]).includes(r.map)) return false;
  if (r.side !== "attack" && r.side !== "defense") return false;
  if (!isText(r.text, MAX_LINE)) return false;
  if (r.drill !== null && !isText(r.drill, MAX_LINE)) return false;
  if (!isText(r.opponentPlayer, MAX_NAME) || !isText(r.ability, MAX_NAME)) return false;
  if (r.agent !== null && !isText(r.agent, MAX_NAME)) return false;
  if (r.area !== null && !isText(r.area, MAX_NAME)) return false;
  if (r.windowIndex !== null && !(Number.isInteger(r.windowIndex) && (r.windowIndex as number) >= 0 && (r.windowIndex as number) <= 4)) return false;
  if (r.spot !== null) {
    if (!isObj(r.spot) || !exactKeys(r.spot, ["u", "v"]) || !ratio(r.spot.u) || !ratio(r.spot.v)) return false;
  }
  return true;
}

/** True for a real calendar day written as YYYY-MM-DD. */
function isDay(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

export function checkPayload(v: unknown): LinkPayload | null {
  if (!isObj(v) || !exactKeys(v, PAYLOAD_KEYS)) return null;
  if (v.v !== LINK_VERSION) return null;
  if (!isText(v.player, MAX_NAME) || !isText(v.opponent, MAX_NAME) || !isText(v.match, 120)) return null;
  if (!isDay(v.made)) return null;
  if (!Array.isArray(v.reminders) || v.reminders.length > MAX_REMINDERS) return null;
  const player = v.player;
  if (!v.reminders.every((r) => checkReminder(r, player))) return null;
  const rs = v.reminders as PlayerReminder[];
  if (new Set(rs.map((r) => r.id)).size !== rs.length) return null;
  if (new Set(rs.map((r) => r.opponentTeamId)).size > 1) return null;
  const perMap = new Map<string, number>();
  for (const r of rs) perMap.set(r.map, (perMap.get(r.map) ?? 0) + 1);
  if ([...perMap.values()].some((n) => n > MAX_PER_PLAYER_MAP)) return null;
  return v as unknown as LinkPayload;
}

/** Reads a hash such as "#p=1.xxxx". Returns the payload or the one plain error message. */
export async function decodeLink(hash: string): Promise<{ ok: true; payload: LinkPayload } | { ok: false; error: string }> {
  const bad = { ok: false as const, error: DAMAGED };
  if (!hash.startsWith("#p=")) return bad;
  const dot = hash.indexOf(".");
  if (dot < 0 || hash.slice(3, dot) !== String(LINK_VERSION)) return bad;
  // Chat apps often stick a character to the end of a link (".", ")", ">", "%20..."). Read only the leading run of
  // base64url characters and ignore the rest; a link cut short still fails when it is unpacked or checked.
  const body = /^[A-Za-z0-9_-]*/.exec(hash.slice(dot + 1))![0];
  if (body.length > MAX_LINK_CHARS) return bad;
  const bytes = fromB64url(body);
  if (!bytes || bytes.length === 0) return bad;
  let json: Uint8Array | null;
  try {
    json = await pump(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")), MAX_JSON_BYTES);
  } catch {
    return bad;
  }
  if (!json) return bad;
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch {
    return bad;
  }
  const p = checkPayload(v);
  return p ? { ok: true, payload: p } : bad;
}

export const NOT_COPIED = "This link would not open for the player, so it was not copied. Check the approved lines and try again.";

/** Packs the payload and reads it back as a player would: a link is returned only when it opens and holds the same. */
export async function verifiedLink(p: LinkPayload): Promise<{ ok: true; hash: string } | { ok: false; error: string }> {
  try {
    const hash = await encodeLink(p);
    const back = await decodeLink(hash);
    if (back.ok && JSON.stringify(back.payload) === JSON.stringify(p)) return { ok: true, hash };
  } catch {
    // fall through: never hand out a link that was not read back
  }
  return { ok: false, error: NOT_COPIED };
}

/** The coach page reloads on a # change only when a player or scrim link is involved, so typing elsewhere is never lost. */
export function hashChangeNeedsReload(oldUrl: string, newUrl: string): boolean {
  const isLink = (u: string) => {
    try {
      const h = new URL(u).hash;
      return h.startsWith("#p=") || h.startsWith("#s=");
    } catch {
      return false;
    }
  };
  return isLink(oldUrl) || isLink(newUrl);
}
