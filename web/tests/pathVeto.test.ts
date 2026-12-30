import { test } from "node:test";
import assert from "node:assert/strict";
import { adviceOf, groupsOf, isUsualBan, seenOn, vetoCounts, titleOf, type VetoPrep } from "../src/path/veto.ts";
import { gamesOn, percentOf, recordOf, shareOf, todayOn, wordOf, type RecordGame, type RecordSide, type Word } from "../src/path/record.ts";
import { syntheticRecord } from "./record-fixture.ts";

// Everything synthetic: invented maps, teams and games.
const v = (seen: number, picked: number, banned: number) => ({ vetoes_seen: seen, picked, banned });
const prepOf = (rows: Record<string, [number, number, number]>, pool = "known"): VetoPrep => ({
  pool: { status: pool },
  maps: Object.entries(rows).map(([map, [seen, p, b]]) => ({ map, veto_this_stage: { us: v(6, 0, 0), them: v(seen, p, b) } })),
});

test("groups: more picks than bans, more bans than picks, equal; most touched first; ties keep the file order", () => {
  const prep = prepOf({ a: [6, 1, 3], b: [6, 3, 0], c: [6, 2, 0], d: [6, 2, 2], e: [6, 0, 0], f: [6, 0, 4], g: [6, 3, 0] });
  assert.deepEqual(groupsOf(prep), [
    { key: "pick", title: "They pick", maps: ["b", "g", "c"] }, // 3 picks (file order b, g), then 2
    { key: "open", title: "Left open", maps: ["e", "d"] }, // least touched first
    { key: "ban", title: "They ban", maps: ["f", "a"] },
  ]);
});

test("groups: an empty group is not drawn; unknown pool is one group; no veto is one group", () => {
  assert.deepEqual(groupsOf(prepOf({ a: [6, 2, 0], b: [6, 1, 0] })).map((g) => g.key), ["pick"]);
  assert.deepEqual(groupsOf(prepOf({ a: [6, 2, 0], b: [6, 0, 1] }, "unknown")), [{ key: "played", title: "Played this season", maps: ["a", "b"] }]);
  assert.deepEqual(groupsOf(prepOf({ a: [0, 0, 0], b: [0, 0, 0] })), [{ key: "none", title: "No veto data", maps: ["a", "b"] }]);
  assert.deepEqual(groupsOf(prepOf({})), []);
});

test("numeric counts distinguish observations from no sample", () => {
  const prep = prepOf({ a: [5, 2, 1], b: [6, 0, 0], c: [0, 0, 0] });
  assert.deepEqual(vetoCounts(prep, "a"), v(5, 2, 1));
  assert.deepEqual(vetoCounts(prep, "b"), v(6, 0, 0));
  assert.equal(vetoCounts(prep, "c"), null);
  assert.equal(vetoCounts(prep, "unknown"), null);
  assert.deepEqual(groupsOf(prep).map((g) => g.key), ["pick", "open", "none"]);
});

