// The close-up of a habit (src/path/close.ts) and its data (public/models/areas.json and close/<map>.json): on every map and
// in every window nothing hides anything else, and the player's room can always be read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import areasJson from "../public/models/areas.json" with { type: "json" };
import modelsJson from "../src/path/models.json" with { type: "json" };
import { hiddenClose, layClose, readClose, roomNames, type CloseData, type CloseInput, type CloseMap, type RoomsData, type Spot } from "../src/path/close.ts";
import { project, unproject } from "../src/path/models.ts";

const FOLDER = new URL("../public/models/close/", import.meta.url);
const ROOMS = areasJson.maps as Record<string, RoomsData>;
const NAMES = Object.keys(ROOMS);
const FILES = readdirSync(FOLDER, { recursive: true }).map(String).sort();
const DATA = new Map<string, CloseData>(NAMES.map((map) => [map, JSON.parse(readFileSync(new URL(`${map}.json`, FOLDER), "utf8"))]));
const MAPS = new Map<string, CloseMap>(NAMES.map((map) => [map, readClose(ROOMS[map], DATA.get(map)!)]));
const metresBetween = (map: CloseMap, a: Spot, b: Spot) => Math.hypot(a.u - b.u, a.v - b.v) * map.metres;

test("every map has its rooms and its floor, and a map with a picture everything that stands on it", () => {
  assert.equal(NAMES.length, 13);
  assert.deepEqual(FILES.filter((f) => f.endsWith(".json")), NAMES.map((m) => `${m}.json`).sort());
  for (const name of NAMES) {
    const map = MAPS.get(name)!;
    const data = DATA.get(name)!;
    const cells = data.floor.match(/[a-zA-Z.]\d*/g)!.reduce((sum, run) => sum + Number(run.slice(1) || 1), 0);
    assert.equal(cells, 256 * 256, `${name}: floor cells`);
    assert.ok(map.cells.length > 9_000 && map.cells.length < 32_000, `${name}: ${map.cells.length} cells with floor`);
    assert.equal(new Set(map.cells.map((c) => c.room)).size, map.names.length, `${name}: a room without floor`);
    map.names.forEach((room, i) => assert.equal(map.names[map.roomAt(map.at[i].u, map.at[i].v)], room, `${name}: the name of ${room} does not stand in it`));

    assert.equal(map.own, false, `${name}: the 3D pictures are retired, the close-up is flat`);
    assert.equal(map.tall, 1);
    // The kept files still have to agree with each other (they are unused, not deleted).
    if (!FILES.includes(`${name}.webp`)) continue;
    assert.deepEqual(data.camera, (modelsJson as Record<string, { camera: number[] }>)[name].camera, `${name}: the close-up is another picture than the whole map`);
    assert.deepEqual(Object.keys(data.letters!).sort(), map.names.filter((n) => / Site$/.test(n)).map((n) => n[0]).sort(), `${name}: letters`);
    for (const l of map.letters) assert.equal(map.names[map.roomAt(l.u, l.v)], `${l.letter} Site`, `${name}: the letter ${l.letter} is in another room`);
    assert.equal(data.names!.length, map.names.length);
    const bare = readClose(ROOMS[name], { ...data, boxes: [] }); // a box may stand on another one
    for (const [top, ...outline] of data.boxes!) {
      assert.ok(outline.length >= 6 && outline.length % 2 === 0 && outline.every((n) => n >= 0 && n <= 1024), `${name}: a box`);
      const [u, v] = [0, 1].map((i) => outline.filter((_, k) => k % 2 === i).reduce((a, b) => a + b, 0) / (outline.length / 2) / 1024);
      assert.ok(top > bare.heightAt(u, v), `${name}: a box at ${u}, ${v} is lower than its floor`);
    }
  }
});

