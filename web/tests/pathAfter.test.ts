// After the match (src/path/after.ts): what became of the habits and of the maps we advised, in the words of the screens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { mapGroups } from "../src/prep/groups.ts";
import type { Habit } from "../src/prep/habit.ts";
import { habitId } from "../src/prep/noteSync.ts";
import {
  againWords,
  afterMaps,
  chanceLine,
  hadChance,
  judge,
  lookBack,
  mapAdvice,
  noChance,
  readAfter,
  resultLine,
  type After,
  type Judged,
  type Result,
} from "../src/path/after.ts";
import { readHabits } from "../src/path/habits.ts";
import { readMatchPath } from "../src/path/matchPath.ts";
import { shortTeam } from "../src/path/names.ts";
import type { PlanGroups } from "../src/path/shelf.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUp } from "./browser/made-up.mjs";

const US = "79";
const THEM = "901";
const SERIES = "900001";

const habit = (name: string, map: string, agent = "raze", id = name): Habit => ({
  player: { id, name },
  agent,
  map,
  side: "attack",
  ability: { key: "paint-shells", slot: "E", name: "Paint Shells" },
  area: "A Main",
  window: { index: 0, label: "0-20s" },
  rounds_seen: 13,
  eligible_rounds: 29,
  rate: 13 / 29,
  games: 3,
  last_seen: "2031-08-25T21:00:00.000Z",
  kind: "own",
  league: { rate: 0.05, players: 8 },
  others: { games: 10, used: 1 },
  evidence: [],
  spot: { u: 0.4, v: 0.6 },
});
const back: Result = { is: "back", rounds: 5, of: 11 };
const not: Result = { is: "not", rounds: 1, of: 12 };
const judged = (...list: [name: string, map: string, result: Result, agent?: string][]): Judged[] => list.map(([name, map, result, agent]) => ({ habit: habit(name, map, agent), result }));

/** A map of match_outcome.json; `first`: which team is team1 there. */
const played = (map: string, us: number, them: number, first: "us" | "them" = "us") =>
  first === "us"
    ? { map, team1_id: US, team1_score: us, team2_id: THEM, team2_score: them }
    : { map, team1_id: THEM, team1_score: them, team2_id: US, team2_score: us };
const step = (map: string, action: string, team: string | null) => ({ map, action, team_id: team });
/** A complete best of three: three bans, two picks, one more ban, the last map. */
const VETO = [step("icebox", "ban", THEM), step("haven", "ban", US), step("lotus", "pick", THEM), step("pearl", "pick", US), step("ascent", "ban", THEM), step("bind", "ban", US), step("split", "decider", null)];
const outcome = (maps: unknown[], actions: unknown[] = VETO, series = SERIES) => ({ target_series_id: series, maps, veto: { format: "best-of-3", actions } });
const read = (maps: unknown[], actions?: unknown[], rows: unknown[] = []) => readAfter(outcome(maps, actions), { target: SERIES, rows }, SERIES, US, THEM);

test("readAfter: scores from Cloud9's side, picks and bans by us or them, and nothing from a file of another match", () => {
  const after = read([played("Lotus", 5, 13, "them"), played("pearl", 13, 10), played("split", 11, 13)]);
  assert.deepEqual(after?.played, [{ map: "lotus", us: 5, them: 13 }, { map: "pearl", us: 13, them: 10 }, { map: "split", us: 11, them: 13 }]);
  assert.deepEqual(after?.won, { us: 1, them: 2 });
  assert.equal(after?.record, "full");
  assert.deepEqual(after?.veto.map((v) => [v.map, v.action, v.by]), [["icebox", "ban", "them"], ["haven", "ban", "us"], ["lotus", "pick", "them"], ["pearl", "pick", "us"], ["ascent", "ban", "them"], ["bind", "ban", "us"], ["split", "decider", null]]);

  assert.equal(readAfter(outcome([played("lotus", 13, 5)]), null, "900002", US, THEM), null);
  for (const nothing of [null, undefined, "x", [], {}, outcome([]), outcome([{ map: "lotus" }]), outcome([{ ...played("lotus", 13, 5), team1_id: "1", team2_id: "2" }]), outcome([{ ...played("lotus", 13, 5), team2_id: "2" }]), outcome([{ ...played("lotus", 13, 5, "them"), team1_id: "2" }]), outcome([{ ...played("lotus", 13, 5), team1_score: "13" }])]) {
    assert.equal(readAfter(nothing, null, SERIES, US, THEM), null, JSON.stringify(nothing));
  }
});

