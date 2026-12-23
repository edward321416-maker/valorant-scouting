// After the match: what the comparison table says, and only what is true. Pure, so it can be tested; AfterMatch.tsx
// draws it. Suggested picks, bans and practice maps come from the same groups as the maps page (mapGroups, pickLine),
// so a map is in one list only. A verdict is given only when the veto record is complete and we suggested something.
import { mapGroups } from "./groups.ts";
import { pickLine, type PickPrep } from "./plan.ts";
import { vetoStatus, type VetoAction, type VetoStatus } from "./veto.ts";

export interface AfterPrep extends PickPrep {
  teams: { us: { team_id: string }; them: { team_id: string } };
}
export interface AfterOutcome {
  veto: { format?: unknown; actions: readonly VetoAction[] };
  maps: readonly { map: string }[];
}
export interface AfterRow {
  list: string;
  result: string;
  in_25pct?: boolean;
}

export interface AfterSummary {
  status: VetoStatus;
  /** Some veto step is on record. */
  vetoKnown: boolean;
  complete: boolean;
  ourPicks: string[];
  ourBans: string[];
  /** The opponent's first ban, only when the record starts from the first step (complete or partial); else null. */
  firstThemBan: string | null;
  pick: { suggested: string; verdict: string };
  bans: { suggested: string; verdict: string };
  practice: { suggested: string; happened: string; verdict: string };
  /** Maps of our ban list that Cloud9 picked, in the order they were played. */
  bannedButPicked: string[];
  habits: { heading: string; table: boolean; noChance: string | null };
}

const title = (s: string) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());
const names = (xs: readonly string[]) => xs.map(title).join(", ");

export function afterMatch(prep: AfterPrep, outcome: AfterOutcome, rows: readonly AfterRow[]): AfterSummary {
  const usId = prep.teams.us.team_id;
  const acts = outcome.veto.actions;
  const played = outcome.maps.map((m) => m.map);
  const status = vetoStatus(outcome.veto, { seriesTeamIds: [usId, prep.teams.them.team_id], playedMaps: played });
  const complete = status === "complete";
  const ourPicks = acts.filter((a) => a.team_id === usId && a.action === "pick").map((a) => a.map);
  const ourBans = acts.filter((a) => a.team_id === usId && a.action === "ban").map((a) => a.map);
  const groups = mapGroups(prep);
  const inGroup = (g: string) => groups.find((x) => x.group === g)?.maps ?? [];
  const picks = inGroup("pick");
  const bans = inGroup("ban");
  const practice = inGroup("practice");

  // Pick: our first choice and, when there is one, the map to take if it is banned (the maps page's pick line).
  const line = pickLine(prep);
  const first = picks[0] ?? line?.take ?? null;
  const second = picks[0] ? (line?.take ?? null) : null;
  const pickSuggested = picks[0] ? (second ? `${title(picks[0])}, else ${title(second)}` : title(picks[0])) : first ? `No pick map; ${title(first)} if one is needed` : "none";
  // A later map of our pick list (three or more picks) is still one of ours.
  const pickVerdict =
    !complete || !first
      ? ""
      : ourPicks.includes(first)
        ? "✓ same"
        : second && ourPicks.includes(second)
          ? "our second choice"
          : picks.slice(2).some((m) => ourPicks.includes(m))
            ? "in our picks"
            : "✗ differed";

  const inList = ourBans.filter((b) => bans.includes(b)).length;
  const banVerdict =
    !complete || bans.length === 0 || ourBans.length === 0
      ? ""
      : inList === ourBans.length
        ? "✓ in our list"
        : inList > 0
          ? `${inList} of ${ourBans.length} in our list`
          : "✗ differed";

  const practisedPlayed = practice.filter((m) => played.includes(m));
  // Without the maps played, nothing can be said about practice either.
  const practiceRow = !practice.length
    ? { suggested: "none", happened: "–", verdict: "" }
    : !played.length
      ? { suggested: names(practice), happened: "not recorded", verdict: "" }
      : {
        suggested: names(practice),
        happened: practisedPlayed.length ? `${names(practisedPlayed)} played` : "none played",
        verdict: practisedPlayed.length === practice.length ? "✓ all played" : `${practisedPlayed.length} of ${practice.length} played`,
      };

  const cands = rows.filter((r) => r.list === "candidates");
  const chance = cands.filter((r) => r.result === "appeared");
  const back = chance.filter((r) => r.in_25pct).length;
  const noChance = cands.length - chance.length;
  const why = "the map was not played, or the player was on another agent or side.";
  const habits =
    cands.length === 0
      ? { heading: "Habits: none were found before this match", table: false, noChance: null }
      : chance.length === 0
        ? { heading: `Habits: none of the ${cands.length} had a chance in this match`, table: false, noChance: "A habit has a chance when its map is played and the player is on its agent and side." }
        : {
            heading: `Habits: ${back} of ${chance.length} that had a chance came back in at least a quarter of the rounds`,
            table: true,
            noChance: noChance ? `${noChance} ${noChance === 1 ? "habit" : "habits"} had no chance: ${why}` : null,
          };

  return {
    status,
    vetoKnown: acts.length > 0,
    complete,
    ourPicks,
    ourBans,
    firstThemBan: complete || status === "partial" ? (acts.find((a) => a.action === "ban" && a.team_id !== null && a.team_id !== usId)?.map ?? null) : null,
    pick: { suggested: pickSuggested, verdict: pickVerdict },
    bans: { suggested: bans.length ? names(bans) : "none", verdict: banVerdict },
    practice: practiceRow,
    bannedButPicked: played.filter((m) => ourPicks.includes(m) && bans.includes(m)),
    habits,
  };
}
