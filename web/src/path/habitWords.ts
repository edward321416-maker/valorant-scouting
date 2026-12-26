// Pure sentences about a player's habit and team: no React, files or clock.
// The words of an ability come from abilities.ts.
import { abilityName } from "../prep/names.ts";
import { doesWhat } from "./abilities.ts";
import type { PathCrowd } from "./matchPath.ts";
import { agentName } from "./names.ts";

/** Facts used to describe and compare one player's habit. */
export interface HabitFacts {
  player: { name: string };
  agent: string;
  side: "attack" | "defense";
  ability: { name: string };
  area: string;
  window: { index: number };
  rounds_seen: number;
  eligible_rounds: number;
  rate: number;
  kind: "own" | "mixed" | "unknown" | "common";
  league?: { rate: number | null; players: number } | null;
}

const WINDOWS = [
  "in the first 20 seconds",
  "20 to 40 seconds in",
  "40 to 60 seconds in",
  "after a minute",
  "before the round starts",
];

/** "When MOON attack, in the first 20 seconds". */
export function whenLine(team: string, h: HabitFacts): string {
  return `When ${team} ${h.side === "attack" ? "attack" : "defend"}, ${WINDOWS[h.window.index]}`;
}

/** "throws Snake Bite from A Lobby". */
export function doesLine(h: HabitFacts): string {
  return `${doesWhat(h.agent, abilityName(h.ability.name), h.window.index === 4)} from ${h.area}`;
}

/** A 0.4 rate fills 4 of the ten squares. */
export function squaresOf(h: HabitFacts): number {
  return Math.round(h.rate * 10);
}

/** "Every round", "Almost every round" or "About 4 of 10 rounds". */
export function howOften(h: HabitFacts): string {
  if (h.rounds_seen === h.eligible_rounds) return "Every round";
  const squares = squaresOf(h);
  return squares === 10 ? "Almost every round" : `About ${squares} of 10 rounds`;
}

const pluralAgent = (name: string): string => `${name}${/(s|x|z|ch|sh)$/i.test(name) ? "es" : "s"}`;
const nobody = (name: string): string => `Nobody else plays ${name} here.`;

/** "Other Vipers do this about half as often." */
export function othersLine(h: HabitFacts): string {
  const name = agentName(h.agent);
  const n = h.league?.players ?? 0;
  if (n === 0) return nobody(name);
  const r = h.league?.rate ?? 0;
  const q = r / h.rate;
  const frequency = r === 0 ? "never" : r < 0.06 ? "almost never" : q < 0.4 ? "rarely"
    : q < 0.65 ? "about half as often" : q < 0.9 ? "less often" : "about as often";
  // Too few other players are known to speak about them in general.
  const singular = h.kind === "unknown" && n === 1;
  const subject = h.kind !== "unknown" ? `Other ${pluralAgent(name)}`
    : singular ? `The one other ${name} here` : `The ${n} other ${pluralAgent(name)} here`;
  const verb = singular ? "does" : "do";
  return frequency === "never" || frequency === "almost never" || frequency === "rarely"
    ? `${subject} ${frequency} ${verb} this.`
    : `${subject} ${verb} this ${frequency}.`;
}

/** "Other Vipers: 4% of rounds, 15 players." */
export function othersShare(h: HabitFacts): string {
  const name = agentName(h.agent);
  const n = h.league?.players ?? 0;
  if (n === 0) return nobody(name);
  const percent = Math.round((h.league?.rate ?? 0) * 100);
  return n === 1 ? `The one other ${name}: ${percent}% of rounds.`
    : `Other ${pluralAgent(name)}: ${percent}% of rounds, ${n} players.`;
}

/** Words and picture details for the other four players. */
export interface CrowdWords {
  /** Sentence beside the picture. */
  line: string | null;
  /** Whether the four grey figures are drawn. */
  pieces: boolean;
  /** Sentence with counts on the page with the reasons. */
  why: string | null;
}

const spikeWords = (spike: PathCrowd["spike"]): string => {
  if (!spike) return "";
  // Only rounds with a known site can describe where the spike goes.
  const sites = (["A", "B", "C"] as const).map((site) => ({ site, count: spike[site] }));
  const known = sites.reduce((sum, item) => sum + item.count, 0);
  if (known < 3) return "";
  sites.sort((a, b) => b.count - a.count || a.site.localeCompare(b.site));
  const share = sites[0].count / known;
  if (share >= 0.75) return ` The spike then goes to ${sites[0].site}.`;
  if (share >= 0.6) return ` The spike then goes to ${sites[0].site} more than ${sites[1].site}.`;
  return " It varies which site they then go to.";
};

/** "The other four are usually elsewhere.", with the counts behind it. */
export function crowdWords(h: HabitFacts, crowd: PathCrowd | null | undefined): CrowdWords {
  if (!crowd || crowd.rounds === 0) return { line: null, pieces: false, why: null };
  if (crowd.group === null) return { line: "The other four, in a typical round.", pieces: true, why: null };

  const site = h.area.charAt(0);
  const n = crowd.n ?? 0;
  const any = crowd.any ?? 0;
  if (n / crowd.rounds > 0.5) {
    // More than half of the rounds is not enough to say "usually".
    const word = n / crowd.rounds >= 0.6 ? "usually" : "often";
    let line: string | null = null;
    let start: string | null = null;
    if (crowd.group === "alone" && h.side === "attack") {
      line = `The other four are ${word} elsewhere.`;
      start = `${h.player.name} is alone there`;
    } else if (crowd.group === "alone") {
      line = `${word === "usually" ? "Usually" : "Often"} nobody else is at ${site}.`;
      start = `${h.player.name} is alone at ${site}`;
    } else if (crowd.group === "one_or_two" && h.side === "attack") {
      line = `One or two others are ${word} there too.`;
      start = "One or two others are there too";
    } else if (crowd.group === "most" && h.side === "attack") {
      line = `Most of the team is ${word} there too.`;
      start = "Most of the team is there too";
    } else if (crowd.group === "one" && h.side === "defense") {
      line = `One more player is ${word} at ${site}.`;
      start = `One more player is at ${site}`;
    } else if (crowd.group === "two_or_more" && h.side === "defense") {
      line = `Two or more others are ${word} at ${site}.`;
      start = `Two or more others are at ${site}`;
    }
    if (line && start) {
      const spike = h.side === "attack" ? spikeWords(crowd.spike) : "";
      return { line, pieces: true, why: `${start}, ${n} of ${crowd.rounds} times.${spike}` };
    }
  } else if (any / crowd.rounds >= 0.6) {
    // The spike counts describe only the most frequent arrangement, not this broader group.
    const place = h.side === "attack" ? "there too" : `at ${site}`;
    return {
      line: `At least one more player is usually ${place}.`,
      pieces: true,
      why: `At least one more player is ${place}, ${any} of ${crowd.rounds} times.`,
    };
  }
  const varies = "It varies where the other four are.";
  return { line: varies, pieces: false, why: varies };
}
