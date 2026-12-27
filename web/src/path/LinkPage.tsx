// Player's page opened from a #p=... link: bare frame, no match data loaded, no saved lines read or written.
import { useEffect, useState } from "react";
import { usePrepAssets } from "../prep/assets";
import { decodeLink, type LinkPayload } from "../prep/link";
import { Frame } from "./Frame";
import { Todo } from "./Todo";
import { fromCoach, toDo } from "./lineWords";
import { Title } from "./parts";

type DecodeResult = { ok: true; payload: LinkPayload } | { ok: false; error: string };

export function LinkPage({ hash }: { hash: string }) {
  const assets = usePrepAssets();
  const [result, setResult] = useState<DecodeResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    decodeLink(hash).then((res) => {
      if (!cancelled) setResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [hash]);

  if (!result) {
    return (
      <Frame title="Opponent Scout" kind="state" entry={null} bare>
        <div className="state" role="status">
          <p className="quiet">Opening…</p>
        </div>
      </Frame>
    );
  }

  if (!result.ok) {
    return (
      <Frame title="Opponent Scout" kind="state" entry={null} bare>
        <div className="state" role="alert">
          <Title>{result.error}</Title>
        </div>
      </Frame>
    );
  }

  const p = result.payload;
  const heading = toDo(p.player, p.reminders.length);
  return (
    <Frame title={`${heading} · Opponent Scout`} kind="player" entry={null} bare>
      <p className="say__when">{fromCoach(p.opponent, p.match)}</p>
      <Title>{heading}</Title>
      <Todo list={p.reminders} them={p.opponent} assets={assets} />
    </Frame>
  );
}
