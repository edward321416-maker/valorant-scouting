// Invented habits and notes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { approve, reopen } from "../src/reminders/approval.ts";
import { draftFor, type HabitLike } from "../src/prep/noteSync.ts";
import { EDGE, LETTER_GAP, MIN_GAP, buildSheet, closest, leftOutWords, placeLetters, spreadPoints, type SheetPrep } from "../src/prep/sheet.ts";

const NOW = "2026-01-01T00:00:00Z";
const PLAYERS = ["OXY", "v1c", "Xeppaa", "neT", "mitch"] as const;
const side = (maps: number, rate: number | null) => ({ maps, round_rate: rate });
const pm = (map: string, cls: string, tags: string[] = [], banned = 0) => ({
  map, class: cls, tags, us: side(5, 0.55), them: side(6, 0.45), veto_this_stage: { them: { vetoes_seen: 5, banned } },
});
const PREP: SheetPrep = {
  pool: { status: "known", maps: ["bind", "lotus", "haven", "corrode", "ascent", "sunset"] },
  maps: [pm("ascent", "ban", ["us_often_bans"]), pm("bind", "pick", [], 2), pm("corrode", "ban"), pm("haven", "practice"), pm("lotus", "practice", [], 1), pm("sunset", "hold")],
  orders: {
    pick_order: [{ map: "bind" }],
    practice_order: [{ map: "lotus" }, { map: "haven" }],
    ban_order: [{ map: "corrode" }],
    our_usual_bans: [{ map: "ascent" }],
    fallback_pick: { map: "haven" },
  },
};

let k = 0;
const habit = (over: Partial<HabitLike> = {}): HabitLike => ({
  player: { id: `p${++k}`, name: "mada" }, agent: "raze", map: "lotus", side: "attack",
  ability: { key: "paint-shells", slot: "GRENADE", name: "Paint Shells" }, area: "A Main", window: { index: 4 },
  rounds_seen: 9, eligible_rounds: 20, games: 4, spot: { u: 0.25, v: 0.75 }, ...over,
});
const note = (h: HabitLike, forPlayer: string, text = `Line for ${forPlayer}`) => approve(draftFor(h, "T1", { text, forPlayer, drill: "A drill" }), "Coach", NOW);
const sheet = (habits: HabitLike[], notes: ReturnType<typeof note>[], chosen: Set<string> | null = null) =>
  buildSheet({ prep: PREP, habits, notes, teamId: "T1", players: PLAYERS, chosen });

test("map cards follow the rail: groups, order, ranks only for practice and ban, and the fallback on the pick", () => {
  const s = sheet([], []);
  assert.deepEqual(
    s.groups.map((g) => [g.group, g.cards.map((c) => `${c.map}:${c.rank ?? "-"}`)]),
    [["pick", ["bind:-"]], ["practice", ["lotus:1", "haven:2"]], ["ban", ["corrode:1"]], ["our_usual_bans", ["ascent:-"]], ["hold", ["sunset:-"]]],
  );
  assert.equal(s.groups[0].cards[0].ifBanned, "haven");
  assert.equal(s.groups[1].cards[0].ifBanned, null);
  assert.deepEqual([s.groups[0].cards[0].themBanned, s.groups[0].cards[0].themVetoes], [2, 5]);
  assert.deepEqual(s.blocks, []);
  assert.deepEqual(s.withLines, []);
});

test("two pick cards are numbered like Practice and Ban; only the first says what to take, the second pick", () => {
  const prep: SheetPrep = { ...PREP, maps: PREP.maps.map((m) => (m.map === "haven" ? { ...m, class: "pick" } : m)), orders: { ...PREP.orders, pick_order: [{ map: "bind" }, { map: "haven" }], practice_order: [{ map: "lotus" }], fallback_pick: null } };
  const s = buildSheet({ prep, habits: [], notes: [], teamId: "T1", players: PLAYERS, chosen: null });
  assert.deepEqual(s.groups[0].cards.map((c) => [c.map, c.rank, c.ifBanned]), [["bind", 1, "haven"], ["haven", 2, null]]);
  // One pick without a map to fall back on: no "If banned".
  const one = buildSheet({ prep: { ...PREP, orders: { ...PREP.orders, fallback_pick: null } }, habits: [], notes: [], teamId: "T1", players: PLAYERS, chosen: null });
  assert.equal(one.groups[0].cards[0].ifBanned, null);
});

