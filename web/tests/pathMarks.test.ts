// Where the marks stand on the map (src/path/marks.ts): nothing may hide anything else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LARGER, hidden, hiddenFaces, layAlone, layFaces, layMarks, layNames, letterBox, type FacesInput, type MarkInput, type Site } from "../src/path/marks.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { madeUp } from "./browser/made-up.mjs";

const K = 1.28; // as the map is drawn (MapPicture.tsx)
const SITES: Site[] = [
  { letter: "A", x: 72, y: 28 },
  { letter: "B", x: 45, y: 52 },
  { letter: "C", x: 16, y: 30 },
];
const input = (over: Partial<MarkInput>): MarkInput => ({ h: 100, k: K, foot: { x: 50, y: 60 }, place: "A Lobby", others: [], sites: [], ...over });

test("a player alone: the face straight above the foot, the place under it", () => {
  const i = input({});
  const out = layMarks(i);
  assert.equal(out.label, "below");
  assert.equal(out.face.right, 0);
  assert.equal(out.face.lean, 0);
  assert.ok(out.face.up > 0 && out.face.stalk > 0 && out.face.stalk < out.face.up);
  assert.deepEqual(out.foot, { x: 50, y: 60 });
  assert.deepEqual([out.others, out.sites, hidden(i, out)], [[], [], []]);
});

test("the edges cut nothing off, however long the place's name is", () => {
  for (const [x, y] of [[50, 2], [3, 50], [97, 50], [50, 98], [3, 3], [97, 97], [97, 3], [3, 97]]) {
    for (const place of ["Mid", "A Lobby", "Defender Side Records"]) {
      const i = input({ foot: { x, y }, place, sites: SITES });
      assert.deepEqual(hidden(i, layMarks(i)), [], `${place} at ${x}, ${y}`);
    }
  }
});

test("four players on one spot stand side by side, and none of them on the player's foot", () => {
  const at = { x: 50, y: 60 };
  const i = input({ others: [at, at, at, at] });
  const out = layMarks(i);
  assert.deepEqual(hidden(i, out), []);
  assert.equal(new Set(out.others.map((p) => `${p.x} ${p.y}`)).size, 4);
  for (const p of out.others) assert.ok(Math.hypot(p.x - at.x, p.y - at.y) <= 4.2 * K + 1e-9, "a piece left its place");
});

test("a site letter where the face would be: one of the two steps aside, and the letter stays near its site", () => {
  for (const at of [{ x: 50, y: 52 }, { x: 47, y: 55 }, { x: 50, y: 60 }, { x: 54, y: 66 }]) {
    const i = input({ sites: [{ letter: "A", ...at }, { letter: "B", x: 15, y: 20 }] });
    const out = layMarks(i);
    assert.deepEqual(hidden(i, out), []);
    assert.deepEqual(out.sites[1], { letter: "B", x: 15, y: 20 });
    assert.ok(Math.hypot(out.sites[0].x - at.x, out.sites[0].y - at.y) <= 8 * K, `the letter went ${out.sites[0].x}, ${out.sites[0].y}`);
  }
});

test("a spot at the upper edge with others around it: the face hangs below the foot", () => {
  const i = input({ foot: { x: 95, y: 5 }, others: [{ x: 60, y: 97 }, { x: 68, y: 97 }, { x: 90, y: 5 }, { x: 96, y: 10 }] });
  const out = layMarks(i);
  assert.deepEqual(hidden(i, out), []);
  assert.ok(out.face.up < 0 && Math.abs(out.face.lean) > 90);
});

test("in every invented habit every mark can be seen", () => {
  let seen = 0;
  for (const { files } of madeUp()) {
    const habits: { player: { id: string }; map: string; side: string; ability: { key: string }; area: string; window: { index: number }; spot: { u: number; v: number } }[] = files["reminder_candidates.json"]?.candidates ?? [];
    for (const h of habits) {
      const mates: [number, number][] = files["match_path.json"].crowd[[h.player.id, h.map, h.side, h.ability.key, h.area, h.window.index].join("|")]?.example?.mates ?? [];
      const i = input({ foot: { x: h.spot.u * 100, y: h.spot.v * 100 }, place: h.area, others: mates.map(([u, v]) => ({ x: u * 100, y: v * 100 })), sites: SITES });
      assert.deepEqual(hidden(i, layMarks(i)), [], `${h.map} ${h.area}`);
      seen++;
    }
  }
  assert.ok(seen > 30);
});

