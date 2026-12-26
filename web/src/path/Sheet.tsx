// Sheet for our players (view=sheet) and the coach's preview of one player's page (&player=).
import { useEffect, useRef, useState } from "react";
import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { mapGroups } from "../prep/groups";
import type { Habit } from "../prep/habit";
import { DISCORD_LIMIT, makePayload, signature, verifiedLink } from "../prep/link";
import type { MatchPrep } from "../prep/model";
import { C9_PLAYERS } from "../prep/names";
import { habitId } from "../prep/noteSync";
import type { PlayerReminder } from "../reminders/approval";
import { Cut } from "./Cut.tsx";
import { Frame } from "./Frame";
import { Todo } from "./Todo";
import { habitsOn } from "./habits";
import {
  NOT_SAVED,
  aboutLine,
  doubtsLine,
  fromCoach,
  goneLine,
  longLink,
  matchLabel,
  toDo,
  unreadLine,
} from "./lineWords";
import { aboutOf, inPathOrder, inRows } from "./lines";
import type { MatchPath } from "./matchPath";
import { dayKey, mapName, shortTeam } from "./names";
import { Crumb, Go, Steps, Title } from "./parts";
import { hrefOf, type AfterView } from "./route";
import { shelfOf } from "./shelf";
import type { Lines } from "./useLines";

const LINK_STATUS = { never: "", current: "Copied", changed: "Changed since you copied it" } as const;

const focusTitle = () => document.querySelector<HTMLElement>("[data-step-heading]")?.focus({ preventScroll: true });

interface CopyFeedback {
  url: string;
  sig: string;
  clipboard: boolean;
}

function useCopyLink(
  player: string,
  opponent: string,
  label: string,
  reminders: readonly PlayerReminder[],
  lines: Lines,
) {
  const [shown, setShown] = useState<CopyFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const sig = signature(reminders);

  // Anything shown under a row or head always belongs to the current lines: any change hides it.
  useEffect(() => {
    setShown(null);
    setError(null);
  }, [player, sig]);

  useEffect(() => {
    if (shown && !shown.clipboard) fieldRef.current?.select();
  }, [shown]);

  const copy = async () => {
    setShown(null);
    setError(null);
    const made = dayKey(new Date().toISOString());
    const res = await verifiedLink(makePayload(player, opponent, label, made, reminders));
    if (!res.ok) {
      setError(res.error);
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}${res.hash}`;
    let clipboard = false;
    try {
      await navigator.clipboard.writeText(url);
      clipboard = true;
    } catch {
      clipboard = false;
    }
    if (clipboard) lines.markCopied(player, sig);
    setShown({ url, sig, clipboard });
  };

  const state = lines.linkState(player);
  const more = (
    <>
      {shown && !shown.clipboard ? (
        <p className="row__more">
          <label>
            The browser blocked copying. Copy this link:
            <input
              ref={fieldRef}
              readOnly
              value={shown.url}
              onFocus={(e) => e.currentTarget.select()}
              onCopy={() => lines.markCopied(player, shown.sig)}
            />
          </label>
        </p>
      ) : null}
      {error ? (
        <p className="row__more" role="alert">
          {error}
        </p>
      ) : null}
      {shown && shown.url.length > DISCORD_LIMIT ? <p className="row__more">{longLink(shown.url.length)}</p> : null}
    </>
  );

  return { copy, state, more };
}

function PlayerRowGroup({
  player,
  reminders,
  pageHref,
  screenHref,
  isExample,
  opponent,
  label,
  lines,
  assets,
}: {
  player: string;
  reminders: readonly PlayerReminder[];
  pageHref: string;
  screenHref: (id: string) => string | null;
  isExample: boolean;
  opponent: string;
  label: string;
  lines: Lines;
  assets: PrepAssets | null;
}) {
  const { copy, state, more } = useCopyLink(player, opponent, label, reminders, lines);

  if (reminders.length === 0) {
    return (
      <div className="row row--none">
        <h2>{player}</h2>
        <p className="quiet">Nothing yet.</p>
      </div>
    );
  }

  return (
    <>
      {inRows(reminders).map((rowLines, i) => (
        <div key={i} className={i ? "row row--more" : "row"}>
          <h2 aria-hidden={i ? true : undefined}>{i ? player : <Go href={pageHref}>{player}</Go>}</h2>
          <ul>
            {rowLines.map((r) => {
              const href = screenHref(r.id);
              const content = (
                <>
                  <Cut line={r} wide={false} assets={assets} />
                  <span className="card__say">
                    <span>{aboutLine(r)}</span>
                    <b>{r.text}</b>
                    {href ? null : (
                      <button
                        type="button"
                        onClick={() => {
                          lines.takeOff(r.id);
                          focusTitle();
                        }}
                      >
                        Take it off
                      </button>
                    )}
                  </span>
                </>
              );
              return (
                <li key={r.id}>
                  {href ? (
                    <Go className="card" href={href}>
                      {content}
                    </Go>
                  ) : (
                    <div className="card">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {i ? null : (
            <>
              <div className="row__link">
                {isExample ? (
                  <Go className="link" href={pageHref}>
                    See their page
                  </Go>
                ) : (
                  <>
                    <button type="button" className="link" onClick={copy}>
                      Copy link
                    </button>
                    <small role="status">{LINK_STATUS[state]}</small>
                  </>
                )}
              </div>
              {more}
            </>
          )}
        </div>
      ))}
    </>
  );
}

function PlayerPreview({
  entry,
  player,
  label,
  list,
  nextPlayer,
  lines,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  player: string;
  label: string;
  list: readonly PlayerReminder[];
  nextPlayer: string | null;
  lines: Lines;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const mapsHref = hrefOf({ match: entry.series });
  const sheetHref = hrefOf({ match: entry.series, view: "sheet" });
  const { copy, state, more } = useCopyLink(player, entry.them.name, label, list, lines);

  return (
    <Frame title={`${player}'s page · ${them} · Opponent Scout`} kind="player" entry={entryId}>
      <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], ["Sheet", sheetHref], [player, null]]} />
      <div className="head">
        <div>
          <p className="say__when">{fromCoach(entry.them.name, label)}</p>
          <Title>{toDo(player, list.length)}</Title>
        </div>
        {lines.isExample ? (
          <p className="quiet">Example lines. Links work with your own.</p>
        ) : (
          <div className="row__link">
            <button type="button" className="btn btn--us" onClick={copy}>
              Copy link
            </button>
            <small role="status">{LINK_STATUS[state]}</small>
          </div>
        )}
      </div>
      {more}
      <Todo list={list} them={them} assets={assets} />
      <Steps
        back={["Sheet", sheetHref]}
        next={nextPlayer ? [`Next: ${nextPlayer}`, hrefOf({ match: entry.series, view: "sheet", player: nextPlayer })] : null}
      />
    </Frame>
  );
}