const T = "Red Foxes";
test("title: a habit of picks and bans", () => {
  const prep = prepOf({ corrode: [6, 3, 0], lotus: [6, 2, 1], haven: [6, 1, 1], sunset: [6, 0, 4], ascent: [6, 0, 2], bind: [6, 1, 4] });
  assert.equal(titleOf(prep, T), "Red Foxes pick Corrode and Lotus. They ban Sunset and Bind.");
});
test("title: only picks, only bans, neither", () => {
  assert.equal(titleOf(prepOf({ bind: [6, 2, 0], x: [6, 0, 0] }), T), "Red Foxes pick Bind.");
  assert.equal(titleOf(prepOf({ ascent: [6, 0, 4], lotus: [6, 0, 5] }), T), "Red Foxes ban Lotus and Ascent.");
  assert.equal(titleOf(prepOf({ a: [6, 1, 1], b: [6, 0, 2] }), T), "Red Foxes have no usual pick or ban.");
  assert.equal(titleOf(prepOf({ a: [6, 1, 4] }), T), "Red Foxes ban A.");
});
test("title: three named at most; a map banned in exactly half is not a usual ban", () => {
  const prep = prepOf({ a: [8, 0, 5], b: [8, 0, 6], c: [8, 0, 7], d: [8, 0, 8], e: [8, 0, 4] });
  assert.equal(titleOf(prep, T), "Red Foxes ban D, C and B.");
});
test("title: one or two vetoes seen is a report in the past tense", () => {
  assert.equal(titleOf(prepOf({ lotus: [2, 1, 0], corrode: [2, 0, 2], haven: [2, 0, 2] }), T), "Red Foxes picked Lotus. They banned Corrode and Haven.");
  assert.equal(titleOf(prepOf({ lotus: [1, 1, 0], b: [1, 0, 0] }), T), "Red Foxes picked Lotus.");
  assert.equal(titleOf(prepOf({ a: [2, 0, 1], b: [2, 0, 0] }), T), "Red Foxes have no usual pick or ban.");
});
test("title: unknown pool and no veto yet say so", () => {
  assert.equal(titleOf(prepOf({ a: [6, 1, 1] }, "unknown"), T), "We don't know this stage's maps yet.");
  assert.equal(titleOf(prepOf({ a: [0, 0, 0] }), T), "Red Foxes have no recorded veto this stage.");
});

test("per-map denominators: each map is read against its own vetoes seen, not against the stage's largest", () => {
  // a: banned 2 of its 3 seen; b: banned 2 of its 6 seen. With the stage's largest (6) a would not count as a usual ban.
  const prep = prepOf({ a: [3, 0, 2], b: [6, 0, 2], c: [6, 0, 0] });
  assert.equal(seenOn(prep, "a"), 3);
  assert.equal(seenOn(prep, "b"), 6);
  assert.equal(titleOf(prep, T), "Red Foxes ban A.", "a ban of 2 of 3 counts, 2 of 6 does not");
  assert.deepEqual(vetoCounts(prep, "a"), v(3, 0, 2));
  assert.deepEqual(vetoCounts(prep, "b"), v(6, 0, 2));
  assert.equal(vetoCounts(prepOf({ x: [1, 2, 1] }), "x"), null);
  // negative control: the old reading (everything against the stage's largest count) would not have named A
  const largest = 6;
  assert.equal(2 * 2 > largest, false);
});

test("no counts and no veto words for a pool we do not know, also when the file has counts", () => {
  const prep = prepOf({ a: [6, 2, 1], b: [0, 0, 0] }, "unknown");
  assert.deepEqual(vetoCounts(prep, "a"), null);
  assert.deepEqual(vetoCounts(prep, "b"), null);
  assert.equal(titleOf(prep, T), "We don't know this stage's maps yet.");
});

test("picks are named with 'and': one pick does not rule another out", () => {
  const prep = prepOf({ corrode: [6, 3, 0], lotus: [6, 2, 0], bind: [6, 0, 0] });
  assert.ok(!/ or /.test(titleOf(prep, T)), titleOf(prep, T));
  assert.equal(titleOf(prep, T), "Red Foxes pick Corrode and Lotus.");
});

test("a usual ban: at least 3 vetoes seen and a third of them or more", () => {
  assert.equal(isUsualBan(v(3, 0, 1)), true);
  assert.equal(isUsualBan(v(2, 0, 2)), false); // two vetoes are not a habit
  assert.equal(isUsualBan(v(7, 0, 2)), false);
  assert.equal(isUsualBan(v(6, 0, 2)), true);
});

// ---- records
const player = (i: number) => ({ id: `p${i}`, name: `P${i}` });
const five = (...ids: number[]) => ids.map(player);
const NOW = five(1, 2, 3, 4, 5);
const game = (map: string, won: boolean, score: [number, number], f = NOW, over: Partial<RecordGame> = {}): RecordGame => ({
  series_id: "1", game_number: 1, date: "d", map, opponent: { id: "9", name: "Rival" }, five: f, score, won, ...over,
});
const side = (games: RecordGame[], over: Partial<RecordSide> = {}): RecordSide => ({ team_id: "t", left_out: {}, lineup: { date: null, players: NOW }, games, ...over });

