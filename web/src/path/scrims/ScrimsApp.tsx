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
import { ScrimFormPage } from "./ScrimFormPage";
import { ScrimMapPage } from "./ScrimMapPage";
import { ScrimMaps } from "./ScrimMaps";
import type { ScrimBanner } from "./ScrimParts";
import { WantedFivePage } from "./WantedFivePage";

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

  const navigateBack = useCallback((nextBanner: ScrimBanner | null, fallback?: ScrimPlace) => {
    setBanner(nextBanner);
    reload();
    navigate(hrefOf({ scrims: fallback ?? returnToRef.current }));
  }, [reload]);

  if (settled.place.view === "add") {
    return (
      <ScrimFormPage
        key={`add-${settled.place.map ?? "none"}-${entryId}`}
        mode="add"
        presetMap={settled.place.map}
        scrim={null}
        own={own}
        example={display.example}
        onSave={(input) => {
          const res = store.addScrim(input);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => navigateBack({ kind: "saved", text: "Saved." })}
        onDeletedBack={() => {}}
        onCancel={() => navigateBack(null)}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.place.view === "edit") {
    const editId = settled.place.id;
    const target = own.scrims.find((s) => s.id === editId) ?? null;
    if (target) {
      return (
        <ScrimFormPage
          key={`edit-${target.id}`}
          mode="edit"
          presetMap={null}
          scrim={target}
          own={own}
          example={false}
          onSave={(input) => {
            const res = store.updateScrim(target.id, input, target.changedAt);
            if (res.saved) reload();
            return res;
          }}
          onDelete={(id) => {
            const res = store.deleteScrim(id);
            if (res.saved) reload();
            return res;
          }}
          onSavedBack={() => navigateBack({ kind: "saved", text: "Saved." })}
          onDeletedBack={(undo) => navigateBack({ kind: "deleted", text: "Deleted.", undo })}
          onCancel={() => navigateBack(null)}
          assets={assets}
          entryId={entryId}
        />
      );
    }
  }
  if (settled.place.view === "five") {
    const map = settled.place.map;
    return (
      <WantedFivePage
        key={`five-${map}`}
        map={map}
        current={own.wanted[map] ?? null}
        onSave={(five) => {
          const res = store.setWantedFive(map, five);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => navigateBack({ kind: "saved", text: "Saved." }, { view: "map", map })}
        onCancel={() => navigateBack(null, { view: "map", map })}
        assets={assets}
        entryId={entryId}
      />
    );
  }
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
