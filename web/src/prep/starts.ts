// Was the player alone, or was the team there? Pure, so it can be tested.
//
// match_starts.json (built outside the repository by pipeline/build_match_starts.mjs) gives each evidence round of a
// habit where the player's four teammates stood when the barriers dropped (`mates`, minimap ratios), how many of them
// stood at the habit area's letter (`near`) and, for attack habits, the site of the round's first plant (`spike`).
// One rule groups the rounds everywhere: the habit card, the map and the viewer.

export type Spike = "A" | "B" | "C" | "?" | null;
export interface StartT {
  series: string;
  game: number;
  round: number;
  mates: [number, number][];
  near: number | null;
  /** Attack habits only. "?": planted, but where is not known. null: no plant. */
  spike?: Spike;
}
export interface MatchStarts {
  habits: Record<string, StartT[]>;
}

export interface StartGroup {
  /** The smallest near count in the group ("0", "1", "3" on attack; "0", "1", "2" on defence), or "all". */
  key: string;
  label: string;
  /** The label inside a sentence: "with the team", "one more at B". */
  words: string;
  min: number;
  rounds: StartT[];
}

/** "A Lobby" -> "A"; "Mid Bottom", "Attacker Cave" -> null. Same rule as the pipeline's areaLetter. */
export const areaLetter = (area: string): string | null => /^([ABC]) /.exec(area)?.[1] ?? null;

function bandOf(side: "attack" | "defense", letter: string, near: number): Omit<StartGroup, "rounds"> {
  if (side === "attack") {
    if (near === 0) return { key: "0", label: `Alone at ${letter}`, words: `alone at ${letter}`, min: 0 };
    if (near <= 2) return { key: "1", label: "With 1–2", words: "with 1–2 others", min: 1 };
    return { key: "3", label: "With the team", words: "with the team", min: 3 };
  }
  if (near === 0) return { key: "0", label: `Alone at ${letter}`, words: `alone at ${letter}`, min: 0 };
  if (near === 1) return { key: "1", label: "One more", words: `one more at ${letter}`, min: 1 };
  return { key: "2", label: "Two or more", words: `two or more at ${letter}`, min: 2 };
}

/** The groups that have rounds, from alone to the whole team. An area without a letter: one group with every round. */
export function groupsOf(h: { side: "attack" | "defense"; area: string }, starts: readonly StartT[]): StartGroup[] {
  if (!starts.length) return [];
  const letter = areaLetter(h.area);
  if (letter === null) return [{ key: "all", label: "All rounds", words: "", min: 0, rounds: [...starts] }];
  const out: StartGroup[] = [];
  for (const s of starts) {
    if (s.near === null) continue;
    const b = bandOf(h.side, letter, s.near);
    let g = out.find((x) => x.key === b.key);
    if (!g) out.push((g = { ...b, rounds: [] }));
    g.rounds.push(s);
  }
  return out.sort((a, b) => a.min - b.min);
}

/** The group selected first: the biggest; a tie goes to the smaller near. */
export function firstGroup(groups: readonly StartGroup[]): string | null {
  let best: StartGroup | null = null;
  for (const g of groups) if (!best || g.rounds.length > best.rounds.length || (g.rounds.length === best.rounds.length && g.min < best.min)) best = g;
  return best?.key ?? null;
}

export function startGroupOf(groups: readonly StartGroup[], series: string, game: number, round: number): StartGroup | null {
  return groups.find((g) => g.rounds.some((s) => s.series === series && s.game === game && s.round === round)) ?? null;
}

/** Evidence rounds that are in no group (no start entry, or no near count): said on the card, never dimmed. */
export function roundsWithoutStart(evidence: readonly { rounds: readonly number[] }[], groups: readonly StartGroup[]): number {
  const all = evidence.reduce((a, e) => a + e.rounds.length, 0);
  return Math.max(0, all - groups.reduce((a, g) => a + g.rounds.length, 0));
}

/** Does this round step back in the table? Only when there is a choice of groups and the round is in another one. */
export function stepsBack(groups: readonly StartGroup[], sel: string, series: string, game: number, round: number): boolean {
  if (groups.length < 2) return false;
  const g = startGroupOf(groups, series, game, round);
  return g !== null && g.key !== sel;
}

/** "C 5 · A 2 · B 1 · none 3": sites biggest first, then the plants with no known site, then the rounds without a plant. */
export function spikeWords(rounds: readonly StartT[]): string {
  const n = new Map<string, number>();
  for (const r of rounds) {
    if (r.spike === undefined) continue;
    const k = r.spike === null ? "none" : r.spike === "?" ? "unknown" : r.spike;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  const sites = [...n].filter(([k]) => k !== "none" && k !== "unknown").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const tail = (["unknown", "none"] as const).filter((k) => n.has(k)).map((k) => [k, n.get(k)!] as const);
  return [...sites, ...tail].map(([k, c]) => `${k} ${c}`).join(" · ");
}

/** Plants per site letter of the map (0 included). */
export function spikeCounts(rounds: readonly StartT[], letters: readonly string[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(letters.map((l) => [l, 0]));
  for (const r of rounds) if (r.spike && r.spike in out) out[r.spike]++;
  return out;
}

// ---------- untrusted input ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const intIn = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const ratio = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const SPIKES = new Set(["A", "B", "C", "?"]);

function readStart(x: unknown): StartT | null {
  if (!isObj(x) || typeof x.series !== "string" || x.series.length > 40 || !intIn(x.game, 1, 9) || !intIn(x.round, 1, 60)) return null;
  if (!Array.isArray(x.mates) || x.mates.length !== 4) return null;
  const mates: [number, number][] = [];
  for (const m of x.mates) {
    if (!Array.isArray(m) || m.length !== 2 || !ratio(m[0]) || !ratio(m[1])) return null;
    mates.push([m[0], m[1]]);
  }
  if (!(x.near === null || intIn(x.near, 0, 4))) return null;
  const out: StartT = { series: x.series, game: x.game, round: x.round, mates, near: x.near };
  if ("spike" in x) {
    if (!(x.spike === null || (typeof x.spike === "string" && SPIKES.has(x.spike)))) return null;
    out.spike = x.spike as Spike;
  }
  return out;
}

/** match_starts.json as fetched: anything malformed is left out, never trusted. A file built for another match is ignored. */
export function readMatchStarts(v: unknown, targetSeriesId: string | undefined): MatchStarts | null {
  if (!isObj(v) || v.kind !== "match_starts" || v.schema_version !== 1 || !isObj(v.habits)) return null;
  if (targetSeriesId === undefined || v.target_series_id !== targetSeriesId) return null;
  const out: MatchStarts = { habits: {} };
  for (const [id, list] of Object.entries(v.habits)) {
    if (!Array.isArray(list)) continue;
    // one entry per round: a repeated series, game and round would count twice in the groups, the spikes and the dots
    const seen = new Set<string>();
    out.habits[id] = list
      .map(readStart)
      .filter((x): x is StartT => x !== null)
      .filter((x) => {
        const k = `${x.series}|${x.game}|${x.round}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }
  return out;
}