export function Sheet({
  entry,
  prep,
  path,
  habits,
  player,
  after,
  lines,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  prep: MatchPrep;
  path: MatchPath | null;
  habits: readonly Habit[];
  player: string | null;
  after: AfterView | null;
  lines: Lines;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const [askingClear, setAskingClear] = useState(false);
  const [returnFocusClear, setReturnFocusClear] = useState(false);
  const keepBtnRef = useRef<HTMLButtonElement>(null);
  const clearBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (askingClear) keepBtnRef.current?.focus();
  }, [askingClear]);

  useEffect(() => {
    if (!returnFocusClear) return;
    clearBtnRef.current?.focus();
    setReturnFocusClear(false);
  }, [returnFocusClear]);

  const them = shortTeam(entry.them.name);
  const mapsHref = hrefOf({ match: entry.series });
  const label = matchLabel(entry.us.name, entry.them.name, entry.cutoff_utc);

  const sh = shelfOf(mapGroups(prep));
  const maps = sh.all ?? sh.groups.flatMap((g) => g.maps);
  const screens = maps.flatMap((m) => habitsOn(m, path, habits));
  const screenById = new Map(screens.map((h) => [habitId(h), h]));
  const screenHref = (id: string): string | null => {
    const h = screenById.get(id);
    return h ? hrefOf({ match: entry.series, map: h.map, habit: h.player.id }) : null;
  };

  const linesOf = (p: string) => inPathOrder(lines.of(p), maps, path);

  if (player) {
    const withLines: readonly string[] = C9_PLAYERS.filter((p) => linesOf(p).length > 0);
    const idx = withLines.indexOf(player);
    const nextPlayer = idx >= 0 && idx + 1 < withLines.length ? withLines[idx + 1] : null;
    return (
      <PlayerPreview
        entry={entry}
        player={player}
        label={label}
        list={linesOf(player)}
        nextPlayer={nextPlayer}
        lines={lines}
        assets={assets}
        entryId={entryId}
      />
    );
  }

  const byPlayer = C9_PLAYERS.map((p) => ({ player: p, list: linesOf(p) }));
  const hasAnyLine = byPlayer.some((x) => x.list.length > 0);
  const hasOwnActivity = !lines.isExample && (hasAnyLine || lines.doubts.length > 0 || lines.gone > 0);

  const orderedDoubts = inPathOrder(
    lines.doubts.map((d) => ({ ...d, id: d.note.id, map: d.note.map })),
    maps,
    path,
  );
  const unread = unreadLine(lines.save.unreadable, lines.save.broken);
  const showNotSaved = !lines.isExample && !lines.save.kept && hasOwnActivity;
  const showDoubts = !lines.isExample && orderedDoubts.length > 0;
  const showGone = !lines.isExample && lines.gone > 0;
  const hasNotices = showNotSaved || unread !== null || showDoubts || showGone;

  const mid = lines.isExample ? (
    <div className="steps__mid">
      <span>Example lines.</span>
      <button
        type="button"
        className="why"
        onClick={() => {
          lines.startEmpty();
          focusTitle();
        }}
      >
        Start with an empty sheet
      </button>
    </div>
  ) : hasOwnActivity ? (
    <div className="steps__mid">
      {askingClear ? (
        <>
          <span>Clear all your lines for this match?</span>
          <button
            type="button"
            className="why"
            onClick={() => {
              lines.clear();
              setAskingClear(false);
              focusTitle();
            }}
          >
            Clear them
          </button>
          <button
            ref={keepBtnRef}
            type="button"
            className="why"
            onClick={() => {
              setAskingClear(false);
              setReturnFocusClear(true);
            }}
          >
            Keep them
          </button>
        </>
      ) : (
        <button ref={clearBtnRef} type="button" className="why" onClick={() => setAskingClear(true)}>
          Clear all lines
        </button>
      )}
    </div>
  ) : null;

  return (
    <Frame title={`What each player does · ${them} · Opponent Scout`} kind="sheet" entry={entryId}>
      <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], ["Sheet", null]]} />
      <div className="head">
        <Title>What each player does</Title>
        {hasAnyLine ? (
          <button type="button" className="btn" onClick={() => window.print()}>
            Print
          </button>
        ) : null}
      </div>
      {hasNotices ? (
        <div className="notices">
          {showNotSaved ? <p>{NOT_SAVED}</p> : null}
          {unread !== null ? <p>{unread}</p> : null}
          {showDoubts ? (
            <p>
              <span>{doubtsLine(orderedDoubts.length)}</span>
              {orderedDoubts.map((d) => {
                const href = screenHref(d.note.id);
                const about = aboutLine(aboutOf(d.note));
                return href ? (
                  <Go key={d.note.id} href={href}>
                    {about}
                  </Go>
                ) : (
                  <span key={d.note.id}>
                    {about}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        lines.remove(d.note.id);
                        focusTitle();
                      }}
                    >
                      Remove
                    </button>
                  </span>
                );
              })}
            </p>
          ) : null}
          {showGone ? (
            <p>
              <span>{goneLine(lines.gone)}</span>
              <button
                type="button"
                onClick={() => {
                  lines.removeGone();
                  focusTitle();
                }}
              >
                Remove
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      <section className="sheet paper" aria-label="Lines for the players">
        {hasAnyLine ? (
          <>
            <p className="paper__match">
              {label}
              {lines.isExample ? " · example lines" : ""}
            </p>
            {byPlayer.map(({ player: p, list }) => (
              <PlayerRowGroup
                key={p}
                player={p}
                reminders={list}
                pageHref={hrefOf({ match: entry.series, view: "sheet", player: p })}
                screenHref={screenHref}
                isExample={lines.isExample}
                opponent={entry.them.name}
                label={label}
                lines={lines}
                assets={assets}
              />
            ))}
          </>
        ) : (
          <div className="blank">
            <p className="lead">No lines yet. Open a player to watch and press “Tell a player”.</p>
            {screens[0] ? (
              <Go className="btn" href={hrefOf({ match: entry.series, map: screens[0].map, habit: screens[0].player.id })}>
                Open {screens[0].player.name} on {mapName(screens[0].map)}
              </Go>
            ) : null}
            {lines.canShowExample ? (
              <button
                type="button"
                className="why"
                onClick={() => {
                  lines.showExample();
                  focusTitle();
                }}
              >
                See the example
              </button>
            ) : null}
          </div>
        )}
      </section>
      <Steps
        back={["Maps", mapsHref]}
        next={after ? ["Did it come true?", hrefOf({ match: entry.series, view: after })] : null}
        faces={mid}
      />
    </Frame>
  );
}
