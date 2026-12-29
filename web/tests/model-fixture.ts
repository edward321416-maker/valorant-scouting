// The 3D map models are retired from the site (plan 2026-12-28); src/path/models.ts keeps the maths and models.json stays
// unused. These tests still check that maths on the kept data, so they read the models here and not through the site's modelOf.
import { readModel, type Ground, type ModelData } from "../src/path/models.ts";
import modelsJson from "../src/path/models.json" with { type: "json" };

const data = modelsJson as Record<string, ModelData>;
const read = new Map<string, Ground>();

export const hasModel = (map: string): boolean => Object.hasOwn(data, map);

export function modelOf(map: string): Ground | null {
  if (!hasModel(map)) return null;
  if (!read.has(map)) read.set(map, readModel(data[map]));
  return read.get(map)!;
}
