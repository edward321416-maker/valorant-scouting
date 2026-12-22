// Evidence for "opponent player recurring setup/ability" notes. Pure functions over the existing
// snapshot types (MapReport) plus, optionally, the supplemental reminder aggregates. Nothing here reads
// GRID data or invents values: whatever is not stated, or fails validation, stays `null` (unknown).
//
// Vocabulary (kept apart on purpose; never use one for another):
//   totalCasts      every cast, repeats included
//   roundsWithCast  DISTINCT rounds with at least one cast
//   eligibleRounds  DISTINCT rounds the player was on this agent and side, with or without casts
//   recurrence      setup.roundsMatching / eligibleRounds: share of eligible rounds in which the SAME
//                   area and the SAME time window both occurred (a joint count, never rebuilt from
//                   separate area and timing histograms)
//   castRoundShare  roundsWithCast / eligibleRounds: how often the ability is used at all
//   intensity       totalCasts / roundsWithCast: casts per round that had one. NOT a recurrence.
import type { MapReport, Side, Tendency, UtilityEntry } from "../types";
import type { AggregateAbility, AggregateMap, AsOfState, ReminderAggregates } from "./aggregates.ts";
import { WINDOWS, WINDOW_SUFFIX, isCount, normalizeArea, normalizeKey } from "./aggregates.ts";

/** A count that may be unknown. `null` = missing or invalid. `0` is a real, valid zero. */
export type Known = number | null;

export interface SetupRecurrence {
  source: "aggregate" | "legacy-text";
  /** Callout nearest to where the CASTER stood in this window. Not where the ability landed or was placed. */
  area: string;
  windowIndex: number;
  windowLabel: string;
  roundsMatching: number; // distinct rounds with a cast in this area AND this window
  eligibleRounds: number;
  /** Distinct games (matches) those rounds come from. null = not stated. */
  gamesMatching: Known;
  /** true = seen in 2+ games; false = every matching round is from ONE match (not proven across matches); null = unknown. */
  acrossMatches: boolean | null;
  tendencyId: string | null;
}

/** Where the numbers come from. Rows with "unavailable" carry no denominator and no setup. */
export type Provenance = "v2-legacy" | "v2+aggregate" | "aggregate-only" | "unavailable";

export type Flag = "not_in_last_lineup" | "out_of_pool";

export interface AbilityEvidence {
  playerId: string;
  /** null when the name cannot be established (aggregate-only row whose player is not in the v2 roster). */
  playerName: string | null;
  agent: string;
  ability: string;
  slot: string;
  side: Side;
  provenance: Provenance;
  totalCasts: Known;
  roundsWithCast: Known;
  eligibleRounds: Known;
  /** Casts at or after 100 s: counted in totalCasts, in none of the four windows. null = not stated (e.g. v2-only). */
  outsideWindowCasts: Known;
  outsideWindowRounds: Known;
  /** Area with the most casts over the whole round (caster position); null when tied or unknown. Independent of `setup.area`. */
  overallCasterArea: string | null;
  /** Strongest joint area+window recurrence, if one is stated. */
  setup: SetupRecurrence | null;
  /** All stated joint recurrences, strongest first. */
  setups: SetupRecurrence[];
  /**
   * true = no setup with 2 or more rounds was dropped (nothing cut at the size cap, nothing discarded as invalid).
   * false = at least one was dropped, so the list is not complete. null = not stated.
   */
  setupsComplete: boolean | null;
  /** Which data the row was built from: a cutoff (with fingerprint), the full season, or unknown. */
  asOf: AsOfState;
  /**
   * Why this row must not be offered as a reminder candidate: "not_in_last_lineup" (the player was not in the team's
   * most recent match before the cutoff) or "out_of_pool" (the map is not in the current pool). The row stays in the data.
   */
  flags: Flag[];
  /** False when no lineup/pool context was available, so flags could not be computed. */
  contextKnown: boolean;
  /** Always null: snapshots carry no round IDs. A future snapshot may fill it; it is never guessed. */
  roundIds: null;
  /** Why this evidence is unusable. Empty = valid. Evidence with issues is never ranked or rated. */
  issues: string[];
  /** Why a value is unknown (fail-closed codes, e.g. supplement_wrong_team). Not an error in the data itself. */
  diagnostics: string[];
}

/**
 * v2-only: use the v2 snapshot alone (legacy tendency link). Explicit, never a silent fallback.
 * supplemented: the supplement is required; any failure leaves the evidence unknown. A blank or different
 * team ID, a missing file, a rejected, duplicate, stale or missing row never falls back to v2 or to another row.
 */
