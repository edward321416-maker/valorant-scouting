// Outer frame of every path screen: top bar, main screen area, legal footer and "Data and notices" popover.
import { useLayoutEffect, type ReactNode } from "react";
import { stepShown } from "../prep/nav";
import { TEAM_COUNT } from "./names";
import { hrefOf } from "./route";
import { rememberOutsideScrims, ScrimBack } from "./scrims/ScrimBack";
import { Go } from "./parts";
import { FollowDevice, LookSwitch } from "./LookSwitch";

const NOTICE = `Opponent Scout was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.`;

export type ScreenKind = "opponents" | "maps" | "veto" | "rates" | "five" | "habit" | "sheet" | "player" | "after" | "table" | "state" | "scrims";

export function Frame({
  title,
  kind,
  entry,
  bare = false,
  viewOnly = false,
  children,
}: {
  title: string;
  kind: ScreenKind;
  /** History entry id once a real screen is drawn; pass null while loading so focus/scroll waits for the real screen. */
  entry: string | null;
  /** True on a player's link page: no top bar. */
  bare?: boolean;
  /** True on a receiver's view-only scrim link: plain brand, View only label, look switch. */
  viewOnly?: boolean;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    document.title = title;
  }, [title]);

  useLayoutEffect(() => {
    if (entry && !viewOnly && !bare && kind !== "scrims") rememberOutsideScrims();
    if (entry) stepShown(entry);
  });

  return (
    <div className={bare ? "app app--bare" : "app"}>
      {bare ? (
        <FollowDevice />
      ) : (
        <header className="bar">
          {viewOnly ? (
            <span className="bar__home">Opponent Scout</span>
          ) : (
            <Go className="bar__home" href={hrefOf({})}>
              Opponent Scout
            </Go>
          )}
          <span className="bar__right">
            {viewOnly ? (
              <span className="bar__view">View only</span>
            ) : (
              <span className="bar__links">
                <Go className="bar__scrims" href={hrefOf({ scrims: { view: "maps" } })} aria-current={kind === "scrims" ? "page" : undefined}>
                  Our scrims
                </Go>
                <Go className="bar__all" href={hrefOf({ teams: "" })}>
                  All {TEAM_COUNT} teams
                </Go>
              </span>
            )}
            <LookSwitch />
          </span>
        </header>
      )}
      <main className={`screen screen--${kind}`}>
        {kind === "scrims" && !viewOnly && <ScrimBack />}
        {children}
      </main>
      <footer className="legal">
        <p>{NOTICE}</p>
        <button type="button" popoverTarget="about">
          Data and notices
        </button>
      </footer>
      <div className="about" id="about" popover="auto" aria-labelledby="about-title">
        <h2 id="about-title">Data and notices</h2>
        <p>Veto order checked against VCT Pacific SEA Opens 2027 §10.10, Challengers SEA 2026 §10.10, VCT NA Open 2026 rules 45–48 and Esports World Cup 2026 §5.5.1.</p>
        <p>Map pool before the first veto of VCT 2025 Stage 2: announced in the VCT EMEA Stage 2 primer, valorantesports.com, 26 June 2025.</p>
        <p>Match data: GRID hackathon dataset. A match shows only what was known before it; the table of all teams counts every game in the data. Game art and map callouts: valorant-api.com.</p>
        <p>
          Opponent Scout isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone officially involved in
          producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
        </p>
        <p>{NOTICE}</p>
        <button type="button" className="btn" popoverTarget="about" popoverTargetAction="hide">
          Close
        </button>
      </div>
    </div>
  );
}