test("percent: whole, halves up, in integers", () => {
  assert.equal(percentOf(5, 8), 63);
  assert.equal(percentOf(1, 8), 13); // 12.5
  assert.equal(percentOf(3, 8), 38); // 37.5
  assert.equal(percentOf(1, 3), 33);
  assert.equal(percentOf(2, 3), 67);
  assert.equal(percentOf(13, 26), 50);
  assert.equal(shareOf([]), null);
  assert.deepEqual(shareOf([game("a", true, [13, 5]), game("a", false, [12, 14])]), { pct: 50, games: 2, won: 1 });
});

test("today: only games whose five are exactly the latest line-up; no line-up, no today", () => {
  const other = five(1, 2, 3, 4, 6);
  const s = side([game("a", true, [13, 1]), game("a", true, [13, 2], other), game("b", true, [13, 3])]);
  assert.equal(gamesOn(s, "a").length, 2);
  assert.equal(todayOn(s, "a").length, 1);
  assert.equal(todayOn({ ...s, lineup: null }, "a").length, 0);
  assert.equal(todayOn(side([game("a", true, [13, 1], [...NOW].reverse())]), "a").length, 1); // order does not matter
});

// A side with `n` games of today's players on "a" scoring `own`-`opp`.
const tg = (n: number, own: number, opp: number) => Array.from({ length: n }, () => game("a", true, [own, opp]));
const w = (u: RecordSide, t: RecordSide): Word => wordOf(u, t, "a");

test("word: neither / we don't / they don't play it look at all games, not only today's", () => {
  assert.equal(w(side([]), side([])).text, "Neither plays it");
  assert.equal(w(side([]), side([game("a", true, [13, 1])])).text, "We don't play it");
  assert.equal(w(side([game("a", true, [13, 1])]), side([])).text, "They don't play it");
  // A game of other players is a game: it is "Too few games", not "doesn't play it".
  assert.equal(w(side([game("a", true, [13, 1], five(6, 7, 8, 9, 10))]), side(tg(3, 13, 5))).text, "Too few games");
});
test("word: fewer than 2 games of today's players on either side", () => {
  assert.deepEqual([w(side(tg(1, 13, 5)), side(tg(3, 13, 5))).text, w(side(tg(3, 13, 5)), side(tg(1, 13, 5))).kind], ["Too few games", "few"]);
});
test("word: 5 points apart exactly counts, 4 does not; the percentages on the screen are compared", () => {
  const team = (wins: number, games: number) => side(Array.from({ length: games }, (_, i) =>
    i < wins ? game("a", true, [13, 5]) : game("a", false, [8, 13])));
  assert.equal(w(team(11, 20), team(10, 20)).text, "We win more");
  assert.equal(w(team(10, 20), team(11, 20)).text, "They win more");
  assert.equal(w(team(27, 50), team(10, 20)).text, "Even");
  assert.equal(w(team(5, 8), team(23, 40)).us!.pct, 63);
  assert.equal(w(team(5, 8), team(23, 40)).them!.pct, 58);
  const sample = team(2, 3);
  const losses = team(0, 2);
  sample.games.push(game("a", false, [5, 13], five(1, 2, 3, 4, 6)), game("b", false, [8, 13]));
  sample.left_out.a = 1;
  assert.deepEqual(w(sample, losses).us, { pct: 67, games: 3, won: 2 });
  assert.deepEqual(w(losses, sample).them, { pct: 67, games: 3, won: 2 });
  assert.deepEqual(w(losses, sample).us, { pct: 0, games: 2, won: 0 });
  assert.equal(w(sample, losses).them!.pct, 0);
});