/** A small seeded generator, so a failure can be repeated. */
function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test("in 3,000 random layouts next to nothing is hidden", () => {
  const next = numbers(20310829);
  const places = ["Mid", "A Main", "B Garage", "A Restaurant", "Attacker Spawn"];
  let bad = 0;
  for (let n = 0; n < 3000; n++) {
    const foot = { x: 4 + 92 * next(), y: 4 + 92 * next() };
    // Some stand with the player, some together elsewhere: the way teams stand when a round starts.
    const camp = { x: 5 + 90 * next(), y: 5 + 90 * next() };
    const others = Array.from({ length: 4 }, () => {
      const home = next() < 0.5 ? foot : camp;
      const near = (v: number) => Math.min(97, Math.max(5, v + 14 * (next() - 0.5)));
      return { x: near(home.x), y: near(home.y) };
    });
    const sites = SITES.slice(0, 2 + Math.floor(next() * 2)).map((s) => ({ ...s, x: 8 + 84 * next(), y: 10 + 84 * next() }));
    const i = input({ foot, place: places[Math.floor(next() * places.length)], others, sites });
    if (hidden(i, layMarks(i)).length) bad++;
  }
  assert.ok(bad <= 3, `${bad} of 3000 layouts hide something`);
});

test("the check itself notices what is hidden", () => {
  const i = input({ others: [{ x: 50, y: 51 }], sites: [{ letter: "A", x: 80, y: 80 }] });
  const face = { right: 0, up: 12, stalk: 7.4, lean: 0 };
  const say = (others: { x: number; y: number }[], sites: Site[], label: "below" | "left" | "right" = "below") => hidden(i, { foot: i.foot, face, label, others, sites });
  assert.deepEqual(say([{ x: 80, y: 30 }], [{ letter: "A", x: 80, y: 80 }]), []);
  assert.deepEqual(say([{ x: 50, y: 51 }], []), ["the face or its label over piece 1"]);
  assert.deepEqual(say([{ x: 50, y: 60.5 }], []), ["piece 1 over the foot"]);
  assert.deepEqual(say([{ x: 80, y: 30 }, { x: 80.2, y: 30.2 }], []), ["piece 1 and piece 2 on the same place"]);
  assert.deepEqual(say([], [{ letter: "A", x: 50, y: 52 }]), ["the letter A is not free"]);
  assert.deepEqual(say([], [{ letter: "A", x: 1, y: 80 }]), ["the letter A is outside the picture"]);
});

test("the names of the rooms: in the order given, none on a mark, on another name or over the edge, the player's own not twice", () => {
  const i = input({ others: [{ x: 20, y: 20 }] });
  const out = layMarks(i);
  const names = [
    { text: "B Main", x: 80, y: 85 },
    { text: "B Link", x: 80.5, y: 85.5 }, // on the one before
    { text: "A Lobby", x: 15, y: 90 }, // where the player stands
    { text: "Mid Top", ...out.foot },
    { text: "A Site", x: 20, y: 18 }, // on one of the four
    { text: "C Long", x: 99, y: 40 }, // over the edge
    { text: "B Hall", x: 80, y: 89 },
  ];
  const shown = (font: number) => layNames(i, out, names, font).map((n) => n.text);
  assert.deepEqual(shown(1.6), ["B Main", "B Hall"]);
  assert.deepEqual(shown(4), ["B Main"], "with larger letters there is room for fewer names");
});

test("in 2,000 random layouts no name of a room touches a mark or another name", () => {
  const next = numbers(5);
  const at = () => ({ x: 4 + next() * 92, y: 4 + next() * 92 });
  let shown = 0;
  for (let n = 0; n < 2000; n++) {
    const i = input({ foot: at(), others: [at(), at(), at(), at()] });
    const out = layMarks(i);
    const font = 1.4 + next();
    const names = layNames(i, out, Array.from({ length: 24 }, (_, j) => ({ text: `Room ${j}`, ...at() })), font);
    shown += names.length;
    names.forEach((a, j) => {
      const wide = a.text.length * 0.5 * font;
      assert.ok(a.x - wide / 2 >= 0 && a.x + wide / 2 <= 100 && a.y - font / 2 >= 0 && a.y + font / 2 <= 100, "over the edge");
      for (const b of names.slice(j + 1)) assert.ok(Math.abs(a.x - b.x) > (wide + b.text.length * 0.5 * font) / 2 || Math.abs(a.y - b.y) > font, "two names touch");
      for (const p of [out.foot, ...out.others]) assert.ok(Math.abs(a.x - p.x) > wide / 2 || Math.abs(a.y - p.y) > font / 2, "a name on somebody's foot");
    });
  }
  assert.ok(shown > 2000 * 8, `only ${shown} names`);
});

