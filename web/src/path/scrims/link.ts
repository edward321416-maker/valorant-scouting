// View-only scrims. V1 holds results and Main. V2 adds lineup details and optional notes.
// Packed with gzip rather than deflate: the browser verifies gzip's trailing CRC-32, whereas deflate's Adler-32
// let a single changed character alter a score through an equal-spacing (+1, -2, +1) collision.
// The part after # never reaches a server. JSON is stored by column so repeated maps, opponents and fives compress
// tightly. Reading treats the hash as untrusted input: size limits before and after unpacking, exact keys, range checks,
// and every scrim and five checked through model.ts. Pure, so it can be tested.
import { DAMAGED, fromB64url, MAX_JSON_BYTES, pump, toB64url } from "../../prep/link.ts";
import { isObj } from "../../prep/store.ts";
import { hasOnly, readWanted } from "./file.ts";
import { listScrims, wantedLineup } from "./counts.ts";
import {
  checkInput,
  cleanMemo,
  MEMO_LIMIT,
  validVideo,
  type WantedChoice,
  isDay,
  isScrimMap,
  REGULATION_ROUNDS,
  SCRIM_MAPS,
  validateFive,
  type Five,
  type Rounds,
  type Scrim,
  type ScrimAgent,
  type ScrimBook,
  type ScrimMap,
} from "./model.ts";

export const SCRIM_LINK_VERSION = 1;
export const SCRIM_LINK_PREFIX = `#s=${SCRIM_LINK_VERSION}.`;
export const MAX_SCRIM_LINK_CHARS = 12_000;
export const SCRIM_NOT_COPIED = "This link would not open, so it was not copied. Save a copy to a file instead.";

export interface ScrimLinkPayload {
  readonly omitted?: number;
  readonly made: string; // YYYY-MM-DD
  readonly book: ScrimBook;
}

const PAYLOAD_KEYS = [
  "agents",
  "al",
  "aw",
  "d",
  "day",
  "five",
  "fives",
  "from",
  "made",
  "map",
  "maps",
  "team",
  "teams",
  "them",
  "us",
  "want",
];

const MS_PER_DAY = 86_400_000;
const EPOCH_DAY = Date.UTC(2020, 0, 1);

function dayToNum(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH_DAY) / MS_PER_DAY);
}

