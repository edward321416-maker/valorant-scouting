// Public game art and map geometry from valorant-api.com (not match data). Without it the page still works,
// with names instead of pictures and no callouts.
import { useEffect, useState } from "react";

export interface Callout {
  name: string; // "A Lobby"
  region: string; // "Lobby"
  superRegion: string; // "A"
  u: number;
  v: number;
}
export interface MapGeo {
  minimap: string | null;
  /** The loading-screen picture (1920x1080) and the wide strip (456x100). */
  splash: string | null;
  strip: string | null;
  callouts: Callout[];
  sites: { letter: string; u: number; v: number }[];
}
export interface PrepAssets {
  maps: Record<string, MapGeo>; // lowercase map name
  agentIcon: Record<string, string>; // lowercase agent name
  agentPortrait: Record<string, string>; // lowercase agent name -> fullPortrait
  abilityIcon: Record<string, string>; // "agent|ability name" lowercase
  agentRole: Record<string, string>; // lowercase agent name -> "Controller", "Initiator", ...
}

interface ApiMap {
  displayName: string;
  displayIcon: string | null;
  splash: string | null;
  listViewIcon: string | null;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  callouts: { regionName: string; superRegionName: string; location: { x: number; y: number } }[] | null;
}
interface ApiAgent {
  displayName: string;
  displayIcon: string;
  fullPortrait: string | null;
  role: { displayName: string } | null;
  abilities: { slot: string; displayName: string; displayIcon: string | null }[];
}

let promise: Promise<PrepAssets> | null = null;

async function load(): Promise<PrepAssets> {
  const out: PrepAssets = { maps: {}, agentIcon: {}, agentPortrait: {}, abilityIcon: {}, agentRole: {} };
  try {
    const [maps, agents] = await Promise.all([
      fetch("https://valorant-api.com/v1/maps").then((r) => r.json() as Promise<{ data: ApiMap[] }>),
      fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then((r) => r.json() as Promise<{ data: ApiAgent[] }>),
    ]);
    for (const m of maps.data) {
      // The minimap transform: u = y * xMultiplier + xScalarToAdd, v = x * yMultiplier + yScalarToAdd.
      const callouts = (m.callouts ?? []).map((c) => ({
        name: `${c.superRegionName} ${c.regionName}`,
        region: c.regionName,
        superRegion: c.superRegionName,
        u: c.location.y * m.xMultiplier + m.xScalarToAdd,
        v: c.location.x * m.yMultiplier + m.yScalarToAdd,
      }));
      const sites = callouts.filter((c) => c.region === "Site" && /^[A-C]$/.test(c.superRegion)).map((c) => ({ letter: c.superRegion, u: c.u, v: c.v }));
      out.maps[m.displayName.toLowerCase()] = { minimap: m.displayIcon, splash: m.splash, strip: m.listViewIcon, callouts, sites };
    }
    for (const a of agents.data) {
      const key = a.displayName.toLowerCase();
      out.agentIcon[key] = a.displayIcon;
      if (a.fullPortrait) out.agentPortrait[key] = a.fullPortrait;
      if (a.role) out.agentRole[key] = a.role.displayName;
      for (const ab of a.abilities) if (ab.displayIcon) out.abilityIcon[`${key}|${ab.displayName.toLowerCase()}`] = ab.displayIcon;
    }
  } catch {
    // offline: names only
  }
  return out;
}

export function usePrepAssets(): PrepAssets | null {
  const [a, setA] = useState<PrepAssets | null>(null);
  useEffect(() => {
    let alive = true;
    (promise ??= load()).then((x) => alive && setA(x));
    return () => {
      alive = false;
    };
  }, []);
  return a;
}

export const abilityIconOf = (a: PrepAssets | null, agent: string, ability: string) => a?.abilityIcon[`${agent.toLowerCase()}|${ability.toLowerCase()}`];
