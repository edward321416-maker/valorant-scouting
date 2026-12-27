import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gridArea, nearestArea } from "./areas.mjs";

// Public game metadata: named area grids, Riot callouts, minimap transforms and ability names.
const titleCase = (s) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());
const DEFAULT_AREAS = new URL("../../web/public/models/areas.json", import.meta.url);

/** Same responses as valorant-api.com, read from a folder with maps.json and agents.json (no network) or fetched when no folder is given. */
export async function loadMeta(dir = null, areasFile = DEFAULT_AREAS) {
  const [maps, agents] = dir
    ? [JSON.parse(readFileSync(join(dir, "maps.json"), "utf8")), JSON.parse(readFileSync(join(dir, "agents.json"), "utf8"))]
    : await Promise.all([
        fetch("https://valorant-api.com/v1/maps").then((r) => r.json()),
        fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then((r) => r.json()),
      ]);
  const callouts = {};
  const transform = {};
  for (const m of maps.data) {
    if (!m.callouts) continue;
    const name = m.displayName.toLowerCase();
    callouts[name] = m.callouts.map((c) => ({
      name: `${c.superRegionName} ${c.regionName}`.replace("Attacker Side", "Attacker").replace("Defender Side", "Defender"),
      x: c.location.x,
      y: c.location.y,
    }));
    if (m.xMultiplier != null) transform[name] = m;
  }
  const SLOT = { Ability1: "ABILITY_1", Ability2: "ABILITY_2", Grenade: "GRENADE", Ultimate: "ULTIMATE" };
  const names = {};
  for (const a of agents.data) {
    if (a.isPlayableCharacter === false) continue;
    for (const ab of a.abilities) if (SLOT[ab.slot]) names[`${a.displayName.toLowerCase()}|${SLOT[ab.slot]}`] = ab.displayName;
  }
  // Same rule as build_web_snapshots.mjs, so the display name is the join key to the v2 rows.
  const abilityName = (agent, slot, key) => names[`${agent}|${slot}`] ?? titleCase(key.replace(/-/g, " "));
  // Game units -> minimap ratio (0..1), the same transform as toRatio in build_web_snapshots.mjs.
  const toUV = (map, x, y) => {
    const m = transform[String(map).toLowerCase()];
    return m ? [y * m.xMultiplier + m.xScalarToAdd, x * m.yMultiplier + m.yScalarToAdd] : null;
  };
  const { maps: areaMaps, size } = JSON.parse(readFileSync(areasFile, "utf8"));
  const areaAt = Object.fromEntries(Object.entries(callouts).map(([name, points]) => [
    name,
    Object.hasOwn(areaMaps, name) ? gridArea(areaMaps[name], size, (x, y) => toUV(name, x, y)) : nearestArea(points),
  ]));
  return { callouts, areaAt, abilityName, toUV };
}
