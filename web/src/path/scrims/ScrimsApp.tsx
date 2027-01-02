// Top-level controller for Our scrims (?scrims=...): reads browser storage, watches other tabs, settles routes, handles files.
import { ScrimLocation } from "./ScrimBack";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PrepAssets } from "../../prep/assets";
import { DISCORD_LIMIT } from "../../prep/link";
import { leaveFor, navigate } from "../../prep/nav";
import { longLink } from "../lineWords";
import { hrefOf } from "../route";
import { scrimsForDisplay } from "./example";
import { verifiedScrimLink } from "./link";
import { localDay, type OwnScrims, type Scrim, type ScrimMap } from "./model";
import { hrefOfScrims, settleScrimPlace, type ScrimPlace } from "./route";
import { browserScrimStore, watchScrims, type LoadedScrims, type UndoScrim } from "./store";
import {
  COPY_BLOCKED_LABEL, deletedLine, exportUnreadableLine, importSummaryLine,
  LINK_COPIED_BANNER, loadUnreadableLine, reasonText, reasonTextFor,
} from "./words";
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
  const [linkCopied, setLinkCopied] = useState(false);
  const copySeqRef = useRef(0);
  const [liveText, setLiveText] = useState("");
  const liveTimerRef = useRef<number | null>(null);
  const [showAll, setShowAll] = useState(false);

  const announce = useCallback((text: string) => {
    if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current);
    setLiveText("");
    if (!text) {
      liveTimerRef.current = null;
      return;
    }
    liveTimerRef.current = window.setTimeout(() => {
      liveTimerRef.current = null;
      setLiveText(text);
    }, 20);
  }, []);

  useEffect(() => {
    const msg = banner ? (banner.extra ? `${banner.text} ${banner.extra}` : banner.text) : "";
    announce(msg);
  }, [banner, announce]);

  useEffect(() => () => {
    if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current);
  }, []);
  const pendingBannerRef = useRef(false);
  const returnToRef = useRef<ScrimPlace | null>(null);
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

  // A preference change from another tab must not unmount a draft already being edited.
  const fiveSession = useRef<string | null>(null);
  if (place.view !== "five") fiveSession.current = null;
  else if (!display.example) fiveSession.current = entryId;
  const readOnlyExample = display.example && !editSession && fiveSession.current !== entryId;

  const settled = useMemo(
    () => settleScrimPlace(place, {
      example: readOnlyExample,
      hasScrim: (id) => Boolean(editSession && editSession.id === id) || own.scrims.some((s) => s.id === id),
    }),
    [place, readOnlyExample, own.scrims, editSession],
  );

  const isTransient = settled.place.view === "add" || settled.place.view === "edit" || settled.place.view === "five";

  // Track where non-form views are so Save / Cancel / Delete can return there.
  useEffect(() => {
    if (!isTransient) returnToRef.current = settled.place;
  }, [isTransient, settled.place]);

  // Mark form/picker history entries as transient so any in-page link (crumb or bar) leaves via leaveFor.
  const want = hrefOfScrims(settled.place);
  useEffect(() => {
    const state = (window.history.state as Record<string, unknown> | null) ?? {};
    const needUrl = (window.location.search || "?") !== want;
    const needFlag = Boolean(state.transient) !== isTransient;
    if (needUrl || needFlag) {
      const nextState = { ...state };
      if (isTransient) nextState.transient = true;
      else delete nextState.transient;
      window.history.replaceState(nextState, "", want);
    }
  }, [want, isTransient, entryId]);

  // Banner belongs only to the screen returned to and clears on the next navigation step.
  useLayoutEffect(() => {
    if (settled.gone) {
      setBanner({ kind: "gone", text: reasonText("missing") });
      setLinkCopied(false);
      copySeqRef.current++;
      pendingBannerRef.current = false;
      prevEntryRef.current = entryId;
      return;
    }
    if (prevEntryRef.current !== entryId) {
      prevEntryRef.current = entryId;
      setLinkCopied(false);
      copySeqRef.current++;
      if (pendingBannerRef.current) {
        pendingBannerRef.current = false;
      } else {
        setBanner(null);
      }
    }
  }, [entryId, settled.gone]);

  // Any change to the coach's scrims or wanted fives clears the copied state and banner.
  const ownRef = useRef(own);
  useEffect(() => {
    if (ownRef.current === own) return;
    ownRef.current = own;
    copySeqRef.current++;
    setLinkCopied(false);
    setBanner((cur) => (cur?.kind === "copied" || cur?.kind === "copy-blocked" ? null : cur));
  }, [own]);

  const handleCopyLink = useCallback(async () => {
    const seq = ++copySeqRef.current;
    const made = localDay(new Date());
    const prefix = window.location.origin + window.location.pathname;
    const res = await verifiedScrimLink(display.book, made, DISCORD_LIMIT - prefix.length);
    if (copySeqRef.current !== seq) return;
    if (!res.ok) {
      setLinkCopied(false);
      setBanner({ kind: "error", text: res.error });
      return;
    }
    const url = prefix + res.hash;
    const missing = res.omitted ? "Memos and videos of " + res.omitted + " " +
      (res.omitted === 1 ? "scrim" : "scrims") + " are left out" +
      (url.length > DISCORD_LIMIT ? "." : " so it fits in one message.") : "";
    const extra = [missing, url.length > DISCORD_LIMIT ? longLink(url.length) : ""].filter(Boolean).join(" ") || null;
    try {
      await navigator.clipboard.writeText(url);
      if (copySeqRef.current !== seq) return;
      setLinkCopied(true);
      setBanner({ kind: "copied", text: missing ? "Link copied." : LINK_COPIED_BANNER, extra });
    } catch {
      if (copySeqRef.current !== seq) return;
      setLinkCopied(false);
      setBanner({ kind: "copy-blocked", text: COPY_BLOCKED_LABEL, url, extra });
    }
  }, [display.book]);

  const readStoredScrim = useCallback((id: string): Scrim | null => {
    const res = store.load();
    return res.ok ? (res.value.scrims.find((s) => s.id === id) ?? null) : null;
  }, [store]);

  const readStoredFive = useCallback((map: ScrimMap) => {
    const res = store.load();
    return res.ok ? (res.value.choices?.[map] ?? null) : null;
  }, [store]);

  const switchSource = (example: boolean) => {
    const res = example ? store.show("example") : own.started ? store.show("ours") : store.startEmpty();
    if (!res.saved) {
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "start") });
      return;
    }
    setBanner(null);
    reload();
    if (place.view !== "maps") navigate(hrefOf({ scrims: { view: "maps" } }));
  };
  const handleStartOwn = () => switchSource(false);

  const handleUndo = useCallback((undo: UndoScrim) => {
    const res = store.undoDelete(undo);
    if (!res.saved) {
      if (res.reason === "undo-expired" && readStoredScrim(undo.scrim.id)) {
        setBanner({ kind: "saved", text: "It is back already." });
        reload();
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-step-heading]")?.focus({ preventScroll: true }));
        return;
      }
      setBanner({ kind: "error", text: res.reason === "invalid" ? res.problem.message : reasonTextFor(res.reason, "undo") });
      return;
    }
    setBanner({ kind: "saved", text: "It is back." });
    reload();
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-step-heading]")?.focus({ preventScroll: true }));
  }, [store, reload, readStoredScrim]);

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

  const leaveForm = useCallback((nextBanner: ScrimBanner | null, fallback: ScrimPlace) => {
    pendingBannerRef.current = nextBanner !== null;
    setBanner(nextBanner);
    reload();
    leaveFor(hrefOf({ scrims: returnToRef.current ?? fallback }));
  }, [reload]);

  let view;
  if (settled.place.view === "add") {
    const fallback: ScrimPlace = settled.place.map ? { view: "map", map: settled.place.map } : { view: "maps" };
    view = (
      <ScrimFormPage
        key={`add-${settled.place.map ?? "none"}-${entryId}`}
        mode="add"
        presetMap={settled.place.map}
        scrim={null}
        readStoredScrim={readStoredScrim}
        own={own}
        example={display.example}
        onSave={(input) => {
          const res = store.addScrim(input);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." }, fallback)}
        onDeletedBack={() => {}}
        onCancel={() => leaveForm(null, fallback)}
        onAnnounce={announce}
        assets={assets}
        entryId={entryId}
      />
    );
  } else if (settled.place.view === "edit" && editSession) {
    const editId = editSession.id;
    const fallback: ScrimPlace = { view: "maps" };
    view = (
      <ScrimFormPage
        key={`edit-${editId}-${entryId}`}
        mode="edit"
        presetMap={null}
        scrim={editSession}
        readStoredScrim={readStoredScrim}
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
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." }, fallback)}
        onDeletedBack={(undo) => leaveForm({ kind: "deleted", text: deletedLine(undo.scrim), undo }, fallback)}
        onCancel={() => leaveForm(null, fallback)}
        assets={assets}
        entryId={entryId}
      />
    );
  } else if (settled.place.view === "five") {
    const map = settled.place.map;
    const fallback: ScrimPlace = { view: "map", map };
    view = (
      <WantedFivePage
        key={`five-${map}-${entryId}`}
        map={map}
        current={own}
        readStoredFive={readStoredFive}
        onSave={(tier, lineup, seen) => {
          const res = store.setLineup(map, tier, lineup, seen);
          if (res.saved) reload();
          return res;
        }}
        onSavedBack={() => leaveForm({ kind: "saved", text: "Saved." }, fallback)}
        onCancel={() => leaveForm(null, fallback)}
        assets={assets}
        entryId={entryId}
      />
    );
  } else if (settled.place.view === "map") {
    view = (
      <ScrimMapPage
        map={settled.place.map}
        book={display.book}
        example={display.example}
        unavailableReason={unavailableReason}
        unreadableNotice={unreadableNotice}
        banner={banner}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
        returning={own.started}
        onStartOwn={handleStartOwn}
        onUndo={handleUndo}
        assets={assets}
        entryId={entryId}
      />
    );
  } else if (settled.place.view === "all") {
    view = (
      <ScrimAllPage
        book={display.book}
        example={display.example}
        unavailableReason={unavailableReason}
        unreadableNotice={unreadableNotice}
        banner={banner}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
        returning={own.started}
        onStartOwn={handleStartOwn}
        onUndo={handleUndo}
        assets={assets}
        entryId={entryId}
      />
    );
  } else {
    view = (
      <ScrimMaps
        book={display.book}
        example={display.example}
        onExample={() => switchSource(true)}
        linkCopied={linkCopied}
        unavailableReason={unavailableReason}
        unreadableNotice={unreadableNotice}
        banner={banner}
        returning={own.started}
        onStartOwn={handleStartOwn}
        onUndo={handleUndo}
        onExport={handleExport}
        onImportText={handleImportText}
        onCopyLink={handleCopyLink}
        assets={assets}
        entryId={entryId}
      />
    );
  }

  return (
    <>
      <div className="sr" role="status" aria-live="polite" aria-atomic="true">
        {liveText}
      </div>
      <ScrimLocation value={settled.place}>{view}</ScrimLocation>
    </>
  );
}
