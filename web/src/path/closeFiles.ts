// Optional public model files, interpreted separately from fetching them.
import { readClose, type CloseData, type CloseMap, type RoomsData } from "./close.ts";

export function readCloseFiles(map: string, areas: unknown, close: unknown): CloseMap | null {
  const maps = (areas as { maps?: Record<string, RoomsData> } | null | undefined)?.maps;
  if (!maps || !Object.hasOwn(maps, map) || !close) return null;
  try {
    return readClose(maps[map], close as CloseData);
  } catch {
    return null;
  }
}
