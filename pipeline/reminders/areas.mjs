import { nearestCallout } from "./aggregate.mjs";

export function nearestArea(points) {
  return (x, y) => nearestCallout(points, x, y)?.name ?? null;
}

/** Decode the row-major runs once and name positions in the minimap grid. */
export function gridArea({ names, runs }, size, toUV) {
  const cells = new Uint32Array(size * size);
  let offset = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const [name, count] = [runs[i], runs[i + 1]];
    if (!Number.isInteger(name) || typeof names[name] !== "string") {
      throw new Error(`Unknown area index ${name}`);
    }
    if (!Number.isInteger(count) || count <= 0 || offset + count > cells.length) {
      throw new Error("Area runs do not fill the grid exactly");
    }
    cells.fill(name, offset, offset + count);
    offset += count;
  }
  if (offset !== cells.length) throw new Error("Area runs do not fill the grid exactly");

  const cell = (v) => Math.min(size - 1, Math.max(0, Math.floor(v * size)));
  return (x, y) => {
    const uv = toUV(x, y);
    if (!uv || !Number.isFinite(uv[0]) || !Number.isFinite(uv[1])) return null;
    return names[cells[cell(uv[1]) * size + cell(uv[0])]];
  };
}