function numToDay(num: number): string {
  const dt = new Date(EPOCH_DAY + num * MS_PER_DAY);
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

interface PackedScrims {
  made: string;
  maps: ScrimMap[];
  agents: ScrimAgent[];
  teams: string[];
  fives: number[][];
  want: number[];
  from: string | null;
  day: number[];
  map: number[];
  team: number[];
  five: number[];
  us: number[];
  them: number[];
  aw: number[];
  al: number[];
  d: (0 | -1 | [number, number])[];
}

function packBook(book: ScrimBook, made: string): PackedScrims {
  const ordered = listScrims(book.scrims);
  const wantedEntries: [ScrimMap, Five][] = [];
  for (const m of SCRIM_MAPS) {
    const f = book.wanted[m];
    if (f) wantedEntries.push([m, f]);
  }

  const mapSet = new Set<ScrimMap>();
  const agentSet = new Set<ScrimAgent>();
  for (const [m, f] of wantedEntries) {
    mapSet.add(m);
    for (const a of f) agentSet.add(a);
  }
  for (const s of ordered) {
    mapSet.add(s.map);
    for (const a of s.five) agentSet.add(a);
  }

  const maps = [...mapSet].sort();
  const agents = [...agentSet].sort();
  const mapIdx = new Map<ScrimMap, number>(maps.map((m, i) => [m, i]));
  const agentIdx = new Map<ScrimAgent, number>(agents.map((a, i) => [a, i]));

  const teams: string[] = [];
  const teamIdx = new Map<string, number>();
  const fives: number[][] = [];
  const fiveIdx = new Map<string, number>();

  const addFive = (five: Five): number => {
    const key = five.join(",");
    const existing = fiveIdx.get(key);
    if (existing !== undefined) return existing;
    const idx = fives.length;
    fiveIdx.set(key, idx);
    fives.push(five.map((a) => agentIdx.get(a)!));
    return idx;
  };

  for (const [, f] of wantedEntries) addFive(f);
  for (const s of ordered) {
    addFive(s.five);
    if (!teamIdx.has(s.opponent)) {
      teamIdx.set(s.opponent, teams.length);
      teams.push(s.opponent);
    }
  }

  const want = maps.map((m) => {
    const f = book.wanted[m];
    return f ? fiveIdx.get(f.join(","))! + 1 : 0;
  });

  const from = ordered.length > 0 ? ordered[0].date : null;
  const day: number[] = [];
  const map: number[] = [];
  const team: number[] = [];
  const five: number[] = [];
  const us: number[] = [];
  const them: number[] = [];
  const aw: number[] = [];
  const al: number[] = [];
  const d: (0 | -1 | [number, number])[] = [];

  let prevDay = from ? dayToNum(from) : 0;
  for (const s of ordered) {
    const curDay = dayToNum(s.date);
    day.push(prevDay - curDay);
    prevDay = curDay;
    map.push(mapIdx.get(s.map)!);
    team.push(teamIdx.get(s.opponent)!);
    five.push(fiveIdx.get(s.five.join(","))!);
    us.push(s.ours);
    them.push(s.theirs);
    if (s.attack) {
      aw.push(s.attack.won);
      al.push(s.attack.lost);
    } else {
      aw.push(-1);
      al.push(-1);
    }
    if (s.defense) {
      if (s.attack && s.ours + s.theirs <= REGULATION_ROUNDS) {
        d.push(0);
      } else {
        d.push([s.defense.won, s.defense.lost]);
      }
    } else {
      d.push(-1);
    }
  }

  return { made, maps, agents, teams, fives, want, from, day, map, team, five, us, them, aw, al, d };
}

const V2 = "#s=2.";
type Note = [number, string | null, string | null];

function extras(book: ScrimBook) {
  const lineups: Partial<Record<ScrimMap, Omit<WantedChoice, "five" | "changedAt">>> = {};
  for (const map of SCRIM_MAPS) {
    const choice = book.choices?.[map];
    if (!choice) continue;
    const { players, status, sub } = choice;
    if (players || status || sub) lineups[map] = { players, status, sub };
  }
  const notes: Note[] = [];
  listScrims(book.scrims).forEach(({ memo: raw, video }, index) => {
    const memo = cleanMemo(raw);
    if (memo || video) notes.push([index, memo ?? null, video ?? null]);
  });
  return { lineups, notes };
}

// Catch a single changed character even in gzip header bytes or base64 padding.
// This detects typing mistakes only. Every decoded field is still untrusted.
function checkChar(text: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let sum = 0;
  for (const ch of text) sum += alphabet.indexOf(ch);
  return alphabet[sum % 64];
}

async function pack(results: PackedScrims, details: ReturnType<typeof extras>, keep = details.notes) {
  const { lineups, notes } = details;
  const v2 = notes.length > 0 || Object.keys(lineups).length > 0;
  const value = v2 ? { results, lineups, notes: keep, omitted: notes.length - keep.length } : results;
  const json = new TextEncoder().encode(JSON.stringify(value));
  const packed = await pump(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip")), Infinity);
  const body = toB64url(packed!);
  return { hash: v2 ? V2 + checkChar(body) + body : SCRIM_LINK_PREFIX + body, bytes: json.length };
}

export async function encodeScrimLink(book: ScrimBook, made: string): Promise<string> {
  const details = extras(book);
  return (await pack(packBook(book, made), details)).hash;
}

// ---------- reading, untrusted ----------

const exactKeys = (o: Record<string, unknown>, keys: string[]) => {
  const k = Object.keys(o).sort();
  return k.length === keys.length && k.every((x, i) => x === keys[i]);
};

const isIndex = (v: unknown, len: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < len;

function unpackPayload(v: unknown): ScrimLinkPayload | null {
  if (!isObj(v) || !exactKeys(v, PAYLOAD_KEYS)) return null;
  if (!isDay(v.made)) return null;
  const made = v.made;

  if (!Array.isArray(v.maps) || !Array.isArray(v.agents) || !Array.isArray(v.teams) || !Array.isArray(v.fives) || !Array.isArray(v.want)) {
    return null;
  }
  if (
    !Array.isArray(v.day) ||
    !Array.isArray(v.map) ||
    !Array.isArray(v.team) ||
    !Array.isArray(v.five) ||
    !Array.isArray(v.us) ||
    !Array.isArray(v.them) ||
    !Array.isArray(v.aw) ||
    !Array.isArray(v.al) ||
    !Array.isArray(v.d)
  ) {
    return null;
  }

  const maps: ScrimMap[] = [];
  const seenMaps = new Set<string>();
  for (const m of v.maps) {
    if (!isScrimMap(m) || seenMaps.has(m)) return null;
    seenMaps.add(m);
    maps.push(m);
  }

  const agents: string[] = [];
  const seenAgents = new Set<string>();
  for (const a of v.agents) {
    if (typeof a !== "string" || seenAgents.has(a)) return null;
    seenAgents.add(a);
    agents.push(a);
  }

  const teams: string[] = [];
  for (const t of v.teams) {
    if (typeof t !== "string") return null;
    teams.push(t);
  }

  const fives: Five[] = [];
  for (const entry of v.fives) {
    if (!Array.isArray(entry) || entry.length !== 5) return null;
    const names: string[] = [];
    for (const idx of entry) {
      if (!isIndex(idx, agents.length)) return null;
      names.push(agents[idx]);
    }
    const checked = validateFive(names);
    if (!checked.ok) return null;
    fives.push(checked.value);
  }

  if (v.want.length !== maps.length) return null;
  const wanted: Partial<Record<ScrimMap, Five | null>> = {};
  for (let i = 0; i < maps.length; i++) {
    const w = v.want[i];
    if (typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > fives.length) return null;
    if (w > 0) wanted[maps[i]] = fives[w - 1];
  }

  const n = v.day.length;
  if (
    v.map.length !== n ||
    v.team.length !== n ||
    v.five.length !== n ||
    v.us.length !== n ||
    v.them.length !== n ||
    v.aw.length !== n ||
    v.al.length !== n ||
    v.d.length !== n
  ) {
    return null;
  }

  if (n === 0) {
    if (v.from !== null) return null;
    return { made, book: { scrims: [], wanted } };
  }

  if (!isDay(v.from)) return null;
  let curDay = dayToNum(v.from);
  const changedAt = `${made}T00:00:00.000Z`;
  const scrims: Scrim[] = [];

  for (let i = 0; i < n; i++) {
    const delta = v.day[i];
    if (typeof delta !== "number" || !Number.isInteger(delta) || delta < 0 || (i === 0 && delta !== 0)) return null;
    curDay -= delta;
    const date = numToDay(curDay);

    const mi = v.map[i];
    const ti = v.team[i];
    const fi = v.five[i];
    if (!isIndex(mi, maps.length) || !isIndex(ti, teams.length) || !isIndex(fi, fives.length)) return null;

    const ours = v.us[i];
    const theirs = v.them[i];
    if (typeof ours !== "number" || typeof theirs !== "number") return null;

    const aw = v.aw[i];
    const al = v.al[i];
    let attack: Rounds | null;
    if (aw === -1 && al === -1) {
      attack = null;
    } else if (typeof aw === "number" && typeof al === "number" && aw >= 0 && al >= 0) {
      attack = { won: aw, lost: al };
    } else {
      return null;
    }

    const rawD = v.d[i];
    let defense: Rounds | null;
    if (rawD === -1) {
      defense = null;
    } else if (rawD === 0) {
      if (!attack || !Number.isInteger(ours) || !Number.isInteger(theirs) || ours + theirs > REGULATION_ROUNDS) return null;
      defense = { won: ours - attack.won, lost: theirs - attack.lost };
    } else if (Array.isArray(rawD) && rawD.length === 2 && typeof rawD[0] === "number" && typeof rawD[1] === "number") {
      defense = { won: rawD[0], lost: rawD[1] };
    } else {
      return null;
    }

    const checked = checkInput({
      date,
      opponent: teams[ti],
      map: maps[mi],
      ours,
      theirs,
      attack,
      defense,
      five: fives[fi],
    });
    if (!checked.ok) return null;

    // Zero-padded ids with a shared changedAt preserve the exact row order under listScrims, even with 300 scrims on one day.
    scrims.push({
      id: `s-${String(i).padStart(6, "0")}`,
      changedAt,
      ...checked.value,
    });
  }

  return { made, book: { scrims, wanted } };
}

function unpackDetails(value: unknown): ScrimLinkPayload | null {
  if (!isObj(value) || !exactKeys(value, ["lineups", "notes", "omitted", "results"])) return null;
  const { results, lineups, notes, omitted } = value;
  const base = unpackPayload(results);
  if (!base || !isObj(lineups) || !Array.isArray(notes) || typeof omitted !== "number" ||
      !Number.isInteger(omitted) || omitted < 0 || omitted + notes.length > base.book.scrims.length) return null;

  const choices: Partial<Record<ScrimMap, WantedChoice>> = {};
  for (const [map, extra] of Object.entries(lineups)) {
    if (!isScrimMap(map) || !isObj(extra) || !hasOnly(extra, ["players", "status", "sub"])) return null;
    const choice = readWanted({ ...extra, five: base.book.wanted[map] ?? null, changedAt: base.made + "T00:00:00.000Z" });
    if (!choice) return null;
    choices[map] = choice;
  }

  const scrims = [...base.book.scrims];
  let previous = -1;
  for (const note of notes) {
    if (!Array.isArray(note) || note.length !== 3) return null;
    const [i, memo, video] = note;
    if (!isIndex(i, scrims.length) || i <= previous || (!memo && !video)) return null;
    if (memo !== null && (typeof memo !== "string" || memo.length > MEMO_LIMIT ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(memo))) return null;
    if (video !== null && !validVideo(video)) return null;
    scrims[i] = { ...scrims[i], ...(memo !== null && { memo }), ...(video !== null && { video }) };
    previous = i;
  }
  return { made: base.made, book: { ...base.book, choices, scrims }, omitted };
}

/** Reads a hash such as "#s=1.xxxx". Returns the payload or the one plain error message. */
export async function decodeScrimLink(hash: string): Promise<{ ok: true; payload: ScrimLinkPayload } | { ok: false; error: string }> {
  const bad = { ok: false as const, error: DAMAGED };
  if (hash.length > MAX_SCRIM_LINK_CHARS + 64) return bad;
  const v2 = hash.startsWith(V2);
  if (!v2 && !hash.startsWith(SCRIM_LINK_PREFIX)) return bad;
  // Chat apps often stick punctuation to the end of a link. Read only the leading base64url run.
  const encoded = /^[A-Za-z0-9_-]*/.exec(hash.slice(SCRIM_LINK_PREFIX.length))![0];
  const body = v2 ? encoded.slice(1) : encoded;
  if (v2 && encoded[0] !== checkChar(body)) return bad;
  if (body.length === 0 || body.length > MAX_SCRIM_LINK_CHARS) return bad;
  const bytes = fromB64url(body);
  if (!bytes || bytes.length === 0) return bad;
  try {
    const json = await pump(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")), MAX_JSON_BYTES);
    if (!json) return bad;
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
    const payload = v2 ? unpackDetails(value) : unpackPayload(value);
    return payload ? { ok: true, payload } : bad;
  } catch {
    return bad;
  }
}

function sameRounds(a: Rounds | null | undefined, b: Rounds | null | undefined): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x === null || y === null) return x === y;
  return x.won === y.won && x.lost === y.lost;
}

function sameFiveExact(a: Five | null | undefined, b: Five | null | undefined): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x === null || y === null) return x === y;
  return x.every((agent, i) => agent === y[i]);
}