export type SupplementMode =
  | { mode: "v2-only" }
  | { mode: "supplemented"; teamId: string; aggregates: ReminderAggregates | null };

export interface BuildOptions {
  supplement?: SupplementMode;
}

export const isValid = (e: AbilityEvidence): boolean => e.issues.length === 0;

// ---------------------------------------------------------------------------------------------
// Rates. All return null when a denominator is missing or not positive, or when the evidence is invalid.

function ratio(n: Known, d: Known, e: AbilityEvidence): number | null {
  if (!isValid(e) || n === null || d === null || !isCount(n) || !isCount(d) || d <= 0 || n > d) return null;
  return n / d;
}
/** Recurrence of the strongest setup (see vocabulary above). */
export const recurrenceRate = (e: AbilityEvidence): number | null =>
  e.setup ? ratio(e.setup.roundsMatching, e.setup.eligibleRounds, e) : null;
/** Share of eligible rounds with at least one cast. Says nothing about repeating a setup. */
export const castRoundShare = (e: AbilityEvidence): number | null => ratio(e.roundsWithCast, e.eligibleRounds, e);
/** Casts per round that had a cast. Can exceed 1 and is not capped. Not a recurrence. */
export function intensity(e: AbilityEvidence): number | null {
  if (!isValid(e) || e.totalCasts === null || e.roundsWithCast === null || e.roundsWithCast <= 0) return null;
  return e.totalCasts / e.roundsWithCast;
}

// ---------------------------------------------------------------------------------------------
// Building evidence.

/** v2 lists an ability only from this many casts up (build_web_snapshots.mjs). */
const V2_MIN_CASTS = 5;
const SIDES: readonly string[] = ["attack", "defense"];
const isSideValue = (v: unknown): v is Side => typeof v === "string" && SIDES.includes(v);
const cap = (s: string) => s.replace(/(^|\/)\w/g, (c) => c.toUpperCase()); // same as the pipeline
const nameKey = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const blank = (v: unknown) => typeof v !== "string" || v.trim() === "";
const isWindow = (w: unknown): w is number => typeof w === "number" && Number.isInteger(w) && w >= 0 && w < WINDOWS.length;
const windowLabel = (w: number) => `${WINDOWS[w][0]}–${WINDOWS[w][1]} s`;
const acrossOf = (games: Known): boolean | null => (games === null ? null : games >= 2);

interface TextMatch {
  area: string;
  windowIndex: number;
}

/**
 * Parse "<name> (<Agent>) uses <ability> from <area> <window>" for ONE specific row. The full prefix is
 * anchored at the start of the text, so names containing "uses" or "from" cannot shift the split. The same
 * text can still fit two rows (ability "Pulse" with area "Above from A Main" vs ability "Pulse from Above"
 * with area "A Main"); the caller rejects a text claimed by more than one row.
 */
function matchTendencyText(row: UtilityEntry, text: string): TextMatch | null {
  const prefix = `${row.player_name} (${cap(row.agent)}) uses ${row.ability} from `;
  if (!text.startsWith(prefix)) return null;
  const rest = text.slice(prefix.length);
  for (let w = 0; w < WINDOW_SUFFIX.length; w++) {
    const tail = ` ${WINDOW_SUFFIX[w]}`;
    if (rest.endsWith(tail)) {
      const area = normalizeArea(rest.slice(0, rest.length - tail.length));
      return area === null ? null : { area, windowIndex: w };
    }
  }
  return null;
}

