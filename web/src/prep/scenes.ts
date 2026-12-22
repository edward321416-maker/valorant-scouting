// Scenes: where a habit's evidence rounds are in the official broadcast on YouTube. Pure, so it can be tested.
//
// match_scenes.json (built outside the repository by pipeline/build_match_scenes.mjs) gives every evidence round a `t`:
// seconds since the barrier drop of round 1 on the series' first map. A recording has one constant difference to that
// clock, so one known second per recording links every round:  video second = first_round_s + t + corrections,
// where a correction {game, from_round, add_s} applies from that round of that map on (later maps included).
// Recordings come from the built-in list (./recordings.ts) and, over it, from what the coach linked in this browser.

/** A YouTube video id: exactly 11 characters of [A-Za-z0-9_-]. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const MAX_VIDEO_S = 86_400;
export const MAX_ROUND = 60;
/** A clip runs from 5 s before the cast to 8 s after; a habit before the round from 3 s before the barrier drop to 10 s after. */
export const CLIP = { cast: [5, 8], setup: [3, 10] } as const;
export const CLIP_S = 13;

export interface SceneT {
  series: string;
  game: number;
  round: number;
  t: number;
}
export interface SeriesMaps {
  maps: { game: number; map: string; rounds: number; t: number | null }[];
}
export interface MatchScenes {
  series: Record<string, SeriesMaps>;
  habits: Record<string, SceneT[]>;
}
export interface Fix {
  game: number;
  from_round: number;
  add_s: number;
}
export interface Recording {
  video_id: string;
  title: string;
  channel: string;
  first_round_s: number;
  fixes: Fix[];
}
export type Recordings = Readonly<Record<string, Recording>>;

const tenth = (s: number) => Math.round(s * 10) / 10;

/** Seconds the corrections add at this round: every correction at or before it (earlier maps, or this map up to this round). */
export function correctionAt(fixes: readonly Fix[], game: number, round: number): number {
  return fixes.filter((f) => f.game < game || (f.game === game && f.from_round <= round)).reduce((a, f) => a + f.add_s, 0);
}

/** The second of the video at which this moment of the match is. */
export const videoSecond = (r: Recording, s: { game: number; round: number; t: number }) => tenth(r.first_round_s + s.t + correctionAt(r.fixes, s.game, s.round));

/** Where the clip starts and ends in the video. Never before 0. */
export function clipOf(r: Recording, s: SceneT, setup: boolean): { start: number; end: number } {
  const at = videoSecond(r, s);
  const [before, after] = setup ? CLIP.setup : CLIP.cast;
  const start = Math.max(0, tenth(at - before));
  return { start, end: tenth(start + before + after) };
}

/** "13 s", "3 min": how long watching n clips takes. */
export function watchTime(n: number): string {
  const s = n * CLIP_S;
  return s < 60 ? `${s} s` : `${Math.round(s / 60)} min`;
}

/** "MIBR (1)" or "Leviatán Esports" -> "MIBR", "Leviatán": short enough for a title. */
export const shortTeam = (n: string) => n.replace(/\s*\(\d+\)$/, "").replace(/\s+Esports$/, "");

// ---------- the two presses of the add view ----------

/** The most a correction may move (readRecording refuses more). */
export const MAX_FIX_S = 3600;
export const MAX_FIXES = 20;
export const TOO_FAR = "That is more than an hour from where the match data puts this map, so it was not saved: check that the video is this match.";

/** Where to put the video a little before a second: never below 0. */
export const seekBefore = (at: number, lead: number) => Math.max(0, tenth(at - lead));

/**
 * "Round 1 starts here": round 1 of the first map `m0` is at this second. With `base` (the same video linked before) its
 * corrections stay, and a map whose start the coach set by hand stays where it was set: when round 1 moves by d, the first
 * correction that starts at round 1 of a later map moves by -d. Corrections in the middle of a map stay as they are.
 */
