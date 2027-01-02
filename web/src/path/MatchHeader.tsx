import type { ReactNode } from "react";
import { PrepSteps } from "./PrepSteps";
import { Crumb, Go } from "./parts";
import { hrefOf, type Place } from "./route";

export function MatchHeader({ us, them, series, step, ready, known, done, status, back, reason }: {
  us: string; them: string; series: string; step: "scout" | Place["coach"];
  ready: boolean; known: boolean; done: boolean; status: string; back?: [string, string]; reason?: ReactNode;
}) {
  const link = (coach?: Place["coach"]) => hrefOf({ match: series, coach });
  return (
    <>
      {step && <PrepSteps step={step} series={series} them={them} done={done} ready={ready} known={known} back={back} reason={reason} />}
      <div className="cc-top">
        <Crumb items={[["Opponents", hrefOf({})], [us + " vs " + them, null]]} />
        <nav aria-label="Match prep">
          <Go href={link()} aria-current={step === "scout" ? "page" : undefined}>Scout</Go>
          {([["veto", "Map veto"], ["prep", "Set prep"], ["brief", "Brief"]] as const).map(([to, name]) =>
            ready && (to === "veto" || done) ?
              <Go key={to} href={link(to)} aria-current={step === to ? "page" : undefined}>{name}</Go> :
              <span key={to} aria-disabled="true">{name}</span>)}
        </nav>
        <span role="status">{status}</span>
      </div>
    </>
  );
}