test("readAfter: a record that stops early is a part, and one with a gap or against what was played is none", () => {
  const maps = [played("lotus", 5, 13), played("pearl", 13, 10), played("split", 11, 13)];
  const part = read(maps, VETO.slice(0, 5));
  assert.equal(part?.record, "part");
  assert.equal(part?.veto.length, 5);
  for (const actions of [[], VETO.filter((v) => v.map !== "ascent"), VETO.map((v) => (v.map === "icebox" ? step("lotus", "ban", THEM) : v)), VETO.map((v) => (v.map === "haven" ? step("haven", "ban", "5") : v))]) {
    const none = read(maps, actions);
    assert.equal(none?.record, "none");
    assert.deepEqual(none?.veto, []);
  }
  // No veto at all, or one that is not a list.
  assert.equal(readAfter({ target_series_id: SERIES, maps }, null, SERIES, US, THEM)?.record, "none");
  assert.equal(readAfter({ target_series_id: SERIES, maps, veto: { actions: "x" } }, null, SERIES, US, THEM)?.record, "none");
});

test("readAfter: the pipeline's words about a habit become one of five results", () => {
  const h = habit("ash", "lotus");
  const row = (more: object) => ({ list: "candidates", ...h, ...more });
  const result = (more: object) => read([played("lotus", 13, 5)], [], [row(more)])?.results.get(habitId(h));
  const seen = { new_rounds: 5, new_eligible: 11 };
  assert.deepEqual(result({ result: "appeared", in_25pct: true, ...seen }), back);
  assert.deepEqual(result({ result: "appeared", in_25pct: false, new_rounds: 1, new_eligible: 12 }), not);
  assert.deepEqual(result({ result: "did not appear", new_rounds: 0, new_eligible: 11 }), { is: "not", rounds: 0, of: 11 });
  assert.deepEqual(result({ result: "map not played" }), { is: "map" });
  assert.deepEqual(result({ result: "no chance (other agent or side)" }), { is: "agent" });
  assert.deepEqual(result({ result: "no chance (7 eligible rounds)" }), { is: "short" });
  // Unknown words, a count that is missing, another list, a file of another match: no result.
  assert.equal(result({ result: "perhaps" }), undefined);
  assert.equal(result({ result: "appeared", in_25pct: true, new_rounds: 5 }), undefined);
  assert.equal(result({ result: "map not played", list: "control" }), undefined);
  assert.equal(readAfter(outcome([played("lotus", 13, 5)]), { target: "900002", rows: [row({ result: "map not played" })] }, SERIES, US, THEM)?.results.size, 0);
});

test("judge: first the maps that were played, in their order, then the others; within a map as on the shelf", () => {
  const list = [habit("a", "bind"), habit("b", "pearl"), habit("c", "pearl"), habit("d", "lotus"), habit("e", "icebox"), habit("unknown", "lotus")];
  const after = { played: [{ map: "lotus", us: 5, them: 13 }, { map: "pearl", us: 13, them: 10 }], results: new Map(list.slice(0, 5).map((h) => [habitId(h), back])) } as unknown as After;
  assert.deepEqual(judge(list, after).map((x) => x.habit.player.name), ["d", "b", "c", "a", "e"]);
  assert.deepEqual(judge([], after), []);
});