test("the names on the whole map: the sites first, all on the picture, next to nobody's name in another room", () => {
  let far = 0;
  for (const name of NAMES) {
    const map = MAPS.get(name)!;
    const names = roomNames(map);
    assert.deepEqual(names.map((n) => n.text).sort(), [...map.names].sort());
    const sites = map.names.filter((n) => / Site$/.test(n)).length;
    assert.ok(sites >= 2 && names.slice(0, sites).every((n) => / Site$/.test(n.text)), `${name}: ${names.slice(0, 3).map((n) => n.text)}`);
    for (const n of names) {
      assert.ok(n.x > 2 && n.x < 98 && n.y > 0 && n.y < 100 * map.tall, `${name}: ${n.text} at ${n.x}, ${n.y}`);
      const room = map.names.indexOf(n.text);
      const spot = unproject(map.camera, n, map.labels[room].height, map.tall);
      if (map.roomAt(spot.u, spot.v) !== room) far++;
    }
  }
  assert.ok(far <= 2, `${far} names stand in another room`);
});

test("somebody stands on the floor, on a box, or beside a wall on the floor next to it", () => {
  // Two rooms side by side on the upper half of the map; the right one 2 m higher, with a box on it.
  const half = 256 * 128;
  const rooms: RoomsData = { metres: 128, names: ["A Main", "A Site"], at: [[0.25, 0.25], [0.75, 0.25]], runs: Array.from({ length: 256 }, () => [0, 128, 1, 128]).flat() };
  const map = readClose(rooms, { low: 1, floor: `${"a128i128".repeat(128)}.${half}`, boxes: [[4.5, 700, 100, 740, 100, 740, 140, 700, 140]] });
  assert.equal(map.heightAt(0.1, 0.1), 1);
  assert.equal(map.heightAt(0.9, 0.1), 3);
  assert.equal(map.heightAt(720 / 1024, 120 / 1024), 4.5);
  assert.equal(map.heightAt(0.9, 0.8), 3);
  assert.equal(map.heightAt(-0.2, 1.4), 1);
  assert.deepEqual([map.roomAt(0.1, 0.1), map.roomAt(0.6, 0.9), map.roomAt(1.2, 0.5)], [0, 1, -1]);
  assert.deepEqual([map.isFloor(0.1, 0.1), map.isFloor(0.1, 0.9), map.isFloor(0.1, -0.1)], [true, false, false]);
  assert.deepEqual([map.own, map.tall, map.cells.length], [false, 1, half]);
});

/** A small seeded generator, so a failure can be repeated. */
function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** The windows the close-up is shown in (path.css): beside the text on a computer, under it on a phone or a tablet. */
function windowOf(next: () => number): Pick<CloseInput, "w" | "h" | "em"> {
  const kind = next();
  const [W, H] = kind < 0.55 ? [1001 + next() * 1600, 640 + next() * 800] : [kind < 0.85 ? 320 + next() * 120 : 440 + next() * 560, 560 + next() * 700];
  const em = Math.min(26, Math.max(15, Math.min(0.0125 * W, 0.02 * H)));
  if (kind < 0.55) return { w: (W - 2 * Math.min(72, Math.max(28, 0.036 * W))) * 0.61, h: H - 9.2 * em, em };
  return { w: W - 36, h: Math.min(36 * em, Math.max(22.4 * em, 0.6 * W)), em };
}

/** A habit somewhere on the map: most rounds from one spot, the others elsewhere in the same room. */
function habitOn(map: CloseMap, next: () => number): Pick<CloseInput, "place" | "pin" | "rounds"> {
  const home = map.cells[Math.floor(next() * map.cells.length)];
  const room = map.cells.filter((c) => c.room === home.room);
  const spread = (0.5 + next() * 2) / map.metres;
  const rounds = Array.from({ length: 4 + Math.floor(next() * 28) }, (): Spot => {
    for (let i = 0; i < 20; i++) {
      const s = next() < 0.75 ? { u: home.u + (2 * next() - 1) * spread, v: home.v + (2 * next() - 1) * spread } : room[Math.floor(next() * room.length)];
      if (map.isFloor(s.u, s.v) && metresBetween(map, s, home) < 14) return { u: s.u, v: s.v };
    }
    return { u: home.u, v: home.v };
  });
  return { place: map.names[home.room], pin: { u: home.u, v: home.v }, rounds };
}

