import type { MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import type { Habit } from "../prep/habit";
import type { MatchPrep } from "../prep/model";
import type { PathPlayer } from "./matchPath";
import { agentName, mapName, shortTeam } from "./names";
import { Crumb, Go, Retry, Stand, Title } from "./parts";
import { MapRate } from "./MapRate";
import { useScreenRecord } from "./recordAdapter";
import { hrefOf } from "./route";
import type { ScreenSide } from "./screenRecord";

export interface MatchContext {
  entry: MatchEntry;
  prep: MatchPrep;
}

/** A map's last readable composition can include substitutes. Never turn it into the rate's roster. */
function Agents({ map, side, fallback, assets, link }: {
  map: string;
  side?: ScreenSide;
  fallback?: PathPlayer[];
  assets: PrepAssets | null;
  link?: (id: string) => string | null;
}) {
  const fromSide = side?.latestFive(map);
  // F6: In detail mode (side present and fromSide !== null), do not fall back to match_path (different cutoff producer).
  const latest = side ? (fromSide === null ? fallback : fromSide) : fallback;
  if (!latest) {
    return (
      <p className="empty-five">
        {fromSide === null ? `Expected five unavailable in public summary.` : `No verified five on ${mapName(map)}`}
      </p>
    );
  }
  return (
    <ul className="five">
      {latest.map((p) => {
        const agent = agentName(p.agent ?? "");
        const href = link?.(p.id);
        const changed = side ? side.isOtherRoster(p.id) : false;
        const card = (
          <>
            <Stand img={assets?.agentPortrait[agent.toLowerCase()]} code={agent.slice(0, 2)} />
            <b>{agent}</b>
            <span className="five__who" data-name="">{p.name}</span>
            {changed ? <small>Other roster</small> : null}
          </>
        );
        return <li key={p.id} className={changed ? "five__gone" : href ? "five__watch" : undefined}>
          {href ? <Go href={href}>{card}</Go> : card}
        </li>;
      })}
    </ul>
  );
}

export function Composition({ match: { entry, prep }, map, pathFive, assets, links, note }: {
  match: MatchContext;
  map: string;
  pathFive?: PathPlayer[];
  assets: PrepAssets | null;
  links: readonly Habit[];
  note: string | null;
}) {
  const { series } = entry;
  const them = shortTeam(entry.them.name);
  const { record, notice, retry, busy, announce } = useScreenRecord(series, prep);
  const link = (id: string) => links.some((h) => h.player.id === id) ? hrefOf({ match: series, map, habit: id }) : null;
  return (
    <>
      <Crumb items={[["Opponents", hrefOf({})], [them, hrefOf({ match: series, open: map })], [mapName(map), null]]} />
      <div className="composition-title">
        <Title>Expected agents on {mapName(map)}</Title>
        {pathFive ? <Go className="why" href={hrefOf({ match: series, map, show: "why" })}>{them} recent games</Go> : null}
      </div>
      <p>
        {record?.mode === "summary"
          ? `Opponent agents from their last verified game here. Map win rates come from the public summary.`
          : `Agents from each team’s last verified game here. Map win rates use each team’s last confirmed roster.`}
        {note ? ` ${note}` : ""}
      </p>
      <div className="compositions">
        {(["us", "them"] as const).map((key) => {
          const side = record?.[key];
          const team = shortTeam(entry[key].name);
          return (
            <section key={key} aria-label={team}>
              <h2 tabIndex={-1} data-retry-target={key === "us" ? "composition" : undefined}>{team}</h2>
              {side || key === "them" ? <Agents map={map} side={side} fallback={key === "them" ? pathFive : undefined} assets={assets} link={key === "them" ? link : undefined} /> : null}
              {side ? <MapRate team={team} side={side} map={map} /> : key === "us" && notice ? (
                <Retry text={notice.text} retry={notice.retry || busy ? retry : null} busy={busy} role={notice.role} slot="composition" series={series} />
              ) : <p>Map win rate unavailable</p>}
            </section>
          );
        })}
      </div>
      <p className="sr" role="status">{announce}</p>
    </>
  );
}
