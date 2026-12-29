// Top-level controller for Our scrims (?scrims=...): reads browser storage, watches other tabs, settles routes, handles files.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { leaveFor, navigate } from "../../prep/nav";
import { hrefOf } from "../route";
import { scrimsForDisplay } from "./example";
import type { OwnScrims, Scrim } from "./model";
import { hrefOfScrims, settleScrimPlace, type ScrimPlace } from "./route";
import { browserScrimStore, watchScrims, type LoadedScrims, type UndoScrim } from "./store";
import { exportUnreadableLine, importSummaryLine, loadUnreadableLine, reasonText, reasonTextFor } from "./words";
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

function downloadTextFile(name: string, text: string) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  const pendingBannerRef = useRef(false);
  const returnToRef = useRef<ScrimPlace>({ view: "maps" });
  const prevEntryRef = useRef(entryId);
  // Keep the scrim snapshot as it was when the edit form opened so another tab's edit or delete never closes or overwrites the form.
  const openedEditRef = useRef<{ entryId: string; id: string; scrim: Scrim } | null>(null);

  const reload = useCallback(() => {
    setSnap(readSnapshot());
  }, []);

  useEffect(() => watchScrims(reload), [reload]);

  const own: OwnScrims = snap.loaded ?? EMPTY_OWN;
  const display = useMemo(() => scrimsForDisplay(own), [own]);
  const unavailableReason = snap.unavailable ? reasonText("unavailable") : null;
  const unreadableNotice = snap.loaded ? loadUnreadableLine(snap.loaded.unreadable) : null;

  // Capture the scrim when opening an edit route, and keep it for this edit session even if another tab deletes it.
  if (place.view === "edit") {
    const current = openedEditRef.current;
    if (!current || current.id !== place.id || current.entryId !== entryId) {
      const found = !display.example ? (own.scrims.find((s) => s.id === place.id) ?? null) : null;
      openedEditRef.current = found ? { entryId, id: place.id, scrim: found } : null;
    }
  } else {
    openedEditRef.current = null;
  }

  const editSession = place.view === "edit" && openedEditRef.current?.id === place.id ? openedEditRef.current.scrim : null;

  const settled = useMemo(
    () => settleScrimPlace(place, {
      example: display.example,
      hasScrim: (id) => Boolean(editSession && editSession.id === id) || own.scrims.some((s) => s.id === id),
    }),
    [place, display.example, own.scrims, editSession],
  );

  // Track where non-form views are so Save / Cancel / Delete can return there.
  useEffect(() => {
    if (settled.place.view === "maps" || settled.place.view === "map" || settled.place.view === "all") {
      returnToRef.current = settled.place;
    }
  }, [settled.place]);

  // Banner belongs only to the screen returned to and clears on the next navigation step.
  useEffect(() => {
    if (settled.gone) {
      setBanner({ kind: "gone", text: reasonText("missing") });
      pendingBannerRef.current = false;
      prevEntryRef.current = entryId;
      return;
    }
    if (prevEntryRef.current !== entryId) {
      prevEntryRef.current = entryId;
      if (pendingBannerRef.current) {
        pendingBannerRef.current = false;
      } else {
        setBanner(null);
      }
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
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "start") });
      return;
    }
    setBanner(null);
    reload();
    navigate(hrefOf({ scrims: { view: "maps" } }));
  }, [store, reload]);

  const handleUndo = useCallback((undo: UndoScrim) => {
    const res = store.undoDelete(undo);
    if (!res.saved) {
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "undo") });
      return;
    }
    setBanner({ kind: "saved", text: "It is back." });
    reload();
  }, [store, reload]);

  const handleExport = useCallback(() => {
    const res = store.exportFile();
    if (!res.ok) {
      setBanner({ kind: "error", text: reasonTextFor(res.reason, "export") });
      return;
    }
    downloadTextFile(res.value.name, res.value.text);
    const omitted = exportUnreadableLine(res.value.unreadable);
    if (omitted) setBanner({ kind: "saved", text: omitted });
  }, [store]);

  const handleImportText = useCallback((text: string) => {
    const res = store.importFile(text);
    if (!res.saved) {
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "import") });
      return;
    }
    reload();
    setBanner({ kind: "saved", text: importSummaryLine(res.value) });
  }, [store, reload]);

  const leaveForm = useCallback((nextBanner: ScrimBanner | null, fallback?: ScrimPlace) => {
    pendingBannerRef.current = nextBanner !== null;
    setBanner(nextBanner);
    reload();
    leaveFor(hrefOf({ scrims: fallback ?? returnToRef.current }));
  }, [reload]);

  if (settled.place.view === "add") {
    return (
      <ScrimFormPage
        key={`add-${settled.place.map ?? "none"}-${entryId}`}
        mode="add"
        presetMap={settled.place.map}
        scrim={null}
        latestStored={null}
        own={own}
        example={display.example}
        onSave={(input) => {
          const res = store.addScrim(input);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." })}
        onDeletedBack={() => {}}
        onCancel={() => leaveForm(null)}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.place.view === "edit" && editSession) {
    const editId = editSession.id;
    const latestStored = own.scrims.find((s) => s.id === editId) ?? null;
    return (
      <ScrimFormPage
        key={`edit-${editId}-${entryId}`}
        mode="edit"
        presetMap={null}
        scrim={editSession}
        latestStored={latestStored}
        own={own}
        example={false}
        onSave={(input, seenChangedAt) => {
          const res = store.updateScrim(editId, input, seenChangedAt);
          if (res.saved) reload();
          return res;
        }}
        onSaveAgain={(input) => {
          const res = store.addScrim(input);
          if (res.saved) reload();
          return res;
        }}
        onDelete={(id) => {
          const res = store.deleteScrim(id);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." })}
        onDeletedBack={(undo) => leaveForm({ kind: "deleted", text: "Deleted.", undo })}
        onCancel={() => leaveForm(null)}
        assets={assets}
        entryId={entryId}
      />
    );
  }
  if (settled.place.view === "five") {
    const map = settled.place.map;
    return (
      <WantedFivePage
        key={`five-${map}-${entryId}`}
        map={map}
        current={own.wanted[map] ?? null}
        onSave={(five) => {
          const res = store.setWantedFive(map, five);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." }, { view: "map", map })}
        onCancel={() => leaveForm(null, { view: "map", map })}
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
        unreadableNotice={unreadableNotice}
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
        unreadableNotice={unreadableNotice}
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
      unreadableNotice={unreadableNotice}
      banner={banner}
      onStartOwn={handleStartOwn}
      onUndo={handleUndo}
      onExport={handleExport}
      onImportText={handleImportText}
      assets={assets}
      entryId={entryId}
    />
  );
}
