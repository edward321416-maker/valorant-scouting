// The map veto: groups, counts, title, the line for us (spec 6.3 to 6.5). Pure; plain strings, so tests compare exact text.
// Reads match_prep.json only, except the line for us, which also needs the words of the record (6.2).
import { listWords, mapName } from "./names.ts";
import type { RateWord } from "./screenRecord.ts";

export interface VetoSide {
  vetoes_seen: number;
  banned: number;
  picked: number;
}
export interface VetoPrep {
  pool: { status: string };
  maps: { map: string; veto_this_stage: { us: VetoSide; them: VetoSide } }[];
}

export type GroupKey = "pick" | "open" | "ban" | "played" | "none";
export interface VetoGroup {
  key: GroupKey;
  title: string;
  maps: string[];
}

const empty = { vetoes_seen: 0, picked: 0, banned: 0 };
function checked(v?: VetoSide): VetoSide {
  return v && [v.vetoes_seen, v.picked, v.banned].every((n) => Number.isSafeInteger(n) && n >= 0)
    && v.picked + v.banned <= v.vetoes_seen ? v : empty;
}
const them = (prep: VetoPrep, map: string) => checked(prep.maps.find((m) => m.map === map)?.veto_this_stage?.them);
const us = (prep: VetoPrep, map: string) => checked(prep.maps.find((m) => m.map === map)?.veto_this_stage?.us);
export const seenOn = (prep: VetoPrep, map: string) => them(prep, map).vetoes_seen;

export function vetoCounts(prep: VetoPrep, map: string, side: "us" | "them" = "them") {
  const v = side === "us" ? us(prep, map) : them(prep, map);
  return prep.pool.status === "known" && v.vetoes_seen ? v : null;
}

/** The most vetoes seen on any map: only to tell a report of one or two vetoes from a habit, never a denominator. */
export const vetoesSeen = (prep: VetoPrep): number => Math.max(0, ...prep.maps.map((m) => seenOn(prep, m.map)));

/** Stable sort: equal items keep the order of the file. */
const sorted = <T>(items: T[], by: (a: T, b: T) => number): T[] => items.map((v, i) => ({ v, i })).sort((a, b) => by(a.v, b.v) || a.i - b.i).map((x) => x.v);

/** The groups of the veto screen, in order (6.3). An empty group is not drawn. Unknown pool: one group, no advice. No veto seen:
 *  one group, no counts. This is the one order of maps in a match. */
export function groupsOf(prep: VetoPrep): VetoGroup[] {
  const all = prep.maps.map((m) => m.map);
  if (!all.length) return [];
  if (prep.pool.status !== "known") return [{ key: "played", title: "Played this season", maps: all }];
  if (all.every((m) => seenOn(prep, m) === 0)) return [{ key: "none", title: "No veto data", maps: all }];
  const t = (m: string) => them(prep, m);
  const pick = sorted(all.filter((m) => t(m).picked > t(m).banned), (a, b) => t(b).picked - t(a).picked || t(a).banned - t(b).banned);
  const ban = sorted(all.filter((m) => t(m).banned > t(m).picked), (a, b) => t(b).banned - t(a).banned || t(a).picked - t(b).picked);
  const open = sorted(all.filter((m) => seenOn(prep, m) && t(m).banned === t(m).picked), (a, b) => t(a).picked + t(a).banned - (t(b).picked + t(b).banned));
  return [
    { key: "pick" as const, title: "They pick", maps: pick },
    { key: "open" as const, title: "Left open", maps: open },
    { key: "ban" as const, title: "They ban", maps: ban },
    { key: "none" as const, title: "Unknown", maps: all.filter((m) => !seenOn(prep, m)) },
  ].filter((g) => g.maps.length > 0);
}

/** Title of the veto screen (6.4). `team` is the short name of the opponent. */
export function titleOf(prep: VetoPrep, team: string): string {
  if (prep.pool.status !== "known") return "We don't know this stage's maps yet.";
  const seen = vetoesSeen(prep);
  if (seen === 0) return `${team} have no recorded veto this stage.`;
  const report = seen <= 2;
  const t = (m: string) => them(prep, m);
  const groups = groupsOf(prep);
  const pickGroup = groups.find((g) => g.key === "pick")?.maps ?? [];
  // A habit: maps of "They pick" picked twice or more. A report of one or two vetoes: every map they picked.
  const picks = (report ? sorted(prep.maps.map((m) => m.map).filter((m) => t(m).picked >= 1), (a, b) => t(b).picked - t(a).picked) : pickGroup.filter((m) => t(m).picked >= 2)).slice(0, 3);
  // Each map against its own count of vetoes seen, not against the stage's largest.
  const bans = sorted(prep.maps.map((m) => m.map).filter((m) => t(m).banned * 2 > seenOn(prep, m)), (a, b) => t(b).banned - t(a).banned).slice(0, 3);
  if (!picks.length && !bans.length) return `${team} have no usual pick or ban.`;
  // "and", not "or": the maps are each picked on their own, one pick does not rule another out.
  const pickPart = picks.length ? `${team} ${report ? "picked" : "pick"} ${listWords(picks.map(mapName), "and")}.` : "";
  const banPart = bans.length ? `${picks.length ? "They" : team} ${report ? "banned" : "ban"} ${listWords(bans.map(mapName), "and")}.` : "";
  return [pickPart, banPart].filter(Boolean).join(" ");
}

/** A usual ban of a team: at least 3 vetoes seen and the map banned in a third of them or more (6.5). */
export const isUsualBan = (side: VetoSide): boolean => side.vetoes_seen >= 3 && side.banned * 3 >= side.vetoes_seen;

export interface Advice {
  pick: string[];
  ban: string[];
  text: string;
}

/** The line for us (6.5), from the words of the record. Ties keep the order of the file (the spec leaves them open, 02 G3/G4). */
export function adviceOf(prep: VetoPrep, words: ReadonlyMap<string, RateWord>): Advice {
  if (prep.pool.status !== "known") return { pick: [], ban: [], text: "These are the maps the two teams have played this season." };
  const maps = prep.maps.map((m) => m.map);
  const lead = (m: string) => {
    const w = words.get(m);
    return w?.us && w.them ? w.us.pct - w.them.pct : 0;
  };
  const pickable = maps.filter((m) => words.get(m)?.kind === "us" && us(prep, m).vetoes_seen > 0 && !isUsualBan(us(prep, m)));
  const pick = sorted(pickable, (a, b) => Number(isUsualBan(them(prep, a))) - Number(isUsualBan(them(prep, b))) || lead(b) - lead(a)).slice(0, 2);
  const ban = sorted(
    maps.filter((m) => words.get(m)?.kind === "them"),
    (a, b) => them(prep, b).picked - them(prep, a).picked || lead(a) - lead(b),
  ).slice(0, 2);
  const parts = pick.length ? `pick ${listWords(pick.map(mapName), "or")}` : "no clear pick";
  const text = ban.length ? `For us: ${parts}, ban ${listWords(ban.map(mapName), "and")}.` : `For us: ${parts}.`;
  return { pick, ban, text };
}
