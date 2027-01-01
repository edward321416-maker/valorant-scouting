import { createContext, useContext, useLayoutEffect } from "react";
import type { ScrimPlace } from "./route";
import { mapName } from "../names";
import { Go } from "../parts";
import { hrefOf, readPlace, type Place } from "../route";

function label(p: Place) {
  if (p.teams !== null) return "All teams";
  if (p.habit) return "Habits";
  if (p.team) return "Team";
  if (p.show === "why") return "Why we say this";
  if (p.view === "sheet") return "Sheet for the players";
  if (p.view) return "Did it come true?";
  if (p.map) return mapName(p.map) + " agents";
  if (p.coach) return { veto: "Map veto", prep: "Set prep", brief: "Brief" }[p.coach];
  return p.match ? "Scout" : "Opponents";
}

// Carry the last non-scrim address between scrim entries, and through reload in
// this entry's state. No shared storage, and nothing added to shareable URLs.
let lastOrigin: URL | undefined;

function outside(href?: string): URL | undefined {
  if (!href || typeof href !== "string" || !href.startsWith(location.origin + "/")) return;
  const url = new URL(href, location.href);
  if (url.origin === location.origin && url.pathname === location.pathname && !url.searchParams.has("scrims")) return url;
}

// Back/Forward can re-enter a scrim page from a different match than the
// original click. In that case the more recently displayed match wins.
export function rememberOutsideScrims() {
  const url = outside(location.href);
  if (url) lastOrigin = url;
}

export const ScrimLocation = createContext<ScrimPlace>({ view: "maps" });

export function ScrimBack() {
  const place = useContext(ScrimLocation);
  const direct = outside(history.state?.from);
  const origin = lastOrigin ?? outside(history.state?.scrimOrigin) ?? direct;
  useLayoutEffect(() => {
    lastOrigin = origin;
    if (origin && history.state?.scrimOrigin !== origin.href) {
      history.replaceState({ ...history.state, scrimOrigin: origin.href }, "");
    }
  }, [origin]);

  let name = "Our scrims", href = hrefOf({ scrims: { view: "maps" } });
  if (place.view === "five") {
    name = mapName(place.map) + " scrims";
    href = hrefOf({ scrims: { view: "map", map: place.map } });
  } else if (place.view === "maps" || (direct && (place.view === "map" || place.view === "all"))) {
    name = origin ? label(readPlace(origin.search)) : "Opponents";
    href = origin?.href ?? hrefOf({});
  }
  return <Go className="prep-button scrim-back" href={href} restore>← {name}</Go>;
}