test("againWords counts only the habits that had a chance, and small numbers read as words", () => {
  const map: Result = { is: "map" };
  const some = (backs: number, nots: number) => judged(...Array.from({ length: backs }, (_, i) => [`b${i}`, "lotus", back] as [string, string, Result]), ...Array.from({ length: nots }, (_, i) => [`n${i}`, "lotus", not] as [string, string, Result]), ["x", "bind", map]);
  assert.equal(againWords(some(0, 0)), "nobody had the chance.");
  assert.equal(againWords(judged(["ash", "lotus", back], ["x", "bind", map])), "ash did it again.");
  assert.equal(againWords(judged(["ash", "lotus", not])), "ash did not do it again.");
  assert.deepEqual([[0, 2], [1, 1], [2, 0]].map(([b, n]) => againWords(some(b, n))), ["neither did it again.", "one of two did it again.", "both did it again."]);
  assert.deepEqual([[0, 3], [1, 2], [5, 1], [3, 0], [13, 1], [12, 0]].map(([b, n]) => againWords(some(b, n))), [
    "none of the three did it again.",
    "one of three did it again.",
    "five of six did it again.",
    "all three did it again.",
    "13 of 14 did it again.",
    "all twelve did it again.",
  ]);
});

test("chanceLine says who had no chance and why, and what a check means only when there is one to see", () => {
  const map: Result = { is: "map" };
  const agent: Result = { is: "agent" };
  const short: Result = { is: "short" };
  assert.equal(chanceLine(judged(["ash", "lotus", back])), "A check means at least one round in four.");
  assert.equal(chanceLine(judged(["ash", "bind", map])), "Bind was not played.");
  assert.equal(chanceLine(judged(["ash", "bind", map], ["Birch", "bind", map], ["ash", "haven", map])), "Bind and Haven were not played.");
  assert.equal(chanceLine(judged(["ash", "lotus", agent, "kay/o"])), "ash did not play KAY/O on Lotus.");
  assert.equal(chanceLine(judged(["ash", "lotus", agent], ["Birch", "pearl", agent], ["ash", "pearl", agent])), "ash and Birch did not play the same agents.");
  assert.equal(chanceLine(judged(["ash", "lotus", short])), "ash had too few rounds on Lotus to tell.");
  assert.equal(chanceLine(judged(["ash", "lotus", short], ["Birch", "pearl", short])), "ash and Birch had too few rounds to tell.");
  // The words of the last column. The data does not tell another agent from a player who was not there.
  assert.deepEqual(judged(["ash", "bind", map], ["ash", "lotus", agent, "kay/o"], ["ash", "pearl", short]).map(noChance), ["not played", "not on KAY/O", "too few rounds"]);
});

test("afterMaps: only maps where somebody had a chance; without any, three maps at most and why", () => {
  const map: Result = { is: "map" };
  assert.deepEqual(
    afterMaps(judged(["ash", "lotus", back], ["Birch", "lotus", not], ["cedar", "lotus", { is: "agent" }], ["ash", "pearl", not], ["ash", "bind", map])).map((m) => [m.map, m.marks.length, m.line, m.says]),
    [["lotus", 2, "1 of 2", "Lotus from above: ash did it again, Birch did not."], ["pearl", 1, "", "Pearl from above: ash did not."]],
  );
  assert.deepEqual(
    afterMaps(judged(["ash", "lotus", { is: "agent" }], ["ash", "bind", map], ["Birch", "bind", map], ["ash", "haven", map], ["ash", "icebox", map])).map((m) => [m.map, m.marks.length, m.line, m.says]),
    [
      ["lotus", 1, "", "Lotus from above: ash, without a chance."],
      ["bind", 2, "not played", "Bind from above: ash and Birch. The map was not played."],
      ["haven", 1, "not played", "Haven from above: ash. The map was not played."],
    ],
  );
  assert.deepEqual(afterMaps([]), []);
  // Up to five maps can be played; the ones without a picture are named.
  const five = judged(["ash", "lotus", back], ["ash", "pearl", back], ["ash", "split", back], ["ash", "bind", not], ["Birch", "bind", back], ["ash", "haven", back]);
  assert.deepEqual(afterMaps(five).map((m) => m.map), ["lotus", "pearl", "split"]);
  assert.equal(chanceLine(five), "Bind and Haven are listed under “Why we say this”. A check means at least one round in four.");
  assert.equal(chanceLine(five.slice(0, 5)), "Bind is listed under “Why we say this”. A check means at least one round in four.");
});

