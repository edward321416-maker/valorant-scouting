import { test } from "node:test";
import assert from "node:assert/strict";
import { overlaps, placeLabels, type Mark } from "../src/prep/layout.ts";

function check(size: number, marks: Mark[], obstacles = [] as { x: number; y: number; w: number; h: number }[]) {
  const out = placeLabels(size, marks, obstacles);
  const boxes = marks.filter((m) => m.label).map((m) => ({ id: m.id, ...out[m.id] }));
  for (const b of boxes) {
    assert.equal(b.forced, false, `${b.id} had no free spot`);
    assert.ok(b.box.x >= 0 && b.box.y >= 0 && b.box.x + b.box.w <= size && b.box.y + b.box.h <= size, `${b.id} leaves the frame`);
    for (const m of marks) assert.ok(!overlaps(b.box, { x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r }), `${b.id} covers marker ${m.id}`);
    for (const o of obstacles) assert.ok(!overlaps(b.box, o), `${b.id} covers an obstacle`);
    for (const c of boxes) if (c !== b) assert.ok(!overlaps(b.box, c.box), `${b.id} covers label ${c.id}`);
  }
}

test("six labels around four close markers never cover each other, a marker or the frame", () => {
  const pts: [number, number][] = [[0.41, 0.51], [0.42, 0.49], [0.37, 0.41], [0.46, 0.43], [0.42, 0.21], [0.45, 0.85]];
  for (const size of [420, 560, 760]) {
    const marks = pts.map(([u, v], i) => ({ id: `m${i}`, x: u * size, y: v * size, r: 15, label: { w: 190, h: 24 } }));
    check(size, marks, [{ x: 0.4 * size, y: 0.3 * size, w: 20, h: 24 }]);
  }
});

test("a marker at the edge puts its label inside the frame", () => {
  check(400, [{ id: "edge", x: 396, y: 4, r: 12, label: { w: 150, h: 22 } }]);
});

test("unlabelled markers are still obstacles", () => {
  const marks: Mark[] = [
    { id: "a", x: 200, y: 200, r: 14, label: { w: 120, h: 22 } },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, x: 230 + i * 12, y: 200, r: 5, label: null })),
  ];
  check(400, marks);
});