function legacyLinks(m: MapReport): Map<UtilityEntry, { t: Tendency; match: TextMatch }> {
  const tendencies = m.tendencies.filter((t) => t.kind === "utility" && t.player_name && t.agent && t.side !== "both");
  // Names shared by different player IDs (utility rows OR roster) make a name-only link ambiguous.
  const idsByName = new Map<string, Set<string>>();
  const note = (name: string, id: string) => {
    const k = nameKey(name);
    if (!idsByName.has(k)) idsByName.set(k, new Set());
    idsByName.get(k)!.add(id);
  };
  for (const p of m.players) note(p.name, p.player_id);
  for (const u of m.utility) note(u.player_name, u.player_id);

  const claimsByTendency = new Map<Tendency, { row: UtilityEntry; match: TextMatch }[]>();
  const claimsByRow = new Map<UtilityEntry, { t: Tendency; match: TextMatch }[]>();
  for (const row of m.utility) {
    if ((idsByName.get(nameKey(row.player_name))?.size ?? 0) !== 1) continue;
    for (const t of tendencies) {
      if (t.player_name !== row.player_name || t.agent !== row.agent || t.side !== row.side) continue;
      const match = matchTendencyText(row, t.text);
      if (!match) continue;
      if (!claimsByTendency.has(t)) claimsByTendency.set(t, []);
      claimsByTendency.get(t)!.push({ row, match });
      if (!claimsByRow.has(row)) claimsByRow.set(row, []);
      claimsByRow.get(row)!.push({ t, match });
    }
  }
  const out = new Map<UtilityEntry, { t: Tendency; match: TextMatch }>();
  for (const [row, claims] of claimsByRow) {
    if (claims.length !== 1) continue; // two tendencies fit this row
    if ((claimsByTendency.get(claims[0].t)?.length ?? 0) !== 1) continue; // this text fits several rows
    out.set(row, claims[0]);
  }
  return out;
}

function sortSetups(list: SetupRecurrence[]): SetupRecurrence[] {
  const rate = (s: SetupRecurrence) => s.roundsMatching / s.eligibleRounds;
  return [...list].sort(
    (a, b) =>
      rate(b) - rate(a) ||
      b.eligibleRounds - a.eligibleRounds ||
      b.roundsMatching - a.roundsMatching ||
      (a.area < b.area ? -1 : a.area > b.area ? 1 : 0) ||
      a.windowIndex - b.windowIndex,
  );
}

/** Area with strictly the most casts. A tie (or no valid area) is unknown, never broken arbitrarily. */
function topArea(a: AggregateAbility): string | null {
  const valid = a.areas.filter((x) => normalizeArea(x.area) !== null && isCount(x.casts)).sort((x, y) => y.casts - x.casts);
  if (!valid.length || (valid[1] && valid[1].casts === valid[0].casts)) return null;
  return normalizeArea(valid[0].area);
}

function skeleton(u: UtilityEntry, playerName: string | null): AbilityEvidence {
  const issues: string[] = [];
  const diagnostics: string[] = [];
  if (!isCount(u.n_casts)) issues.push("n_casts is not a valid count");
  if (!isCount(u.n_rounds)) issues.push("n_rounds is not a valid count");
  if (!isSideValue(u.side)) {
    issues.push("unknown side");
    diagnostics.push("unknown_side");
  }
  const totalCasts: Known = isCount(u.n_casts) ? u.n_casts : null;
  const roundsWithCast: Known = isCount(u.n_rounds) ? u.n_rounds : null;
  if (totalCasts !== null && roundsWithCast !== null && roundsWithCast > totalCasts) issues.push("rounds with a cast exceed total casts");
  return {
    playerId: u.player_id,
    playerName,
    agent: u.agent,
    ability: u.ability,
    slot: u.slot,
    side: u.side,
    provenance: "unavailable",
    totalCasts,
    roundsWithCast,
    eligibleRounds: null,
    outsideWindowCasts: null,
    outsideWindowRounds: null,
    overallCasterArea: null,
    setup: null,
    setups: [],
    setupsComplete: null,
    asOf: { state: "unknown" },
    flags: [],
    contextKnown: false,
    roundIds: null,
    issues,
    diagnostics,
  };
}

/** Apply the order invariants and drop setups that break them. Mutates and returns `e`. */
function finish(e: AbilityEvidence, candidates: SetupRecurrence[]): AbilityEvidence {
  if (e.eligibleRounds !== null && !isCount(e.eligibleRounds)) {
    e.issues.push("eligible rounds is not a valid count");
    e.eligibleRounds = null;
  }
  if (e.eligibleRounds !== null && e.roundsWithCast !== null && e.roundsWithCast > e.eligibleRounds) {
    e.issues.push("rounds with a cast exceed eligible rounds");
  }
  if (e.outsideWindowCasts !== null && e.totalCasts !== null && e.outsideWindowCasts > e.totalCasts) e.issues.push("outside-window casts exceed total casts");
  if (e.outsideWindowRounds !== null && e.roundsWithCast !== null && e.outsideWindowRounds > e.roundsWithCast) e.issues.push("outside-window rounds exceed cast rounds");
  const kept = candidates.filter((s) => {
    const ok =
      isWindow(s.windowIndex) &&
      normalizeArea(s.area) !== null &&
      isCount(s.roundsMatching) &&
      isCount(s.eligibleRounds) &&
      s.eligibleRounds > 0 &&
      s.roundsMatching <= s.eligibleRounds &&
      (e.roundsWithCast === null || s.roundsMatching <= e.roundsWithCast) &&
      (s.gamesMatching === null || (isCount(s.gamesMatching) && s.gamesMatching >= 1 && s.gamesMatching <= s.roundsMatching));
    if (!ok) e.issues.push("setup is inconsistent with cast rounds, eligible rounds, window or games");
    return ok;
  });
  e.setups = sortSetups(kept);
  e.setup = e.setups[0] ?? null;
  if (kept.length < candidates.length) e.setupsComplete = false; // an invalid setup was discarded
  return e;
}

