import { readFileSync } from "node:fs";
import { join } from "node:path";

// Static game metadata from valorant-api.com (public; the same source as the v2 snapshots): callouts, minimap transform, ability names.
const titleCase = (s) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());

/** Same responses as valorant-api.com, read from a folder with maps.json and agents.json (no network) or fetched when no folder is given. */
export async function loadMeta(dir = null) {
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
  return { callouts, abilityName, toUV };
}
