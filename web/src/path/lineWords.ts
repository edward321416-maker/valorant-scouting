// Sentences about the lines a coach writes for the players: on a habit's screen, on the sheet and on a player's page.
// Pure, so they can be tested. The words of an ability come from abilities.ts.
import { dayOf } from "../matchLink.ts";
import { MAX_LINE } from "../prep/link.ts";
import { abilityName } from "../prep/names.ts";
import { MAX_PER_PLAYER_MAP, type PlayerReminder } from "../reminders/approval.ts";
import { doesWhat, whatThing } from "./abilities.ts";
import { mapName, shortTeam } from "./names.ts";

const SETUP = 4; // the window before the round
const WHEN = ["first 20 seconds", "20 to 40 seconds in", "40 to 60 seconds in", "after a minute", "before the round"];
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const countWord = (n: number): string => COUNT[n] ?? String(n);

/** What a line is about, as far as the sentences need it. A link made long ago may know neither the agent nor the place. */
export type About = Pick<PlayerReminder, "map" | "side" | "opponentPlayer" | "agent" | "ability" | "area" | "windowIndex">;

// ---- on the sheet and on a player's page

/** "Lotus, Birch's flash" */
export const aboutLine = (r: About): string => `${mapName(r.map)}, ${r.opponentPlayer}'s ${whatThing(r.agent ?? "", abilityName(r.ability), r.windowIndex === SETUP)}`;

/** "Lotus, MOON attack, first 20 seconds" */
export const whereLine = (r: About, them: string): string =>
  `${mapName(r.map)}, ${shortTeam(them)} ${r.side === "attack" ? "attack" : "defend"}${r.windowIndex === null ? "" : `, ${WHEN[r.windowIndex]}`}`;

/** "Birch flashes from C Lobby" */
export const whatLine = (r: About): string => `${r.opponentPlayer} ${doesWhat(r.agent ?? "", abilityName(r.ability), r.windowIndex === SETUP)}${r.area ? ` from ${r.area}` : ""}`;

/** "OXY, three things to do" */
export const toDo = (player: string, n: number): string => (n === 0 ? `${player}, nothing to do yet` : `${player}, ${countWord(n)} ${n === 1 ? "thing" : "things"} to do`);

/** The match in a player's link: "Cloud9 vs MOON · Aug 29". */
export const matchLabel = (us: string, them: string, iso: string): string => `${shortTeam(us)} vs ${shortTeam(them)} · ${dayOf(iso)}`;

/** "From your coach, for MOON on Aug 29"; a link made before the label had a day: "From your coach, for MOON". */
export function fromCoach(opponent: string, match: string): string {
  const [, month, day] = / · ([A-Z][a-z]{2}) (\d{1,2})$/.exec(match) ?? [];
  return `From your coach, for ${shortTeam(opponent)}${day ? ` on ${month}\u00a0${day}` : ""}`;
}

// ---- while the coach writes

/** One line of text, however it was typed or pasted: no line breaks, no spaces around it, never longer than a link takes. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_LINE).trim();

/** Why the line cannot go on the sheet yet, or null. `there`: the player's lines on this map, without this one. */
export function problemWith(player: string | null, text: string, there: number, map: string): string | null {
  if (!player) return "Choose a player first.";
  if (!oneLine(text)) return "Write what they should do.";
  if (there >= MAX_PER_PLAYER_MAP) return `${player} already has ${countWord(MAX_PER_PLAYER_MAP)} lines on ${mapName(map)}. Change one of those first.`;
  return null;
}

/** Why a line is off the sheet although the coach did not take it off: what it rests on is no longer what it was. */
export type Doubt = "numbers" | "video";
export const doubtWords = (d: Doubt): string => `Not on the sheet: ${d === "numbers" ? "the numbers" : "the video"} changed since you wrote it.`;

// ---- notices on the sheet

/** "2 lines are off the sheet until you check them:", before a link to each. */
export const doubtsLine = (n: number): string => (n === 1 ? "One line is off the sheet until you check it:" : `${n} lines are off the sheet until you check them:`);

/** "One saved line is about a habit that is no longer here, so it is not sent." */
export const goneLine = (n: number): string =>
  n === 1 ? "One saved line is about a habit that is no longer here, so it is not sent." : `${n} saved lines are about habits that are no longer here, so they are not sent.`;

export const NOT_SAVED = "This browser does not save your lines: they are gone after a reload.";

/** Saved lines that could not be read. `broken`: none of them could. Null when all could. */
export const unreadLine = (n: number, broken: boolean): string | null =>
  broken ? "Your saved lines could not be read." : n === 0 ? null : n === 1 ? "One saved line could not be read." : `${n} saved lines could not be read.`;

/** A link that may not fit into one Discord message. */
export const longLink = (chars: number): string => `This link has ${chars.toLocaleString("en-US")} characters, so it may not fit into one Discord message.`;