/** As a reader sees it: the characters that keep a score in one piece are not of interest. */
const plain = (s: string) => s.replace(/\u00a0/g, " ").replace(/\u2060/g, "");
const plan = (parts: Partial<Record<PlanGroups[number]["group"], string[]>>): PlanGroups => Object.entries(parts).map(([group, maps]) => ({ group: group as PlanGroups[number]["group"], maps }));
const SAID = "Pick Lotus.";

test("mapAdvice: a map from the ban list comes first, then one to pick, then one to practice; of several the clearest", () => {
  const after = read([played("lotus", 5, 13), played("pearl", 13, 10), played("split", 11, 13)]) as After;
  const say = (groups: PlanGroups) => {
    const a = mapAdvice(groups, after, "Cloud9", "Red Foxes", SAID);
    return a && [a.title, a.map, a.score, plain(a.text)];
  };
  assert.deepEqual(say(plan({ pick: ["pearl"], practice: ["split"], ban: ["lotus"] })), ["Lotus was on the ban list.", "lotus", "5–13", "Cloud9's score on it. Pearl, the map to pick, ended 13–10. Split, the map to practice, was played."]);
  assert.deepEqual(say(plan({ pick: ["pearl", "haven"], ban: ["split", "lotus"] })), ["Lotus was on the ban list.", "lotus", "5–13", "Cloud9's score on it. Split, another one, ended 11–13. Pearl, one of the two maps to pick, ended 13–10."]);
  assert.deepEqual(say(plan({ pick: ["split", "pearl"], practice: ["bind", "haven"] })), ["Pearl was on the pick list.", "pearl", "13–10", "Cloud9's score on it. Split, another one, ended 11–13. Neither map to practice was played."]);
  assert.deepEqual(say(plan({ practice: ["pearl", "split", "lotus"] })), ["Lotus was a map to practice.", "lotus", "5–13", "Cloud9's score on it. Pearl and Split, others like it, ended 13–10 and 11–13."]);
  assert.deepEqual(say(plan({ ban: ["lotus"], practice: ["bind"] })), ["Lotus was on the ban list.", "lotus", "5–13", "Cloud9's score on it. Bind, the map to practice, was not played."]);
  assert.deepEqual(say(plan({ ban: ["lotus"], practice: ["bind", "haven", "icebox"] })), ["Lotus was on the ban list.", "lotus", "5–13", "Cloud9's score on it. None of the three maps to practice was played."]);
  assert.deepEqual(say(plan({ ban: ["lotus"], practice: ["pearl", "split", "icebox"] })), ["Lotus was on the ban list.", "lotus", "5–13", "Cloud9's score on it. Pearl and Split, two of the three maps to practice, were played."]);
  assert.deepEqual(say(plan({ pick: ["haven"], ban: ["icebox"] })), ["Nothing on our list was played.", "haven", null, "We said: Pick Lotus."]);
  // Of the whole list only a map that we usually ban was played.
  assert.deepEqual(say(plan({ pick: ["haven"], practice: ["bind"], ban: ["icebox"], our_usual_bans: ["split"] })), ["Split is one of our usual bans.", "split", "11–13", "Cloud9's score on it. Bind, the map to practice, was not played."]);
  // We advised nothing: our usual bans and the maps we could not tell about are no advice.
  assert.equal(say(plan({ our_usual_bans: ["lotus"], hold: ["pearl"] })), null);
  assert.equal(say(plan({ no_recommendation: ["lotus", "pearl"] })), null);
  // A score never breaks over two lines and never stands alone on one.
  assert.ok(mapAdvice(plan({ pick: ["pearl"], ban: ["lotus"] }), after, "Cloud9", "Red Foxes", SAID)?.text.includes("ended\u00a013–\u206010."));
});