test("layAlone puts the face straight above the foot, returns the player box, and moves colliding site letters", () => {
  const foot = { x: 50, y: 60 };
  const out = layAlone({
    h: 100,
    k: 1,
    foot,
    sites: [
      { letter: "A", x: 50, y: 52 }, // directly on the face
      { letter: "B", x: 18, y: 25 }, // far away
    ],
  });
  assert.equal(out.face.right, 0);
  assert.equal(out.face.up, 7.7);
  assert.equal(out.face.lean, 0);
  assert.ok(Math.abs(out.face.stalk - (7.7 - 3.6)) < 1e-9);
  // Mark box: face circle [50 - 4.25, 52.3 - 4.25, 50 + 4.25, ...], bottom at foot.y + 1.3.
  assert.deepEqual(
    out.mark.map((v) => Math.round(v * 100) / 100),
    [45.75, 48.05, 54.25, 61.3],
  );
  // Site B stays put; site A moved off the face/foot box and stays inside picture bounds.
  assert.deepEqual(out.sites[1], { letter: "B", x: 18, y: 25 });
  const aBox = letterBox(out.sites[0], 1);
  const overlapMark =
    Math.max(0, Math.min(aBox[2], out.mark[2]) - Math.max(aBox[0], out.mark[0])) *
    Math.max(0, Math.min(aBox[3], out.mark[3]) - Math.max(aBox[1], out.mark[1]));
  assert.equal(overlapMark, 0, "site A still overlaps the player mark");
  assert.ok(aBox[0] >= 1 && aBox[2] <= 99 && aBox[1] >= 0 && aBox[3] <= 100);
});

// ---- several players on one map (after the match)

const everybody = (people: FacesInput["people"], over: Partial<FacesInput> = {}): FacesInput => ({ h: 100, k: K * LARGER, sites: [], people, ...over });

test("several players: alone each stands straight above the foot with the name to the right", () => {
  const i = everybody([{ foot: { x: 20, y: 40 }, name: "ash" }, { foot: { x: 60, y: 80 }, name: "Birch" }]);
  const out = layFaces(i);
  assert.deepEqual(out.people.map((p) => [p.foot, p.face.right, p.face.lean, p.label]), [[{ x: 20, y: 40 }, 0, 0, "right"], [{ x: 60, y: 80 }, 0, 0, "right"]]);
  assert.deepEqual(hiddenFaces(i, out), []);
  assert.deepEqual(layFaces(everybody([])), { people: [], sites: [] });
});

test("three players on one spot: nobody hides another, and a letter makes room", () => {
  const foot = { x: 50, y: 60 };
  const i = everybody([{ foot, name: "ash" }, { foot: { x: 51, y: 61 }, name: "Juniperberry" }, { foot: { x: 49, y: 62 }, name: "Birch" }], { sites: [{ letter: "A", x: 50, y: 55 }] });
  const out = layFaces(i);
  assert.deepEqual(hiddenFaces(i, out), []);
  assert.deepEqual(out.people.map((p) => p.foot), i.people.map((p) => p.foot));
  assert.notEqual(out.sites[0].y, 55);
});

test("near the edges names go to the side with room", () => {
  for (const [x, y] of [[3, 50], [97, 50], [50, 3], [97, 97], [3, 97], [97, 6]]) {
    for (const name of ["x", "Juniperberry"]) {
      const i = everybody([{ foot: { x, y }, name }]);
      assert.deepEqual(hiddenFaces(i, layFaces(i)), [], `${name} at ${x}, ${y}`);
    }
  }
});

test("the check for several players notices what is hidden", () => {
  const i = everybody([{ foot: { x: 40, y: 60 }, name: "ash" }, { foot: { x: 46, y: 60 }, name: "Birch" }]);
  const face = { right: 0, up: 7.7 * i.k, stalk: 5, lean: 0 };
  const say = (x: number, y = 60, sites: Site[] = []) => {
    const people = [{ foot: { x: 40, y: 60 }, face, label: "left" as const }, { foot: { x, y }, face, label: "right" as const }];
    return hiddenFaces({ ...i, people: people.map((p, n) => ({ foot: p.foot, name: i.people[n].name })) }, { people, sites });
  };
  assert.deepEqual(say(60), []);
  assert.deepEqual(say(46), ["the face of player 1 and the face of player 2", "the sign of player 1 and the face of player 2", "the sign of player 1 and the sign of player 2"]);
  assert.deepEqual(say(99), ["player 2 is cut at the edge"]);
  assert.ok(say(40, 50).includes("the face of player 1 over the foot of player 2"));
  assert.deepEqual(say(60, 60, [{ letter: "A", x: 40, y: 52 }]), ["the letter A is not free"]);
  assert.deepEqual(say(60, 60, [{ letter: "A", x: 80, y: 101 }]), ["the letter A is outside the picture"]);
});