function legacySetup(link: { t: Tendency; match: TextMatch }): SetupRecurrence {
  return {
    source: "legacy-text",
    area: link.match.area,
    windowIndex: link.match.windowIndex,
    windowLabel: windowLabel(link.match.windowIndex),
    roundsMatching: link.t.n,
    eligibleRounds: link.t.of,
    gamesMatching: null,
    acrossMatches: null,
    tendencyId: link.t.id,
  };
}

function buildV2Only(m: MapReport): AbilityEvidence[] {
  const links = legacyLinks(m);
  return m.utility.map((u) => {
    const e = skeleton(u, u.player_name);
    e.provenance = "v2-legacy";
    if (!isSideValue(u.side)) return e;
    e.overallCasterArea = normalizeArea(u.top_area);
    const link = links.get(u);
    if (!link) return e;
    e.eligibleRounds = isCount(link.t.of) ? link.t.of : null;
    if (!isCount(link.t.of) || !isCount(link.t.n)) {
      e.issues.push("tendency n/of is not a valid count");
      return e;
    }
    return finish(e, [legacySetup(link)]);
  });
}

type Gate = { ok: true; agg: AggregateMap; agreg: ReminderAggregates } | { ok: false; code: string };

function gate(sup: Extract<SupplementMode, { mode: "supplemented" }>, map: string): Gate {
  if (blank(sup.teamId)) return { ok: false, code: "supplement_team_unspecified" };
  const agreg = sup.aggregates;
  if (!agreg) return { ok: false, code: "supplement_unavailable" };
  if (blank(agreg.teamId)) return { ok: false, code: "supplement_team_unspecified" };
  if (agreg.teamId !== sup.teamId) return { ok: false, code: "supplement_wrong_team" };
  const maps = agreg.maps.filter((x) => x.map === map);
  const mapRejected = agreg.rejected.some((r) => r.map === map && r.playerId === null);
  if (maps.length > 1 || (maps.length === 0 && mapRejected)) return { ok: false, code: "aggregate_rejected" };
  if (maps.length === 0) return { ok: false, code: "aggregate_missing_map" };
  return { ok: true, agg: maps[0], agreg };
}

function aggregateSetups(ab: AggregateAbility, eligible: number): SetupRecurrence[] {
  return ab.co.map((c) => ({
    source: "aggregate" as const,
    area: c.area,
    windowIndex: c.window,
    windowLabel: isWindow(c.window) ? windowLabel(c.window) : "unknown window",
    roundsMatching: c.rounds,
    eligibleRounds: eligible,
    gamesMatching: c.games,
    acrossMatches: acrossOf(c.games),
    tendencyId: null,
  }));
}

function fillFromAggregate(e: AbilityEvidence, ab: AggregateAbility, eligible: number, asOf: ReminderAggregates["asOf"]): AbilityEvidence {
  e.eligibleRounds = eligible;
  e.asOf = asOf === null ? { state: "full-season" } : asOf === "missing" ? { state: "unknown" } : { state: "cutoff", info: asOf };
  e.overallCasterArea = topArea(ab); // tie or none stays unknown; never replaced by the v2 area
  e.setupsComplete = ab.coDropped === null ? null : ab.coDropped === 0;
  e.outsideWindowCasts = ab.outsideWindow ? (isCount(ab.outsideWindow.casts) ? ab.outsideWindow.casts : null) : null;
  e.outsideWindowRounds = ab.outsideWindow ? (isCount(ab.outsideWindow.rounds) ? ab.outsideWindow.rounds : null) : null;
  return finish(e, aggregateSetups(ab, eligible));
}

