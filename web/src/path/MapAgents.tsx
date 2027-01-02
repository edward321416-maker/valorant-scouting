import { useState } from "react";
import type { PrepAssets } from "../prep/assets";
import type { MatchContext } from "./Composition";
import { mapName, shortTeam } from "./names";
import { Go, Retry, Title } from "./parts";
import { hrefOf } from "./route";
import { useScreenRecord } from "./recordAdapter";
import { momentOf } from "./eligible";
import { useCoachSheets } from "./useCoachDraft";
import { planOf } from "./coachSheet";
import { playable, simulate, vetoActionLabel } from "./coachPlan";
import { removeExamples } from "./coachPractice";
import { Landscape } from "./CoachCards";
import { OpponentCard } from "./CoachPrep";
import { MatchHeader } from "./MatchHeader";
import { PracticeCard } from "./PracticeCard";
import { isScrimMap, type Tier } from "./scrims/model";

export function MapAgents({ match: { entry, prep }, map, assets, recent }: {
  match: MatchContext; map: string; assets: PrepAssets | null; recent: boolean;
}) {
  const { series } = entry;
  const opponent = shortTeam(entry.them.name);
  const { record, notice, retry, busy, announce } = useScreenRecord(series, prep);
  const pool = prep.maps.map(m => m.map);
  const ready = playable(prep.pool, pool);
  const { book, save, status } = useCoachSheets({
    series, us: entry.us.id, them: entry.them.id, cutoff: momentOf(entry.cutoff_utc), pool: ready ? pool : [],
  });
  const plan = planOf(book[book.active], pool);
  const [tier, setTier] = useState<Tier>("Main");
  return <div className="cc cc-map-agents">
    <MatchHeader us={shortTeam(entry.us.name)} them={opponent} series={series} step="scout" ready={ready} known={prep.pool.status === "known"}
      done={simulate(plan, pool).done} status={status} back={["Scout", hrefOf({ match: series, open: map })]} />
    <div className="cc-heading">
      <Title>{mapName(map)} · Agents</Title>
      <span>Official games and local scrims</span>
      {ready ? <Go className="cc-action" href={hrefOf({ match: series, coach: "veto" })}>
        {vetoActionLabel(plan, book.active)} →
      </Go> : <strong>Simulation needs a confirmed seven-map pool.</strong>}
    </div>
    <Landscape assets={assets} map={map} />
    {notice && <Retry text={notice.text} retry={notice.retry || busy ? retry : null} busy={busy}
      role={notice.role} slot="composition" series={series} />}
    <div className="cc-pair" tabIndex={-1} data-retry-target="composition">
      <OpponentCard map={map} assets={assets} record={record} pending={notice?.role === "status"} opponent={opponent} counts />
      <PracticeCard key={tier} map={map} tier={tier} assets={assets} switchTier={setTier}
        useOurs={() => save(removeExamples(book))} />
    </div>
    <div className="cc-links">
      <Go className="link" href={hrefOf({ match: series, open: map })} restore>← Back to map stats</Go>
      {recent && <Go className="link" href={hrefOf({ match: series, map, show: "why" })}>{opponent} recent games</Go>}
      {isScrimMap(map) && <Go className="cc-outline" href={hrefOf({ scrims: { view: "map", map } })}>Open {mapName(map)} scrims →</Go>}
    </div>
    <p className="sr" role="status">{announce}</p>
  </div>;
}