export function linkFirstRound(
  video_id: string, title: string, channel: string, second: number, m0: { game: number; t: number }, base: Recording | null,
): Recording | string {
  let fixes = base ? [...base.fixes] : [];
  const first = tenth(Math.min(MAX_VIDEO_S, Math.max(0, tenth(second) - m0.t - correctionAt(fixes, m0.game, 1))));
  if (base) {
    const d = tenth(first - base.first_round_s);
    const k = fixes.findIndex((f) => f.game > m0.game && f.from_round === 1);
    if (k >= 0 && d !== 0) {
      const add = tenth(fixes[k].add_s - d);
      if (Math.abs(add) > MAX_FIX_S) return TOO_FAR;
      fixes = add === 0 ? fixes.filter((_, j) => j !== k) : fixes.map((f, j) => (j === k ? { ...f, add_s: add } : f));
    }
  }
  return { video_id, title: title.slice(0, 200), channel: channel.slice(0, 200), first_round_s: first, fixes };
}

/**
 * "Move this map's start here": round 1 of the map is at this second. Its own correction (from round 1) is replaced, so
 * pressing twice does not add up, and a correction of 0 is left out; every other correction stays. The maps after it
 * shift by the same amount. A move that readRecording would refuse on the next load returns a sentence instead.
 */
export function moveMapStart(rec: Recording, m: { game: number; t: number }, second: number): Recording | string {
  const others = rec.fixes.filter((f) => !(f.game === m.game && f.from_round === 1));
  const without = tenth(rec.first_round_s + m.t + correctionAt(others, m.game, 1));
  const add = tenth(tenth(second) - without);
  if (Math.abs(add) > MAX_FIX_S) return TOO_FAR;
  const fixes = [...others, ...(add !== 0 ? [{ game: m.game, from_round: 1, add_s: add }] : [])].sort((a, b) => a.game - b.game || a.from_round - b.from_round);
  if (fixes.length > MAX_FIXES) return TOO_FAR;
  return { ...rec, fixes };
}

// ---------- YouTube links ----------

function seconds(t: string | null): number | null {
  if (!t) return null;
  if (/^\d+s?$/.test(t)) return Number(t.replace("s", ""));
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** A YouTube video link (youtube.com/watch, youtu.be, youtube.com/live, with or without a time) as its id and time; null for anything else. */
export function parseYouTube(raw: string): { id: string; t: number | null } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = /^\/live\/([^/]+)\/?$/.exec(u.pathname);
      id = m ? m[1] : null;
    }
  }
  if (!id || !VIDEO_ID.test(id)) return null;
  const t = seconds(u.searchParams.get("t") ?? u.searchParams.get("start"));
  return { id, t: t !== null && t <= MAX_VIDEO_S ? t : null };
}

export const watchUrl = (id: string, at: number) => `https://www.youtube.com/watch?v=${id}&t=${Math.floor(at)}s`;

// ---------- untrusted input ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const intIn = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const numIn = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const exactKeys = (o: Record<string, unknown>, keys: string[]) => {
  const k = Object.keys(o).sort();
  const want = [...keys].sort();
  return k.length === want.length && k.every((x, i) => x === want[i]);
};

/** A recording read from storage, or null when it is not one. */
export function readRecording(v: unknown): Recording | null {
  if (!isObj(v) || !exactKeys(v, ["video_id", "title", "channel", "first_round_s", "fixes"])) return null;
  if (typeof v.video_id !== "string" || !VIDEO_ID.test(v.video_id)) return null;
  if (!text(v.title, 200) || !text(v.channel, 200) || !numIn(v.first_round_s, 0, MAX_VIDEO_S)) return null;
  if (!Array.isArray(v.fixes) || v.fixes.length > MAX_FIXES) return null;
  const fixes: Fix[] = [];
  for (const f of v.fixes) {
    if (!isObj(f) || !exactKeys(f, ["game", "from_round", "add_s"]) || !intIn(f.game, 1, 9) || !intIn(f.from_round, 1, MAX_ROUND) || !numIn(f.add_s, -MAX_FIX_S, MAX_FIX_S)) return null;
    fixes.push({ game: f.game, from_round: f.from_round, add_s: f.add_s });
  }
  return { video_id: v.video_id, title: v.title, channel: v.channel, first_round_s: v.first_round_s, fixes };
}