test("mapAdvice: the whole list, with the maps that were played and are not on it", () => {
  const rows = (after: After, groups: PlanGroups) => mapAdvice(groups, after, "Cloud9", "Red Foxes", SAID)?.groups.map((g) => [g.key, ...g.rows.map((r) => `${r.map}: ${r.happened}, ${r.score}`)]);
  const groups = plan({ pick: ["ascent"], practice: ["pearl"], ban: ["lotus", "abyss"], our_usual_bans: ["haven"], hold: ["bind"] });
  assert.deepEqual(rows(read([played("lotus", 5, 13), played("pearl", 13, 10), played("split", 11, 13)]) as After, groups), [
    ["pick", "ascent: Red Foxes banned it, null"],
    ["practice", "pearl: Cloud9 picked it, 13–10"],
    ["ban", "lotus: Red Foxes picked it, 5–13", "abyss: Not played, null", "haven: Cloud9 banned it, null"],
    ["hold", "bind: Cloud9 banned it, null"],
    ["other", "split: Last map, 11–13"],
  ]);
  // Two maps were enough; and without a record of the picks and bans only what was played is known.
  assert.deepEqual(rows(read([played("lotus", 13, 5), played("pearl", 13, 10)]) as After, plan({ practice: ["split"] })), [["practice", "split: Last map, not needed, null"], ["other", "lotus: Red Foxes picked it, 13–5", "pearl: Cloud9 picked it, 13–10"]]);
  assert.deepEqual(rows(read([played("lotus", 13, 5)], []) as After, plan({ pick: ["lotus"], ban: ["bind"] })), [["pick", "lotus: Played, 13–5"], ["ban", "bind: Not played, null"]]);
});

test("resultLine says who won how many maps and what the record lacks", () => {
  const maps = [played("lotus", 5, 13), played("pearl", 13, 10), played("split", 11, 13)];
  assert.equal(resultLine(read(maps) as After, "Cloud9", "Red Foxes"), "Cloud9 1, Red Foxes 2.");
  assert.equal(resultLine(read(maps, VETO.slice(0, 5)) as After, "Cloud9", "Red Foxes"), "Cloud9 1, Red Foxes 2. Not all picks and bans are in the data.");
  assert.equal(resultLine(read(maps, []) as After, "Cloud9", "Red Foxes"), "Cloud9 1, Red Foxes 2. The picks and bans are not in the data.");
});

/** Series, the sentence about the habits, who had no chance, the maps in the picture, the sentence about the maps, its score and text. */
const SAYS: [string, string | null, string | null, string[], string | null, string | null, string | null][] = [
  ["900001", "five of six did it again.", "Ascent and Bind were not played. Juniperberry did not play Breach on Split. A check means at least one round in four.", ["lotus", "pearl 2 of 3", "split 2 of 2"], "Lotus was on the ban list.", "5–13", "Cloud9's score on it. Pearl and Split, the two maps to practice, were both played."],
  ["900002", "both did it again.", "Corrode and Bind were not played. A check means at least one round in four.", ["lotus 2 of 2"], "Lotus was on the pick list.", "13–4", "Cloud9's score on it. Sunset, the map to practice, was played."],
  ["900003", "nobody had the chance.", "flint did not play Jett on Ascent.", ["ascent"], "Ascent was a map to practice.", "13–7", "Cloud9's score on it. Split, another one, ended 10–13."],
  ["900004", "one of three did it again.", "Haven was not played. A check means at least one round in four.", ["icebox 1 of 2", "sunset"], "Icebox was on the pick list.", "13–8", "Cloud9's score on it. Sunset, another one, ended 9–13."],
  ["900005", "amber did not do it again.", "amber had too few rounds on Sunset to tell. A check means at least one round in four.", ["bind"], "Bind was a map to practice.", "4–13", "Cloud9's score on it. Sunset, another one, ended 13–10."],
  ["900006", "five of seven did it again.", "A check means at least one round in four.", ["haven 3 of 5", "corrode", "ascent"], "Haven was on the pick list.", "13–6", "Cloud9's score on it. Corrode, another one, ended 7–13."],
  ["900007", null, null, [], "Split was on the pick list.", "13–8", "Cloud9's score on it."],
  ["900009", "nobody had the chance.", "Haven and Fracture were not played.", ["haven not played", "fracture not played"], "Nothing on our list was played.", null, "We said: Pick Haven. Ban Fracture."],
];