function buildSupplemented(m: MapReport, sup: Extract<SupplementMode, { mode: "supplemented" }>): AbilityEvidence[] {
  const g = gate(sup, m.map);
  const rowTally = new Map<string, number>();
  for (const u of m.utility) {
    const k = `${u.player_id}|${u.agent}|${u.side}|${u.slot}`;
    rowTally.set(k, (rowTally.get(k) ?? 0) + 1);
  }
  const rejectedFor = (pid: string, agent: string, side: string) =>
    g.ok && g.agreg.rejected.some((r) => r.map === m.map && r.playerId === pid && r.agent === agent && r.side === side);

  const rows = m.utility.map((u) => {
    const e = skeleton(u, u.player_name);
    if (!isSideValue(u.side)) return e;
    if (!g.ok) {
      e.diagnostics.push(g.code);
      return e;
    }
    if ((rowTally.get(`${u.player_id}|${u.agent}|${u.side}|${u.slot}`) ?? 0) > 1) {
      e.diagnostics.push("ambiguous_v2_row");
      return e;
    }
    const players = g.agg.players.filter((p) => p.playerId === u.player_id && p.agent === u.agent && p.side === u.side);
    if (players.length > 1) {
      e.diagnostics.push("aggregate_rejected");
      return e;
    }
    if (players.length === 0) {
      e.diagnostics.push(rejectedFor(u.player_id, u.agent, u.side) ? "aggregate_rejected" : "aggregate_missing_player");
      return e;
    }
    const player = players[0];
    const inSlot = player.abilities.filter((a) => a.slot === u.slot);
    if (inSlot.length === 0) {
      e.diagnostics.push(rejectedFor(u.player_id, u.agent, u.side) ? "aggregate_rejected" : "aggregate_missing_ability");
      return e;
    }
    if (inSlot.length > 1) {
      e.diagnostics.push("aggregate_ability_ambiguous");
      return e;
    }
    const ab = inSlot[0];
    if (ab.name === null || ab.name !== u.ability) {
      e.diagnostics.push("aggregate_ability_unmatched");
      return e;
    }
    if (ab.casts !== u.n_casts || ab.roundsWithCast !== u.n_rounds) {
      e.issues.push("aggregate and v2 snapshot disagree on casts or rounds (stale or mismatched files)");
      e.diagnostics.push("aggregate_stale");
      return e;
    }
    e.provenance = "v2+aggregate";
    return fillFromAggregate(e, ab, player.eligibleRounds, g.agreg.asOf);
  });
  if (!g.ok) return rows; // a failed supplement produces no aggregate-only rows

  // Abilities the supplement knows about but v2 left out (v2 lists abilities with 5+ casts only).
  // A v2 row owns its ability on its own side; a row with a malformed side owns it on every side.
  const claimed = new Set<string>();
  const claimedAnySide = new Set<string>();
  for (const u of m.utility) {
    if (isSideValue(u.side)) claimed.add(`${u.player_id}|${u.agent}|${u.side}|${u.slot}`);
    else claimedAnySide.add(`${u.player_id}|${u.agent}|${u.slot}`);
  }
  const namesById = new Map<string, Set<string>>();
  for (const p of m.players) {
    if (!namesById.has(p.player_id)) namesById.set(p.player_id, new Set());
    namesById.get(p.player_id)!.add(p.name);
  }
  const playerTally = new Map<string, number>();
  for (const p of g.agg.players) {
    const k = `${p.playerId}|${p.agent}|${p.side}`;
    playerTally.set(k, (playerTally.get(k) ?? 0) + 1);
  }
  const extra: AbilityEvidence[] = [];
  const invalidSideRows = new Map<string, AbilityEvidence[]>(); // v2 rows with a bad side, by player|agent|slot
  m.utility.forEach((u, i) => {
    if (isSideValue(u.side)) return;
    const k = `${u.player_id}|${u.agent}|${u.slot}`;
    invalidSideRows.set(k, [...(invalidSideRows.get(k) ?? []), rows[i]]);
  });
  // A skipped aggregate ability is never dropped without a trace: it becomes an unavailable row with a code.
  const trace = (player: (typeof g.agg.players)[number], ab: AggregateAbility, code: string) => {
    const e = skeleton(
      {
        player_id: player.playerId, player_name: "", agent: player.agent, ability: ab.name ?? ab.key, slot: ab.slot, side: player.side,
        n_casts: isCount(ab.casts) ? ab.casts : NaN, n_rounds: isCount(ab.roundsWithCast) ? ab.roundsWithCast : NaN,
        top_area: "", grid: { size: 0, cells: [] }, timing: { bin_s: 0, counts: [] },
      },
      null,
    );
    e.diagnostics.push(code);
    extra.push(e);
  };
  for (const player of g.agg.players) {
    const duplicatePlayer = (playerTally.get(`${player.playerId}|${player.agent}|${player.side}`) ?? 0) > 1;
    const keyTally = new Map<string, number>();
    const slotTally = new Map<string, number>();
    for (const a of player.abilities) {
      keyTally.set(normalizeKey(a.key), (keyTally.get(normalizeKey(a.key)) ?? 0) + 1);
      slotTally.set(a.slot, (slotTally.get(a.slot) ?? 0) + 1);
    }
    for (const ab of player.abilities) {
      if (isCount(ab.casts) && ab.casts === 0) continue; // never invent an ability from zero data (nothing was lost)
      if (!isCount(ab.casts)) {
        trace(player, ab, "aggregate_invalid_count");
        continue;
      }
      if (duplicatePlayer) {
        trace(player, ab, "aggregate_duplicate_player");
        continue;
      }
      if ((keyTally.get(normalizeKey(ab.key)) ?? 0) > 1) {
        trace(player, ab, "aggregate_duplicate_key");
        continue;
      }
      if (claimed.has(`${player.playerId}|${player.agent}|${player.side}|${ab.slot}`)) continue; // a valid v2 row owns it: not counted twice
      const blockers = invalidSideRows.get(`${player.playerId}|${player.agent}|${ab.slot}`);
      if (blockers) {
        for (const b of blockers) if (!b.diagnostics.includes("blocks_aggregate_only_row")) b.diagnostics.push("blocks_aggregate_only_row");
        continue;
      }
      if ((slotTally.get(ab.slot) ?? 0) > 1) {
        trace(player, ab, "aggregate_ability_ambiguous"); // two different keys in one slot
        continue;
      }
      const names = namesById.get(player.playerId);
      const row: UtilityEntry = {
        player_id: player.playerId,
        player_name: "",
        agent: player.agent,
        ability: ab.name ?? ab.key,
        slot: ab.slot,
        side: player.side,
        n_casts: ab.casts,
        n_rounds: ab.roundsWithCast,
        top_area: "",
        grid: { size: 0, cells: [] },
        timing: { bin_s: 0, counts: [] },
      };
      const e = skeleton(row, names && names.size === 1 ? [...names][0] : null);
      if (ab.casts >= V2_MIN_CASTS) {
        // v2 lists every ability with 5+ casts, so this one should have a v2 row and does not: mismatch.
        e.diagnostics.push("aggregate_only_over_cut");
        e.issues.push("aggregate-only row has 5+ casts: v2 should list it");
        extra.push(e);
        continue;
      }
      e.provenance = "aggregate-only";
      extra.push(fillFromAggregate(e, ab, player.eligibleRounds, g.agreg.asOf));
    }
  }
  // Lineup and pool: a reminder may only cover the last lineup on pool maps. Flagged rows stay in the data.
  const out = [...rows, ...extra];
  const c = g.agreg.context;
  if (c) {
    for (const e of out) {
      e.contextKnown = true;
      if (!c.lastLineup.includes(e.playerId)) e.flags.push("not_in_last_lineup");
      if (!c.poolMaps.includes(m.map)) e.flags.push("out_of_pool");
    }
  }
  return out;
}

export function buildAbilityEvidence(m: MapReport, opts: BuildOptions = {}): AbilityEvidence[] {
  const sup = opts.supplement ?? { mode: "v2-only" as const };
  return sup.mode === "v2-only" ? buildV2Only(m) : buildSupplemented(m, sup);
}

/**
 * Evidence strong enough to propose a coach note: a stated, valid recurrence with a known area, not flagged
 * (last lineup, current pool). Strongest first. requireContext also refuses rows whose lineup/pool is unknown.
 */
export function recurringSetups(evidence: AbilityEvidence[], opts: { requireContext?: boolean } = {}): AbilityEvidence[] {
  const rate = (e: AbilityEvidence) => recurrenceRate(e);
  return evidence
    .filter((e) => isValid(e) && e.flags.length === 0 && (!opts.requireContext || e.contextKnown) && e.setup !== null && rate(e) !== null)
    .sort(
      (a, b) =>
        rate(b)! - rate(a)! ||
        b.setup!.eligibleRounds - a.setup!.eligibleRounds ||
        b.setup!.roundsMatching - a.setup!.roundsMatching ||
        (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0) ||
        (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0),
    );
}
