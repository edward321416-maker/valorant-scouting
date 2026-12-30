// A map's picture, shared by match prep and the team app: the small copy next to the match data (prep-data/art), else
// the game's full picture (valorant-api.com), else none. Decorative: the map's name is always written next to it.
import { useState, type ReactNode } from "react";
import type { PrepAssets } from "../prep/assets";
import { fileUrl } from "../prep/model";

/** Maps without a small copy: asked for once per page, then the game's picture straight away. */
const noCopy = new Set<string>();

export function MapArt({
  map,
  assets,
  className,
  local = true,
  fallback = null,
}: {
  map: string;
  assets: PrepAssets | null;
  className: string;
  /** False when there is no match data, so there is no small copy to ask for. */
  local?: boolean;
  fallback?: ReactNode;
}) {
  const [tries, setTries] = useState(local && !noCopy.has(map) ? 0 : 1);
  const src = tries === 0 ? fileUrl(`art/${map}.webp`) : tries === 1 ? (assets?.maps[map]?.splash ?? null) : null;
  if (!src) return <>{fallback}</>;
  return (
    <img className={className} src={src} alt="" loading="lazy" decoding="async" onError={() => {
        if (tries === 0) noCopy.add(map);
        setTries(tries + 1);
      }}
    />
  );
}