export function sameBookContent(a: ScrimBook, b: ScrimBook): boolean {
  for (const m of SCRIM_MAPS) {
    for (const tier of ["Main", "Sub"] as const) {
      const x = wantedLineup(a, m, tier), y = wantedLineup(b, m, tier);
      if (!sameFiveExact(x?.five, y?.five) || x?.status !== y?.status ||
          x?.five.some(agent => x.players?.[agent] !== y?.players?.[agent])) return false;
    }
  }
  const sa = listScrims(a.scrims);
  const sb = listScrims(b.scrims);
  if (sa.length !== sb.length) return false;
  for (let i = 0; i < sa.length; i++) {
    const x = sa[i];
    const y = sb[i];
    if (
      x.memo !== y.memo || x.video !== y.video ||
      x.date !== y.date ||
      x.opponent !== y.opponent ||
      x.map !== y.map ||
      x.ours !== y.ours ||
      x.theirs !== y.theirs ||
      !sameRounds(x.attack, y.attack) ||
      !sameRounds(x.defense, y.defense) ||
      !sameFiveExact(x.five, y.five)
    ) {
      return false;
    }
  }
  return true;
}

/** Packs the scrim book and reads it back as a receiver would: returns a link only when it opens and holds the same. */
export async function verifiedScrimLink(
  book: ScrimBook,
  made: string,
  budget = Infinity,
): Promise<{ ok: true; hash: string; omitted: number } | { ok: false; error: string }> {
  if (!isDay(made)) return { ok: false, error: SCRIM_NOT_COPIED };
  try {
    const results = packBook(book, made);
    const details = extras(book);
    const fits = (candidate: Awaited<ReturnType<typeof pack>>) =>
      candidate.hash.length <= budget && candidate.bytes <= MAX_JSON_BYTES;
    const removed = new Set<number>();
    let best = await pack(results, details);
    if (details.notes.length && !fits(best)) {
      // Keep every result and lineup. A long note must not displace smaller, older ones.
      const kept: Note[] = [];
      best = await pack(results, details, kept);
      const roomForNotes = fits(best);
      for (const note of details.notes) {
        if (roomForNotes) {
          const candidate = await pack(results, details, [...kept, note]);
          if (fits(candidate)) {
            best = candidate;
            kept.push(note);
            continue;
          }
        }
        removed.add(note[0]);
      }
    }
    const omitted = removed.size;
    const { hash } = best;
    const back = await decodeScrimLink(hash);
    const scrims = listScrims(book.scrims).map((row, i) => removed.has(i)
      ? { ...row, memo: undefined, video: undefined } : { ...row, memo: cleanMemo(row.memo) });
    if (back.ok && back.payload.made === made && (back.payload.omitted ?? 0) === omitted &&
        sameBookContent({ ...book, scrims }, back.payload.book)) return { ok: true, hash, omitted };
  } catch {
    // fall through: never hand out a link that was not read back
  }
  return { ok: false, error: SCRIM_NOT_COPIED };
}