test("the invented matches, sentence by sentence", () => {
  const seen: typeof SAYS = [];
  for (const { entry, files } of madeUp()) {
    const s = entry.series;
    const after = readAfter(files["match_outcome.json"], files["reminder_outcome.json"], s, entry.us.id, entry.them.id);
    const look = lookBack(after, files["match_prep.json"], readMatchPath(files["match_path.json"], s), readHabits(files["reminder_candidates.json"], s), entry.us.name, shortTeam(entry.them.name));
    if (!look) continue;
    const { judged: list, advice, views } = look;
    assert.deepEqual(views, [...(list.length ? ["after"] : []), ...(advice ? ["after-maps"] : [])], s);
    assert.ok(!hadChance({ is: "map" }) && list.every((x) => hadChance(x.result) === (x.result.is === "back" || x.result.is === "not")));
    seen.push([s, list.length ? againWords(list) : null, list.length ? chanceLine(list) : null, afterMaps(list).map((m) => `${m.map} ${m.line}`.trim()), advice?.title ?? null, advice?.score ?? null, advice ? plain(advice.text) : null]);
  }
  assert.deepEqual(seen, SAYS);
});

test("lookBack: a match without advice has only the habits' screen, one without results only the maps', and an unknown one none", () => {
  const { entry, files } = madeUp().find((m: { entry: { series: string } }) => m.entry.series === "900001");
  const prep = files["match_prep.json"];
  const path = readMatchPath(files["match_path.json"], entry.series);
  const habits = readHabits(files["reminder_candidates.json"], entry.series);
  const look = (p: typeof prep, rows: unknown) => lookBack(readAfter(files["match_outcome.json"], rows, entry.series, entry.us.id, entry.them.id), p, path, habits, "Cloud9", "Red Foxes")?.views;
  const unknown = { ...prep, pool: { ...prep.pool, status: "unknown" } };
  assert.equal(mapGroups(unknown)[0].group, "no_recommendation");
  assert.deepEqual(look(unknown, files["reminder_outcome.json"]), ["after"]);
  assert.deepEqual(look(prep, null), ["after-maps"]);
  assert.deepEqual(look(unknown, null), []);
  assert.equal(lookBack(null, prep, path, habits, "Cloud9", "Red Foxes"), null);
});

test("the screens for the preparation never touch how the match went", () => {
  const dir = new URL("../src/path/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && f !== "after.ts");
  const uses = (words: RegExp) => files.filter((f) => words.test(readFileSync(new URL(f, dir), "utf8"))).sort();
  // The files are read in one place; only the entry point and the After screens may know more than that the screens exist.
  assert.deepEqual(uses(/match_outcome|reminder_outcome/), ["load.ts"]);
  assert.deepEqual(uses(/from "\.\/after(\.ts)?"/).filter((f) => !/^After/.test(f) && f !== "load.ts" && f !== "main.tsx"), []);
});