test("record of a map: every headline of 6.6", () => {
  const R = (g: RecordGame[], ex: Partial<RecordSide> = {}) => recordOf(side(g, ex), "a", T);
  assert.equal(R([]).headline, "Red Foxes have not played A this season");
  assert.equal(R([game("a", true, [13, 1], five(6, 7, 8, 9, 10))]).headline, "Red Foxes have not played A with today's players");
  assert.equal(R(tg(1, 13, 5)).headline, "Red Foxes won their only game on A");
  assert.equal(R([game("a", false, [5, 13])]).headline, "Red Foxes lost their only game on A");
  assert.equal(R(tg(2, 13, 5)).headline, "Red Foxes won both on A");
  assert.equal(R([game("a", false, [5, 13]), game("a", false, [5, 13])]).headline, "Red Foxes lost both on A");
  assert.equal(R(tg(4, 13, 5)).headline, "Red Foxes won all 4 on A");
  assert.equal(R([...tg(2, 13, 5), game("a", false, [5, 13])]).headline, "Red Foxes won 2 of 3 on A");
  assert.equal(R([game("a", true, [13, 5]), game("a", false, [5, 13])]).headline, "Red Foxes won 1 of 2 on A");
});
test("record of a map: the lines under it and the layout", () => {
  const other = five(6, 7, 8, 9, 10);
  const r = recordOf(side([...tg(3, 13, 5), game("a", true, [13, 1], other), game("a", false, [1, 13], other), game("a", false, [1, 13], other)], { left_out: { a: 2 } }), "a", T);
  assert.equal(r.withNow, "With the players they have now");
  assert.equal(r.withOthers, "With other players: 1 of 3.");
  assert.equal(r.unread, "2 more games: line-up not known.");
  assert.equal(r.games.length, 3);
  assert.equal(r.columns, 1);
  const none = recordOf(side([game("a", true, [13, 1], other), game("a", false, [1, 13], other)], { left_out: { a: 1 } }), "a", T);
  assert.equal(none.withNow, null);
  assert.equal(none.withOthers, "With other players they won 1 of 2.");
  assert.equal(none.unread, "One more game: line-up not known.");
  for (const [n, cols] of [[3, 1], [4, 2], [6, 2], [7, 3]] as const) assert.equal(recordOf(side(tg(n, 13, 5)), "a", T).columns, cols);
});
test("a game of 40 rounds and a team name of 27 letters need no special case", () => {
  const long = "Extraordinarily Long Names";
  const r = recordOf(side([game("a", true, [21, 19])]), "a", long);
  assert.equal(r.headline, `${long} won their only game on A`);
  assert.equal(shareOf(r.games)!.games, 1);
  assert.equal(r.games[0]!.score[0] + r.games[0]!.score[1], 40);
});

// ---- advice
const words = (rows: Record<string, [Word["kind"], number, number]>): Map<string, Word> =>
  new Map(Object.entries(rows).map(([m, [kind, a, b]]) => [m, { text: kind, kind, us: { pct: a, games: 3, won: 0 }, them: { pct: b, games: 3, won: 0 } }]));

test("advice: pick, ban, caps of two, and the four sentence shapes", () => {
  const prep = prepOf({ bind: [6, 0, 0], haven: [6, 0, 0], ascent: [6, 0, 0], corrode: [6, 2, 0], lotus: [6, 3, 0], icebox: [6, 1, 0] });
  const ws = words({ bind: ["us", 60, 50], haven: ["us", 70, 50], ascent: ["us", 90, 50], corrode: ["them", 40, 60], lotus: ["them", 40, 55], icebox: ["them", 30, 70] });
  assert.equal(adviceOf(prep, ws).text, "For us: pick Ascent or Haven, ban Lotus and Corrode."); // larger lead first; most picked ban first
  assert.equal(adviceOf(prep, words({ bind: ["us", 60, 50], lotus: ["even", 50, 50] })).text, "For us: pick Bind.");
  assert.equal(adviceOf(prep, words({ lotus: ["them", 40, 60], icebox: ["them", 40, 55] })).text, "For us: no clear pick, ban Lotus and Icebox.");
  assert.equal(adviceOf(prep, words({ lotus: ["even", 50, 50] })).text, "For us: no clear pick.");
  assert.equal(adviceOf(prepOf({ a: [6, 1, 1] }, "unknown"), new Map()).text, "These are the maps the two teams have played this season.");
});
test("advice: our own usual ban is never a pick; a pick they also ban comes last", () => {
  const prep: VetoPrep = {
    pool: { status: "known" },
    maps: [
      { map: "bind", veto_this_stage: { us: v(6, 0, 3), them: v(6, 0, 0) } }, // our usual ban
      { map: "haven", veto_this_stage: { us: v(6, 0, 0), them: v(6, 0, 4) } }, // theirs
      { map: "split", veto_this_stage: { us: v(2, 0, 2), them: v(6, 0, 0) } }, // 2 vetoes: not a habit
    ],
  };
  const ws = words({ bind: ["us", 90, 50], haven: ["us", 80, 50], split: ["us", 60, 50] });
  assert.deepEqual(adviceOf(prep, ws).pick, ["split", "haven"]);
});

