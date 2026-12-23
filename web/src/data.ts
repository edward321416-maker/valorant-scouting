import { useEffect, useState } from "react";
import type { TeamIndex, TeamReport } from "./types";
import { hasOwnNotes, readMatchList, type MatchEntry } from "./matchLink";
import { browserStorage } from "./prep/store";

const BASE = `${import.meta.env.BASE_URL}data`;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.json() as Promise<T>;
}

export const loadIndex = () => getJson<TeamIndex>(`${BASE}/index.json`);
export const loadTeam = (teamId: string) =>
  getJson<TeamReport>(`${BASE}/teams/${encodeURIComponent(teamId)}.json`);

// Static game art (minimaps, agent icons) from valorant-api.com. This is public game metadata,
// not match data. If the request fails the app still works, with text instead of images.
export interface GameAssets {
  minimap: Record<string, string>; // lowercase map name -> image URL
  agentIcon: Record<string, string>; // lowercase agent name -> image URL
  agentRole: Record<string, string>;
}

let assetsPromise: Promise<GameAssets> | null = null;

function loadAssets(): Promise<GameAssets> {
  assetsPromise ??= (async () => {
    const assets: GameAssets = { minimap: {}, agentIcon: {}, agentRole: {} };
    try {
      const [maps, agents] = await Promise.all([
        getJson<{ data: { displayName: string; displayIcon: string | null }[] }>("https://valorant-api.com/v1/maps"),
        getJson<{ data: { displayName: string; displayIcon: string; role: { displayName: string } | null }[] }>(
          "https://valorant-api.com/v1/agents?isPlayableCharacter=true",
        ),
      ]);
      for (const m of maps.data) if (m.displayIcon) assets.minimap[m.displayName.toLowerCase()] = m.displayIcon;
      for (const a of agents.data) {
        const key = a.displayName.toLowerCase();
        assets.agentIcon[key] = a.displayIcon;
        if (a.role) assets.agentRole[key] = a.role.displayName;
      }
    } catch {
      // Offline: fall back to names only.
    }
    return assets;
  })();
  return assetsPromise;
}

export function useGameAssets(): GameAssets | null {
  const [assets, setAssets] = useState<GameAssets | null>(null);
  useEffect(() => {
    let alive = true;
    loadAssets().then((a) => alive && setAssets(a));
    return () => {
      alive = false;
    };
  }, []);
  return assets;
}

export const pct = (n: number, of: number) => (of > 0 ? Math.round((100 * n) / of) : 0);
export const title = (s: string) => s.replace(/(^|[\s/-])\w/g, (c) => c.toUpperCase());

// The matches of match prep, read once from its list (served only by the dev server, from PREP_DATA_DIR).
// Missing, an error page or not JSON: null, and the team app shows no way into match prep.
let matchPromise: Promise<MatchEntry[] | null> | null = null;
function loadMatchList(): Promise<MatchEntry[] | null> {
  matchPromise ??= fetch(`${import.meta.env.BASE_URL}prep-data/matches.json`)
    .then(async (res) => (res.ok ? readMatchList(res.headers.get("content-type"), await res.text()) : null))
    .catch(() => null);
  return matchPromise;
}

export function useMatchList(): MatchEntry[] | null {
  const [link, setLink] = useState<MatchEntry[] | null>(null);
  useEffect(() => {
    let alive = true;
    loadMatchList().then((l) => alive && setLink(l));
    return () => {
      alive = false;
    };
  }, []);
  return link;
}

/** Whether the ways into match prep open the coach's own notes. Read again when the browser's Back shows this page as it was. */
export function useOwnNotes(link: MatchEntry | null): boolean {
  const [own, setOwn] = useState(false);
  useEffect(() => {
    const read = () => setOwn(hasOwnNotes(link, browserStorage()));
    read();
    window.addEventListener("pageshow", read);
    return () => window.removeEventListener("pageshow", read);
  }, [link]);
  return own;
}
