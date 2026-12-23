// The page a player opens from a link: read-only, built only from the link. It loads no coach data and never reads
// or changes saved notes, and there is no way from here into the coach view.
import { useEffect, useState } from "react";
import { usePrepAssets } from "./assets";
import { decodeLink, type LinkPayload } from "./link";
import { PlayerSheet } from "./PlayerPage";

export function LinkPage({ hash }: { hash: string }) {
  const [res, setRes] = useState<{ ok: true; payload: LinkPayload } | { ok: false; error: string } | null>(null);
  const [map, setMap] = useState<string | null>(null);
  const assets = usePrepAssets();
  useEffect(() => {
    let live = true;
    decodeLink(hash).then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, [hash]);
  if (!res) return <p className="ft">Opening…</p>;
  if (!res.ok) {
    return (
      <main className="pp">
        <p className="lp__error" role="alert">
          {res.error}
        </p>
      </main>
    );
  }
  const p = res.payload;
  const made = new Date(`${p.made}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <PlayerSheet
      player={p.player}
      opponent={p.opponent}
      reminders={p.reminders}
      map={map}
      setMap={setMap}
      assets={assets}
      top={
        <span className="muted small">
          {p.match} · from your coach, {made} · read-only
        </span>
      }
    />
  );
}
