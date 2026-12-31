// Receiver's view-only scrims page (#s=<version>.<payload>): decodes the hash and draws the three read-only screens.
// Never imports the scrim store or reads/writes saved scrims.
import { useCallback, useEffect, useState } from "react";
import { usePrepAssets } from "../../prep/assets";
import { NAV_EVENT, entryNow } from "../../prep/nav";
import { Frame } from "../Frame";
import { Title } from "../parts";
import { decodeScrimLink, type ScrimLinkPayload } from "./link";
import { hrefOfReceiverScrims, readReceiverScrimPlace, receiverOwnsHash, type ReceiverScrimPlace, type ScrimPlace } from "./route";
import { ScrimAllPage } from "./ScrimAllPage";
import { ScrimMapPage } from "./ScrimMapPage";
import { ScrimMaps } from "./ScrimMaps";

type DecodeResult = { ok: true; payload: ScrimLinkPayload } | { ok: false; error: string };

export function ScrimLinkPage({ hash }: { hash: string }) {
  const assets = usePrepAssets();
  const [result, setResult] = useState<DecodeResult | null>(null);
  const [place, setPlace] = useState<ReceiverScrimPlace>(() => readReceiverScrimPlace(window.location.search));
  const [entryId, setEntryId] = useState(entryNow);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    decodeScrimLink(hash).then((res) => {
      if (!cancelled) setResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [hash]);

  useEffect(() => {
    const read = () => {
      if (!receiverOwnsHash(hash, window.location.hash)) return;
      setPlace(readReceiverScrimPlace(window.location.search));
      setEntryId(entryNow());
    };
    window.addEventListener("popstate", read);
    window.addEventListener(NAV_EVENT, read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener(NAV_EVENT, read);
    };
  }, [hash]);

  const linkTo = useCallback(
    (target: ScrimPlace) =>
      hrefOfReceiverScrims(target.view === "map" || target.view === "all" ? target : { view: "maps" }, hash),
    [hash],
  );

  // Settle forms and unknown addresses to all maps without adding a history step, keeping #s=... intact.
  const ready = result !== null && result.ok;
  const want = hrefOfReceiverScrims(place, hash);
  useEffect(() => {
    if (!ready || !receiverOwnsHash(hash, window.location.hash)) return;
    const current = `${window.location.search}${window.location.hash}`;
    if (current !== want) {
      window.history.replaceState(window.history.state, "", want);
    }
  }, [ready, hash, want, entryId]);

  if (!result) {
    return (
      <Frame title="Opponent Scout" kind="state" entry={null} viewOnly>
        <div className="state" role="status">
          <p className="quiet">Opening…</p>
        </div>
      </Frame>
    );
  }

  if (!result.ok) {
    return (
      <Frame title="Opponent Scout" kind="state" entry={null} viewOnly>
        <div className="state" role="alert">
          <Title>{result.error}</Title>
        </div>
      </Frame>
    );
  }

  const { book, made, omitted } = result.payload;
  const notice = omitted ? {
    kind: "saved" as const,
    text: "Memos and videos of " + omitted + " older " + (omitted === 1 ? "scrim" : "scrims") + " are not in this link.",
  } : null;

  if (place.view === "map") {
    return (
      <ScrimMapPage
        map={place.map}
        book={book}
        example={false}
        viewOnly
        linkTo={linkTo}
        unavailableReason={null}
        unreadableNotice={null}
        banner={notice}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
        assets={assets}
        entryId={entryId}
      />
    );
  }

  if (place.view === "all") {
    return (
      <ScrimAllPage
        book={book}
        example={false}
        viewOnly
        sentAt={made}
        linkTo={linkTo}
        unavailableReason={null}
        unreadableNotice={null}
        banner={notice}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
        assets={assets}
        entryId={entryId}
      />
    );
  }

  return (
    <ScrimMaps
      book={book}
      example={false}
      viewOnly
      sentAt={made}
      linkTo={linkTo}
      unavailableReason={null}
      unreadableNotice={null}
      banner={notice}
      assets={assets}
      entryId={entryId}
    />
  );
}