test("the pure functions work on a synthetic record from the fixture", () => {
  const prep = { as_of: { target_series_id: "1", cutoff_utc: "c" }, teams: { us: { team_id: "1" }, them: { team_id: "2" } }, maps: [{ map: "ascent" }] };
  const rec = syntheticRecord(prep as never);
  assert.equal(wordOf(rec.us, rec.them, "ascent").kind, "few"); // one game each
  assert.equal(recordOf(rec.them, "ascent", "Synthetic").headline, "Synthetic won their only known game on Ascent");
});

// ---- excluded-only, absent and real zero are three different things; "did not play" is said only of a real zero

test("a map with games left out and none listed is unknown, never 'did not play'; a real zero says it; both sides are told apart", () => {
  const known = side([game("bind", true, [13, 5])]); // a real zero on ascent: none listed, none left out
  const excludedOnly = side([game("bind", true, [13, 5])], { left_out: { ascent: 2 } });
  assert.equal(recordOf(known, "ascent", T).headline, "Red Foxes have not played Ascent this season");
  assert.equal(recordOf(excludedOnly, "ascent", T).headline, "Red Foxes: 2 games on Ascent cannot be read");
  assert.equal(recordOf(side([], { left_out: { ascent: 1 } }), "ascent", T).headline, "Red Foxes: one game on Ascent cannot be read");
  assert.equal(recordOf(excludedOnly, "ascent", T).unread, null, "the headline already says it: no second line");
  assert.equal(wordOf(known, known, "ascent").text, "Neither plays it", "both verified zero");
  assert.equal(wordOf(known, side([game("ascent", true, [13, 5])]), "ascent").text, "We don't play it", "our verified zero");
  assert.equal(wordOf(excludedOnly, known, "ascent").text, "Too few games", "ours unknown: not 'We don't play it'");
  assert.equal(wordOf(known, excludedOnly, "ascent").text, "Too few games", "theirs unknown: not 'They don't play it'");
  assert.equal(wordOf(excludedOnly, excludedOnly, "ascent").text, "Too few games", "both unknown: not 'Neither plays it'");
  // the other maps of an excluded-only side are not touched
  assert.equal(recordOf(excludedOnly, "bind", T).headline, "Red Foxes won their only game on Bind");
});

test("games left out on a map with listed games: 'only' and 'none' become 'only known' and 'no known'", () => {
  const withOne = side([game("ascent", true, [13, 5])], { left_out: { ascent: 1 } });
  assert.equal(recordOf(withOne, "ascent", T).headline, "Red Foxes won their only known game on Ascent");
  assert.equal(recordOf(withOne, "ascent", T).unread, "One more game: line-up not known.");
  const others = side([game("ascent", true, [13, 5], five(6, 7, 8, 9, 10))], { left_out: { ascent: 2 } });
  assert.equal(recordOf(others, "ascent", T).headline, "Red Foxes have no known game on Ascent with today's players");
  const clean = side([game("ascent", true, [13, 5], five(6, 7, 8, 9, 10))]);
  assert.equal(recordOf(clean, "ascent", T).headline, "Red Foxes have not played Ascent with today's players", "verified: all games are listed");
});
