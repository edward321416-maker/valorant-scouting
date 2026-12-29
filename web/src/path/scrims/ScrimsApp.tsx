// Top-level controller for Our scrims (?scrims=...): reads browser storage, watches other tabs, settles routes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { navigate } from "../../prep/nav";
import { hrefOf } from "../route";
import { scrimsForDisplay } from "./example";
import type { OwnScrims } from "./model";
import { hrefOfScrims, settleScrimPlace, type ScrimPlace } from "./route";
import { browserScrimStore, watchScrims, type LoadedScrims, type UndoScrim } from "./store";
import { reasonText } from "./words";
import { ScrimAllPage } from "./ScrimAllPage";
import { ScrimMapPage } from "./ScrimMapPage";
import { ScrimMaps } from "./ScrimMaps";
import type { ScrimBanner } from "./ScrimParts";

const EMPTY_OWN: OwnScrims = { scrims: [], wanted: {}, started: false };

function readSnapshot() {
  const store = browserScrimStore();
  const result = store.load();
  if (result.ok) return { loaded: result.value as LoadedScrims | null, unavailable: false };
  return { loaded: null, unavailable: true };
}

export function ScrimsScreen({
  place,
  entryId,
  assets,
}: {
  place: ScrimPlace;
  entryId: string;
  assets: PrepAssets | null;
}) {
  const store = useMemo(() => browserScrimStore(), []);
  const [snap, setSnap] = useState(readSnapshot);
  const [banner, setBanner] = useState<ScrimBanner | null>(null);
  const returnToRef = useRef<ScrimPlace>({ view: "maps" });
  const prevEntryRef = useRef(entryId);

  const reload = useCallback(() => {
    setSnap(readSnapshot());
  }, []);

  useEffect(() => watchScrims(reload), [reload]);

  const own: OwnScrims = snap.loaded ?? EMPTY_OWN;
  const display = useMemo(() => scrimsForDisplay(own), [own]);
  const unavailableReason = snap.unavailable ? reasonText("unavailable") : null;

  const settled = useMemo(
    () => settleScrimPlace(place, {
      example: display.example,
      hasScrim: (id) => own.scrims.some((s) => s.id === id),
    }),
    [place, display.example, own.scrims],
  );

  // Track where non-form views are so Save / Cancel / Delete can return there.
  useEffect(() => {
    if (settled.place.view === "maps" || settled.place.view === "map" || settled.place.view === "all") {
      returnToRef.current = settled.place;
    }
  }, [settled.place]);

  // Clear stale banners on user navigation, except when settling a missing scrim.
  useEffect(() => {
    if (settled.gone) {
      setBanner({ kind: "gone", text: reasonText("missing") });
    } else if (prevEntryRef.current !== entryId) {
      prevEntryRef.current = entryId;
    }
  }, [entryId, settled.gone]);

  const want = hrefOfScrims(settled.place);
  useEffect(() => {
    if ((window.location.search || "?") !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [want]);

  const handleStartOwn = useCallback(() => {
    const res = store.startEmpty();
    if (!res.saved) {
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonText(res.reason) });
      return;
    }
    setBanner(null);
    reload();
    navigate(hrefOf({ scrims: { view: "maps" } }));
  }, [store, reload]);

  const handleUndo = useCallback((undo: UndoScrim) => {
    const res = store.undoDelete(undo);
    if (!res.saved) {
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonText(res.reason) });
      return;
    }
    setBanner({ kind: "saved", text: "Saved." });
    reload();
  }, [store, reload]);

  if (settled.place.view === "map") {
    return (
      <ScrimMapPage
        map={settled.place.map}
        book={display.book}
        example={display.example}
        unavailableReason={unavailableReason}
        banner={banner}
        onStartOwn={handleStartOwn}
        onUndo={handleUndo}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.place.view === "all") {
    return (
      <ScrimAllPage
        book={display.book}
        example={display.example}
        unavailableReason={unavailableReason}
        banner={banner}
        onStartOwn={handleStartOwn}
        onUndo={handleUndo}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  return (
    <ScrimMaps
      book={display.book}
      example={display.example}
      unavailableReason={unavailableReason}
      banner={banner}
      onStartOwn={handleStartOwn}
      onUndo={handleUndo}
      assets={assets}
      entryId={entryId}
    />
  );
}
