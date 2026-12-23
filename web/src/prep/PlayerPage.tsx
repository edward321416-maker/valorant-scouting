// What one Cloud9 player sees: map first, then at most three approved lines. Built only from playerView output, so
// the coach's preview and the page a player opens from a link are the same component with the same words.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { title } from "../data";
import type { PlayerReminder, PlayerScene } from "../reminders/approval";
import { CLIP_S } from "./scenes";
import { OpenOnYouTube, YouTubePlayer } from "./YouTube";
import type { PrepAssets } from "./assets";
import { DISCORD_LIMIT, makePayload, signature, verifiedLink } from "./link";
import { SpotMap } from "./MapView";
import type { PrepData } from "./model";
import { C9_PLAYERS, abilityName, mapName, stageLabel } from "./model";
import { windowLabel } from "./windows";
import type { NotesState } from "./notes";

const whenWords = (side: string, w: number | null, them: string) =>
  `${side === "attack" ? `You defend, ${them} attack` : `You attack, ${them} defend`}${windowLabel(w) ? ` · ${windowLabel(w)!.toLowerCase()}` : ""}`;

export function PlayerSheet(p: {
  player: string;
  opponent: string;
  reminders: PlayerReminder[];
  map: string | null;
  setMap: (m: string) => void;
  assets: PrepAssets | null;
  top: ReactNode;
  below?: ReactNode;
  isExample?: (id: string) => boolean;
}) {
  const { player, opponent: them, reminders } = p;
  const maps = [...new Set([...(p.map ? [p.map] : []), ...reminders.map((r) => r.map)])];
  const map = p.map ?? maps[0] ?? null;
  const rs = reminders.filter((r) => r.map === map);
  // One player at a time, and only on the map it was opened on: another map closes it, and coming back does not reopen it.
  const [watching, setWatching] = useState<string | null>(null);
  const [watchMap, setWatchMap] = useState(map);
  if (watchMap !== map) {
    setWatchMap(map);
    setWatching(null);
  }
  return (
    <main className="pp">
      <div className="pp__top">{p.top}</div>
      <h1 className="pp__name" tabIndex={-1} data-step-heading>
        {player} {map ? <span className="muted">on {mapName(map)}</span> : null}
      </h1>
      {maps.length > 1 ? (
        <nav className="tabs pp__tabs" aria-label="Map">
          {maps.map((m) => (
            <button key={m} className={m === map ? "tab on" : "tab"} onClick={() => p.setMap(m)}>
              {title(m)} <span className="muted">{reminders.filter((r) => r.map === m).length}</span>
            </button>
          ))}
        </nav>
      ) : null}
      {p.below}
      {map ? (
        <div className="pp__body">
          <SpotMap map={map} assets={p.assets} spots={rs.flatMap((r, i) => (r.spot ? [{ n: i + 1, u: r.spot.u, v: r.spot.v, side: r.side }] : []))} />
          {rs.length === 0 ? (
            <p className="muted">No approved reminders for {mapName(map)} yet.</p>
          ) : (
            <ol className="pp__list">
              {rs.map((r, i) => (
                <li key={r.id} className={`pp__item pp__item--${r.side}`}>
                  <span className="pp__n">{i + 1}</span>
                  <div>
                    <p className="pp__when">{whenWords(r.side, r.windowIndex, them)}</p>
                    <p className="pp__text">{r.text}</p>
                    {r.drill ? <p className="pp__drill">Drill: {r.drill}</p> : null}
                    <p className="pp__whose">
                      {r.opponentPlayer}
                      {r.agent ? ` (${title(r.agent)})` : ""}, {abilityName(r.ability)}
                      {r.area ? ` at ${r.area}` : ""}
                      {p.isExample?.(r.id) ? <span className="ex">Example text</span> : null}
                    </p>
                    {r.scene ? <WatchIt s={r.scene} open={watching === r.id} onOpen={() => setWatching(r.id)} /> : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : (
        <p className="muted">No approved reminders yet.</p>
      )}
    </main>
  );
}

/** "▶ Watch it: round 4 vs MIBR · 13 s". YouTube loads only after the tap; the clip stops at its end. */
function WatchIt({ s, open, onOpen }: { s: PlayerScene; open: boolean; onOpen: () => void }) {
  const [again, setAgain] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="wi">
      <button type="button" className="watch watch--big" onClick={() => (open ? setAgain((n) => n + 1) : onOpen())}>
        <i aria-hidden>▶</i> Watch it: round {s.round} vs {s.opponent} · {CLIP_S} s
      </button>
      {open ? (
        <>
          <div className="wi__player">
            <YouTubePlayer video={s.video} start={s.start} end={s.start + CLIP_S} again={again} onProblem={setProblem} title={`Round ${s.round} vs ${s.opponent}`} />
          </div>
          <p className="wi__under small">
            {problem ? <span role="status">{problem} </span> : null}
            <OpenOnYouTube video={s.video} at={s.start} />
          </p>
        </>
      ) : null}
    </div>
  );
}

export const matchLabel = (d: PrepData) => `${d.prep.teams.us.name} vs ${d.prep.teams.them.name} · ${stageLabel(d)}`;
const todayPT = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD

/** "Copy link for OXY", with what the coach needs to know about that link. */
export function CopyLink({ d, notes, player, compact }: { d: PrepData; notes: NotesState; player: string; compact?: boolean }) {
  const [shown, setShown] = useState<{ url: string; sig: string; clipboard: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const reminders = notes.remindersFor(player);
  const sig = signature(reminders);
  const state = notes.linkState(player);
  // A link on screen always matches the player's current reminders: another player, an edit or clearing hides it.
  useEffect(() => {
    setShown(null);
    setError(null);
  }, [player, sig]);
  useEffect(() => {
    if (shown && !shown.clipboard) field.current?.select();
  }, [shown]);
  const blocked =
    notes.save.mode === "example" ? "Links are off in the example: its lines were not written by a coach." : reminders.length === 0 ? `Approve a reminder for ${player} first.` : null;

  const copy = async () => {
    setShown(null);
    setError(null);
    // Read the link back as the player would; a link that does not open is never copied.
    const link = await verifiedLink(makePayload(player, d.prep.teams.them.name, matchLabel(d), todayPT(), reminders));
    if (!link.ok) {
      setError(link.error);
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}${link.hash}`;
    let clipboard = false;
    try {
      await navigator.clipboard.writeText(url);
      clipboard = true;
    } catch {
      clipboard = false; // blocked: show the link to copy by hand; it counts as copied only when the coach copies it
    }
    if (clipboard) notes.markCopied(player, sig);
    setShown({ url, sig, clipboard });
  };

  return (
    <div className={compact ? "cl cl--compact" : "cl"}>
      <div className="cl__row">
        <button type="button" className={compact ? "ghost ghost--inline" : "primary"} disabled={!!blocked} onClick={copy} title={blocked ?? undefined}>
          Copy link for {player}
        </button>
        {state === "changed" ? <span className="cl__stale">Changed since you copied the link</span> : null}
        {shown?.clipboard && state === "current" ? <span className="small muted">Copied</span> : null}
      </div>
      {!compact ? (
        <p className="small muted">
          {blocked ?? "Anyone with the link can read it. After a change, copy a new link."}
        </p>
      ) : null}
      {shown && !shown.clipboard ? (
        <label className="cl__field">
          <span className="small muted">The browser blocked copying. Copy this link:</span>
          <input ref={field} readOnly value={shown.url} onFocus={(e) => e.currentTarget.select()} onCopy={() => notes.markCopied(player, shown.sig)} />
        </label>
      ) : null}
      {error ? (
        <p className="cl__warn small" role="alert">
          ⚠ {error}
        </p>
      ) : null}
      {shown && shown.url.length > DISCORD_LIMIT ? (
        <p className="cl__warn small">This link is {shown.url.length.toLocaleString("en-US")} characters, so it may not fit in one Discord message.</p>
      ) : null}
    </div>
  );
}

/** A quiet "Clear all notes" that asks a second time on the page itself. */
export function ClearNotes({ notes }: { notes: NotesState }) {
  const [asking, setAsking] = useState(false);
  const n = notes.noteCount; // the notes on the page and the ones about vanished habits: clearing removes both
  if (notes.save.mode === "example" || n === 0) return null;
  return asking ? (
    <span className="clear">
      Clear all {n} {n === 1 ? "note" : "notes"} for this match from this browser?{" "}
      <button className="linklike clear__yes" onClick={() => (notes.clearAll(), setAsking(false))}>
        Clear them
      </button>{" "}
      <button className="linklike" onClick={() => setAsking(false)}>
        Keep them
      </button>
    </span>
  ) : (
    <button className="linklike clear" onClick={() => setAsking(true)}>
      Clear all notes
    </button>
  );
}

/** The coach's preview of a player's page, with the link to send. */
export function PlayerPage(p: { d: PrepData; notes: NotesState; assets: PrepAssets | null; player: string; map: string; setMap: (m: string) => void; onBack: () => void; setPlayer: (pl: string) => void }) {
  const { d, notes, player } = p;
  return (
    <PlayerSheet
      player={player}
      opponent={d.prep.teams.them.name}
      reminders={notes.remindersFor(player)}
      map={p.map}
      setMap={p.setMap}
      assets={p.assets}
      isExample={notes.isExample}
      top={
        <>
          <button className="linklike pp__back" onClick={p.onBack}>
            ← Coach view
          </button>
          <nav className="pp__who" aria-label="Player pages">
            {C9_PLAYERS.map((pl) => (
              <button key={pl} className={pl === player ? "chip-btn on" : "chip-btn"} onClick={() => p.setPlayer(pl)}>
                {pl} <span className="muted">{notes.remindersFor(pl).length}</span>
              </button>
            ))}
          </nav>
          <ClearNotes notes={notes} />
        </>
      }
      below={<CopyLink d={d} notes={notes} player={player} />}
    />
  );
}
