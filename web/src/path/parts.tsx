// Small reusable parts shared across path screens: in-page link, breadcrumb, heading, picture stand and bottom steps.
import type { ReactNode } from "react";
import { inPage, navigate } from "../prep/nav";

export function Go({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a className={className} href={href} onClick={inPage(() => navigate(href))}>
      {children}
    </a>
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

export function Steps({ back, next }: { back: [string, string]; next?: [string, string] | null }) {
  return (
    <div className="steps">
      <Go className="steps__back" href={back[1]}>
        <span aria-hidden="true">‹</span> {back[0]}
      </Go>
      {next ? (
        <Go className="btn btn--light" href={next[1]}>
          {next[0]} <span aria-hidden="true">›</span>
        </Go>
      ) : null}
    </div>
  );
}