/** match_scenes.json as fetched: anything malformed is left out, never trusted. A file built for another match is ignored. */
export function readMatchScenes(v: unknown, targetSeriesId: string | undefined): MatchScenes | null {
  if (!isObj(v) || v.kind !== "match_scenes" || v.schema_version !== 1 || !isObj(v.series) || !isObj(v.habits)) return null;
  if (targetSeriesId === undefined || v.target_series_id !== targetSeriesId) return null;
  const out: MatchScenes = { series: {}, habits: {} };
  for (const [sid, s] of Object.entries(v.series)) {
    if (!isObj(s) || !Array.isArray(s.maps)) continue;
    const maps = s.maps.filter(
      (m): m is SeriesMaps["maps"][number] =>
        isObj(m) && intIn(m.game, 1, 9) && typeof m.map === "string" && intIn(m.rounds, 0, 99) && (m.t === null || numIn(m.t, 0, MAX_VIDEO_S)),
    );
    out.series[sid] = { maps: maps.map((m) => ({ game: m.game, map: m.map, rounds: m.rounds, t: m.t })) };
  }
  for (const [id, list] of Object.entries(v.habits)) {
    if (!Array.isArray(list)) continue;
    out.habits[id] = list
      .filter((x): x is SceneT => isObj(x) && typeof x.series === "string" && intIn(x.game, 1, 9) && intIn(x.round, 1, MAX_ROUND) && numIn(x.t, 0, MAX_VIDEO_S))
      .map((x) => ({ series: x.series, game: x.game, round: x.round, t: x.t }));
  }
  return out;
}

// ---------- recordings saved in this browser ----------

export const REC_VERSION = 1;
export const recordingsKey = (matchId: string) => `c9prep.recordings.v${REC_VERSION}:${matchId}`;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The coach's own recordings for this match, per series id. Untrusted: entries that fail the checks are left out. */
export function loadRecordings(storage: StorageLike | null, key: string): Record<string, Recording> {
  if (!storage) return {};
  let v: unknown;
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw.length > 200_000) return {};
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isObj(v) || v.version !== REC_VERSION || !isObj(v.recordings)) return {};
  const out: Record<string, Recording> = {};
  for (const [sid, r] of Object.entries(v.recordings)) {
    if (!/^[0-9A-Za-z_-]{1,40}$/.test(sid)) continue;
    const rec = readRecording(r);
    if (rec) out[sid] = rec;
  }
  return out;
}

export function saveRecordings(storage: StorageLike | null, key: string, recs: Record<string, Recording>): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify({ version: REC_VERSION, recordings: recs }));
    return true;
  } catch {
    return false;
  }
}

// ---------- scenes of a habit ----------

export interface Scene extends SceneT {
  /** Null when the match has no recording yet. */
  clip: { video: string; start: number; end: number } | null;
}

export function scenesOf(data: MatchScenes | null, habitId: string, recs: Recordings, setup: boolean): Scene[] {
  return (data?.habits[habitId] ?? []).map((s) => {
    const r = recs[s.series];
    const c = r ? clipOf(r, s, setup) : null;
    return { ...s, clip: c ? { video: r.video_id, ...c } : null };
  });
}

/** Where a note's scene is in its recording now, or null when it has no place there (no recording, no such round, or a
 * clip that would start outside the video), so the scene is dropped and its approval goes. */
export function sceneAt(
  data: MatchScenes, recs: Recordings, habitId: string, s: { series: string; game: number; round: number }, setup = false,
): { video: string; start: number } | null {
  const t = data.habits[habitId]?.find((x) => x.series === s.series && x.game === s.game && x.round === s.round);
  const r = recs[s.series];
  if (!t || !r) return null;
  const { start } = clipOf(r, t, setup);
  return Number.isFinite(start) && start >= 0 && start <= MAX_VIDEO_S ? { video: r.video_id, start } : null;
}