test("only approved lines reach the sheet, and no drill", () => {
  const a = habit();
  const b = habit({ area: "B Main" });
  const s = sheet([a, b], [note(a, "OXY"), reopen(note(b, "v1c"))]);
  assert.equal(s.blocks.length, 1);
  assert.deepEqual(s.blocks[0].entries.map((e) => e.player), ["OXY"]);
  assert.ok(!("drill" in s.blocks[0].entries[0]));
});

test("a line whose habit vanished or whose numbers changed leaves the sheet", () => {
  const a = habit();
  const b = habit({ area: "B Main" });
  const c = habit({ area: "C Main" });
  const notes = [note(a, "OXY"), note(b, "OXY"), note(c, "OXY")];
  const s = sheet([a, { ...b, rounds_seen: 10 }, { ...c, games: 5 }], notes);
  assert.deepEqual(s.blocks[0].entries.map((e) => e.area), ["A Main"]);
  assert.equal(sheet([], notes).blocks.length, 0);
});

test("another team's notes never reach the sheet", () => {
  const a = habit();
  const other = approve(draftFor(a, "T2", { text: "x", forPlayer: "OXY", drill: null }), "Coach", NOW);
  assert.equal(sheet([a], [other]).blocks.length, 0);
});

test("numbers start at 1 on each map: we defend first, then the header's player order, then before the round before the timed window", () => {
  const hs = [
    habit({ map: "lotus", side: "defense", area: "d1" }),
    habit({ map: "lotus", side: "attack", area: "a-mitch" }),
    habit({ map: "lotus", side: "attack", area: "a-oxy-early", window: { index: 0 } }),
    habit({ map: "lotus", side: "attack", area: "a-oxy-setup", window: { index: 4 } }),
    habit({ map: "bind", side: "defense", area: "bind" }),
  ];
  const s = sheet(hs, [note(hs[0], "OXY"), note(hs[1], "mitch"), note(hs[2], "OXY"), note(hs[3], "OXY"), note(hs[4], "neT")]);
  // Bind is the pick, so it comes before Lotus (practice 1).
  assert.deepEqual(s.withLines, ["bind", "lotus"]);
  assert.deepEqual(s.blocks.map((b) => b.map), ["bind", "lotus"]);
  assert.deepEqual(s.blocks[0].entries.map((e) => [e.n, e.area]), [[1, "bind"]]);
  assert.deepEqual(
    s.blocks[1].entries.map((e) => [e.n, e.area]),
    [[1, "a-oxy-setup"], [2, "a-oxy-early"], [3, "a-mitch"], [4, "d1"]],
  );
  assert.deepEqual(s.blocks[1].points.map((p) => p.n), [1, 2, 3, 4]);
});

test("the map choice keeps only chosen maps, and the choice list still names every map with lines", () => {
  const a = habit({ map: "lotus" });
  const b = habit({ map: "haven" });
  const s = sheet([a, b], [note(a, "OXY"), note(b, "OXY")], new Set(["haven"]));
  assert.deepEqual(s.withLines, ["lotus", "haven"]);
  assert.deepEqual(s.blocks.map((x) => x.map), ["haven"]);
  assert.equal(sheet([a, b], [note(a, "OXY"), note(b, "OXY")], new Set()).blocks.length, 0);
});

test("a map with no lines has no block", () => {
  const a = habit({ map: "lotus" });
  const s = sheet([a, habit({ map: "bind" })], [note(a, "OXY")]);
  assert.deepEqual(s.blocks.map((b) => b.map), ["lotus"]);
});

test("an entry carries the habit's own numbers and words", () => {
  const a = habit({ rounds_seen: 15, eligible_rounds: 34, area: "B Site", window: { index: 0 } });
  const e = sheet([a], [note(a, "mitch", "Attacking B: clear it first.")]).blocks[0].entries[0];
  assert.deepEqual(
    { player: e.player, text: e.text, opp: e.opponentPlayer, agent: e.agent, ability: e.ability, area: e.area, r: e.rounds, of: e.eligible, w: e.windowIndex },
    { player: "mitch", text: "Attacking B: clear it first.", opp: "mada", agent: "raze", ability: "Paint Shells", area: "B Site", r: 15, of: 34, w: 0 },
  );
});