test("in 2,600 random close-ups next to nothing is hidden, and every one shows the player's room", () => {
  const next = numbers(20310829);
  let bad = 0;
  for (let n = 0; n < 2600; n++) {
    const name = NAMES[n % NAMES.length];
    const map = MAPS.get(name)!;
    const input: CloseInput = { ...windowOf(next), map, ...habitOn(map, next) };
    const out = layClose(input);
    const where = `${name} ${input.place}, ${Math.round(input.w)} x ${Math.round(input.h)}`;
    const said = hiddenClose(input, out);
    if (said.length) bad++;
    assert.ok(said.every((s) => /^(the (face|plan|line)|the name .*) over \d+ of \d+ dots$/.test(s)), `${where}: ${said.join("; ")}`);
    assert.deepEqual(out.names.filter((q) => q.own).map((q) => q.text), [input.place], where);
    assert.equal(out.dots.length, input.rounds.length);
    // Between twenty and seventy metres of the map can be seen.
    const across = metresBetween(map, out.frame[0], out.frame[1]);
    assert.ok(across > 20 && across < 80, `${where}: ${across.toFixed(1)} m across`);
  }
  assert.ok(bad <= 4, `${bad} of 2600 close-ups hide something`);
});

test("a place stands in the window where it stands on the picture", () => {
  for (const name of ["haven", "split"]) {
    const map = MAPS.get(name)!;
    const pin = map.cells[Math.floor(map.cells.length / 3)];
    const rounds = [pin, { u: pin.u + 1 / map.metres, v: pin.v }];
    const out = layClose({ w: 850, h: 640, em: 18, map, place: map.names[pin.room], pin, rounds });
    rounds.forEach((s, i) => {
      const p = project(map.camera, s.u, s.v, map.heightAt(s.u, s.v), map.tall);
      assert.ok(Math.abs(out.pic.x + (p.x / 100) * out.pic.w - out.dots[i].x) < 1e-6 && Math.abs(out.pic.y + (p.y / 100) * out.pic.w - out.dots[i].y) < 1e-6);
    });
    assert.deepEqual(out.foot, out.dots[0]);
    assert.equal(out.pic.h / out.pic.w, map.own ? 0.7 : 1);
  }
});

test("without a place for every round there is the face with the names, but no dot and no line about dots", () => {
  const map = MAPS.get("lotus")!;
  const pin = map.at[0];
  const input: CloseInput = { w: 850, h: 640, em: 18, map, place: map.names[0], pin, rounds: [] };
  const out = layClose(input);
  assert.deepEqual([out.dots, out.line], [[], null]);
  assert.deepEqual(hiddenClose(input, out), []);
  assert.ok(out.names.some((n) => n.own));
});

test("a room that is not in the table: the face stands there, only the other rooms are named", () => {
  const map = MAPS.get("bind")!;
  const input: CloseInput = { w: 354, h: 336, em: 15, map, place: "A Balcony", pin: map.at[2], rounds: [map.at[2]] };
  const out = layClose(input);
  assert.ok(out.names.length > 0 && out.names.every((n) => !n.own));
  assert.deepEqual(hiddenClose(input, out), []);
});

test("the check itself notices what is hidden", () => {
  const map = MAPS.get("lotus")!;
  const pin = map.at[3];
  const input: CloseInput = { w: 850, h: 640, em: 18, map, place: map.names[3], pin, rounds: [pin] };
  const good = layClose(input);
  assert.deepEqual(hiddenClose(input, good), []);
  const say = (over: Partial<typeof good>) => hiddenClose(input, { ...good, ...over });
  const own = good.names.find((n) => n.own)!;
  assert.deepEqual(say({ names: [] }), [`the name ${input.place} is missing`]);
  assert.deepEqual(say({ face: { ...good.face, x: good.foot.x, y: good.foot.y } }).slice(0, 1), ["the face over 1 of 1 dots"]);
  assert.ok(say({ names: [own, { ...own, text: "Mid", own: false }] }).includes(`the names ${own.text} and Mid`));
  assert.ok(say({ names: [{ ...own, x: 5 }] }).includes(`the name ${own.text} is cut at the edge`));
  assert.ok(say({ pic: { ...good.pic, x: 3 } }).includes("the picture does not fill the window"));
  assert.ok(say({ plan: [good.foot.x - 9, good.foot.y - 9, good.foot.x + 99, good.foot.y + 99] }).includes("the plan over 1 of 1 dots"));
});
