// Small reusable parts shared across path screens: in-page link, breadcrumb, heading, picture stand, grey piece, faces and steps.
import type { AnchorHTMLAttributes, ReactNode } from "react";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import { inPage, navigate } from "../prep/nav";
import { hrefOf } from "./route";
import type { Walk } from "./walk";

export function Go({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const go = inPage(() => navigate(href));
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
          <li key={label}>{href ? <Go href={href}>{label}</Go> : <span aria-current="page">{label}</span>}</li>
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
  return (
    <span className="stand">
      <span className="stand__pic">
        {img ? (
          <img src={img} alt="" />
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
            {assets ? (icon ? <img src={icon} alt="" /> : h.player.name.charAt(0).toUpperCase()) : null}
          </Go>
        );
      })}
    </nav>
  );
}

export function Steps({ back, next, faces }: { back: [string, string]; next?: [string, string] | null; faces?: ReactNode }) {
  return (
    <div className="steps">
      <Go className="steps__back" href={back[1]}>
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