test("points that would cover each other are moved apart, near points that are far enough stay put", () => {
  const far = [{ u: 0.2, v: 0.2 }, { u: 0.8, v: 0.8 }];
  assert.deepEqual(spreadPoints(far), far);
  const near = [{ u: 0.374, v: 0.409 }, { u: 0.414, v: 0.513 }, { u: 0.4, v: 0.45 }];
  const out = spreadPoints(near);
  assert.ok(closest(out) >= MIN_GAP - 1e-6, `closest ${closest(out)}`);
  for (const [i, p] of out.entries()) assert.ok(Math.hypot(p.u - near[i].u, p.v - near[i].v) < 0.15);
});

test("many points on one spot or in a corner are all readable and stay inside the frame", () => {
  for (const at of [{ u: 0.5, v: 0.5 }, { u: 0.01, v: 0.99 }]) {
    const out = spreadPoints(Array.from({ length: 15 }, () => ({ ...at })));
    assert.ok(closest(out) >= MIN_GAP - 1e-6, `closest ${closest(out)} at ${JSON.stringify(at)}`);
    for (const p of out) assert.ok(p.u >= EDGE && p.u <= 1 - EDGE && p.v >= EDGE && p.v <= 1 - EDGE);
  }
});

test("a point keeps where the player really stood next to where its number is drawn", () => {
  const a = habit({ spot: { u: 0.4, v: 0.4 } });
  const b = habit({ spot: { u: 0.41, v: 0.41 }, area: "B" });
  const s = sheet([a, b], [note(a, "OXY"), note(b, "OXY")]);
  const [p, q] = s.blocks[0].points;
  assert.deepEqual([p.at, q.at], [{ u: 0.4, v: 0.4 }, { u: 0.41, v: 0.41 }]);
  assert.ok(Math.hypot(p.u - q.u, p.v - q.v) >= MIN_GAP - 1e-6);
});

test("a site letter a number would cover moves aside; one nothing covers stays put", () => {
  const sites = [{ letter: "A", u: 0.2, v: 0.2 }, { letter: "B", u: 0.4, v: 0.45 }, { letter: "C", u: 0.45, v: 0.8 }];
  const numbers = [{ u: 0.4, v: 0.43 }, { u: 0.41, v: 0.5 }, { u: 0.46, v: 0.81 }];
  const out = placeLetters(sites, numbers);
  assert.deepEqual(out[0], sites[0]);
  for (const s of out) for (const n of numbers) assert.ok(Math.hypot(s.u - n.u, s.v - n.v) >= LETTER_GAP - 1e-9, `${s.letter} covered`);
  assert.deepEqual(out.map((s) => s.letter), ["A", "B", "C"]);
  for (const [i, s] of out.entries()) assert.ok(Math.hypot(s.u - sites[i].u, s.v - sites[i].v) < 0.3);
});

test("live approved lines that cannot go on the sheet are listed, with why; unticked maps and drafts are not", () => {
  const ok = habit({ map: "lotus" });
  const outside = habit({ map: "fracture" });
  const stranger = habit({ map: "haven" });
  const changed = habit({ map: "bind" });
  const draft = habit({ map: "lotus", area: "draft" });
  const notes = [note(ok, "OXY"), note(outside, "Xeppaa"), note(stranger, "Zekken"), note(changed, "neT"), reopen(note(draft, "OXY"))];
  const s = sheet([ok, outside, stranger, { ...changed, rounds_seen: 99 }, draft], notes, new Set());
  assert.equal(s.blocks.length, 0); // nothing ticked: the coach's choice, not left out
  assert.deepEqual(
    s.leftOut.map((x) => [x.player, x.map, x.why]).sort(),
    [["Xeppaa", "fracture", "map"], ["Zekken", "haven", "player"], ["neT", "bind", "habit"]],
  );
  assert.deepEqual(sheet([ok], [note(ok, "OXY")]).leftOut, []);
});

test("the notice about left-out lines names player, map and why, and is null when none", () => {
  const cap = (m: string) => m[0].toUpperCase() + m.slice(1);
  assert.equal(leftOutWords([], cap), null);
  assert.equal(
    leftOutWords([{ id: "a", player: "Xeppaa", map: "fracture", why: "map" }], cap),
    "1 approved line is not on this sheet: Xeppaa on Fracture, a map outside this match's pool.",
  );
  assert.equal(
    leftOutWords([{ id: "a", player: "Zekken", map: "haven", why: "player" }, { id: "b", player: "neT", map: "bind", why: "habit" }], cap),
    "2 approved lines are not on this sheet: Zekken on Haven, a player not in the lineup; neT on Bind, a habit no longer on this page.",
  );
});
