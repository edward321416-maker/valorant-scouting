// Small reusable parts shared across path screens: in-page link, breadcrumb, heading, picture stand, grey piece, faces and steps.
import { useLayoutEffect, useRef, useState } from "react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { inPage, navigate, stayAt } from "../prep/nav";
import { retryLostFocus, type RetrySlot } from "./retryFocus.ts";
import { hrefOf } from "./route";
import type { Walk } from "./walk";

/** `stay`: change the address without leaving the screen (no scroll, no focus move): "push" adds a history entry, "replace" takes the
 *  place of the present one. */
export function Go({ href, onClick, stay, restore, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; stay?: "push" | "replace"; /** A way back to what the person had chosen: the focus goes there (nav.ts). */ restore?: boolean }) {
  const go = inPage(() => (stay ? stayAt(href, stay === "replace") : navigate(href, { restore })));
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) go(e);
      }}
      {...rest}
    />
  );
}

export function Crumb({ items }: { items: readonly [string, string | null][] }) {
  return (
    <nav aria-label="Where you are">
      <ol className="crumb">
        {items.map(([label, href]) => (
          <li key={label}>{href ? <Go href={href} restore={href.includes("&open=")}>{label}</Go> : <span aria-current="page">{label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <h1 className="title" tabIndex={-1} data-step-heading="">
      {children}
    </h1>
  );
}

export function Stand({ img, code = "" }: { img?: string | null; code?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImg = Boolean(img) && failed !== img;
  return (
    <span className="stand">
      <span className="stand__pic">
        {showImg && img ? (
          <img src={img} alt="" onError={() => setFailed(img)} />
        ) : code ? (
          <span className="stand__code" aria-hidden="true">
            {code}
          </span>
        ) : null}
      </span>
      <span className="stand__base" />
    </span>
  );
}

export function Piece() {
  return (
    <svg className="piece" viewBox="0 0 24 40" aria-hidden="true">
      <path d="M12 2a6 6 0 0 1 3.7 10.7c1 .3 1.6.9 1.6 1.6 0 .6-.5 1.1-1.3 1.3.3 6 1.6 10.6 4.6 14.3 1.2.6 1.9 1.6 1.9 2.9 0 3.2-4.7 5.2-10.5 5.2S1.5 36 1.5 32.8c0-1.3.7-2.3 1.9-2.9 3-3.7 4.3-8.3 4.6-14.3-.8-.2-1.3-.7-1.3-1.3 0-.7.6-1.3 1.6-1.6A6 6 0 0 1 12 2z" />
    </svg>
  );
}

/** A check (came back) or a cross (did not), on a map mark or in the habit-by-habit list. */
export function Sign({ back, className, label }: { back: boolean; className?: string; label?: string }) {
  const cls = `sign${back ? "" : " sign--no"}${className ? ` ${className}` : ""}`;
  return (
    <span className={cls} role={label ? "img" : undefined} aria-label={label || undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={back ? "M5 12.8l4.6 4.5L19 7.2" : "M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2"} />
      </svg>
    </span>
  );
}

function FaceIcon({ src, fallback }: { src?: string; fallback: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) return <img src={src} alt="" onError={() => setFailed(src)} />;
  return <>{fallback}</>;
}

export function Faces({
  at,
  map,
  habits,
  current,
  assets,
}: {
  at: Walk["at"];
  map: string;
  habits: readonly Habit[];
  current: string | null;
  assets: PrepAssets | null;
}) {
  if (!habits.length) return null;
  return (
    <nav className="faces" aria-label="Players to watch">
      {habits.map((h) => {
        const icon = assets?.agentIcon[h.agent.toLowerCase()];
        return (
          <Go
            key={h.player.id}
            href={hrefOf({ ...at, map, habit: h.player.id })}
            aria-current={h.player.id === current ? "page" : undefined}
            aria-label={h.player.name}
            title={h.player.name}
          >
            {assets ? <FaceIcon src={icon} fallback={h.player.name.charAt(0).toUpperCase()} /> : null}
          </Go>
        );
      })}
    </nav>
  );
}

export function Steps({ back, next, faces, restoreBack }: { back: [string, string]; next?: [string, string] | null; faces?: ReactNode; restoreBack?: boolean }) {
  return (
    <div className="steps">
      <Go className="steps__back" href={back[1]} restore={restoreBack}>
        <span aria-hidden="true">‹</span> {back[0]}
      </Go>
      {faces}
      {next ? (
        <Go className="btn btn--light" href={next[1]}>
          {next[0]} <span aria-hidden="true">›</span>
        </Go>
      ) : null}
    </div>
  );
}

/** The inline notice of a part that waits for match_record.json (spec 5.11, wording provisional): the file and the cause, with
 *  "Try again" where the part would stand. While a new try is on its way the button is off and the line says so. */
export function Retry({ text, retry, busy, role, slot, series }: { text: string; retry: (() => void) | null; busy: boolean; role: "status" | "alert"; slot: RetrySlot; series: string }) {
  const held = useRef<HTMLButtonElement | null>(null);
  const where = useRef({ slot, series });
  where.current = { slot, series };
  // The focus stays on the button while it waits (aria-disabled, not disabled: a disabled button drops the focus). If the whole
  // notice goes while the button holds the focus, that is noted for the screen, which moves it only when the games arrived in the
  // same commit (retryFocus.ts).
  useLayoutEffect(
    () => () => {
      if (held.current && document.activeElement === held.current) retryLostFocus(where.current.slot, where.current.series);
    },
    [],
  );
  return (
    <p className="retry" role={role} aria-busy={busy || undefined}>
      <span className="retry__text">{busy ? "Loading games" : text}</span>
      {retry ? (
        <button type="button" className="retry__btn" ref={held} onClick={busy ? undefined : retry} aria-disabled={busy || undefined}>
          Try again
        </button>
      ) : null}
    </p>
  );
}

/** The three steps at the bottom: the present one has the blue line, one that can be reached is a link, any other plain pale text.
 *  Not shown up to 1000 px. `reach` holds the address of each step, or null. */
export function Way({ at, reach }: { at: 0 | 1 | 2; reach: readonly [string | null, string | null, string | null] }) {
  const names = ["Map veto", "Agent select", "In the rounds"];
  return (
    <nav className="way" aria-label="Steps">
      <ol>
        {names.map((name, i) => (
          <li key={name} className={i === at ? "way__now" : reach[i] ? "way__link" : "way__off"}>
            {i === at ? (
              <span aria-current="step">{name}</span>
            ) : reach[i] ? (
              <Go href={reach[i]!}>{name}</Go>
            ) : (
              <span>{name}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
