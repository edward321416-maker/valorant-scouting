// Address parsing, formatting and settling for Our scrims screens under ?scrims=...
import { isOwnScrimId, isScrimMap, type ScrimMap } from "./model.ts";

export type ScrimPlace =
  | { readonly view: "maps" }
  | { readonly view: "map"; readonly map: ScrimMap }
  | { readonly view: "all" }
  | { readonly view: "add"; readonly map: ScrimMap | null }
  | { readonly view: "edit"; readonly id: string }
  | { readonly view: "five"; readonly map: ScrimMap };

export function readScrimPlace(q: URLSearchParams): ScrimPlace | null {
  const raw = q.get("scrims");
  if (raw === null) return null;
  const view = raw.trim().toLowerCase();
  const rawMap = q.get("map")?.trim().toLowerCase() ?? "";
  const map = isScrimMap(rawMap) ? rawMap : null;

  if (view === "all") return { view: "all" };
  if (view === "map") return map ? { view: "map", map } : { view: "maps" };
  if (view === "five") return map ? { view: "five", map } : { view: "maps" };
  if (view === "add") return { view: "add", map };
  if (view === "edit") {
    const id = q.get("id")?.trim() ?? "";
    return isOwnScrimId(id) ? { view: "edit", id } : { view: "maps" };
  }
  return { view: "maps" };
}

export function hrefOfScrims(place: ScrimPlace): string {
  switch (place.view) {
    case "maps":
      return "?scrims=";
    case "all":
      return "?scrims=all";
    case "map":
      return `?scrims=map&map=${place.map}`;
    case "five":
      return `?scrims=five&map=${place.map}`;
    case "add":
      return place.map ? `?scrims=add&map=${place.map}` : "?scrims=add";
    case "edit":
      return `?scrims=edit&id=${encodeURIComponent(place.id)}`;
  }
}

export function settleScrimPlace(
  place: ScrimPlace,
  opts: { example: boolean; hasScrim(id: string): boolean },
): { place: ScrimPlace; gone: boolean } {
  if (place.view === "edit") {
    if (opts.example || !opts.hasScrim(place.id)) return { place: { view: "maps" }, gone: true };
    return { place, gone: false };
  }
  if (place.view === "five") {
    if (opts.example) return { place: { view: "map", map: place.map }, gone: false };
    return { place, gone: false };
  }
  return { place, gone: false };
}
