import { useEffect, useState } from "react";
import { Go } from "./parts";
import { mapName } from "./names";
import { hrefOf } from "./route";
import type { Start, Team } from "./coachPlan";
import type { ScreenRecord, ScreenSide } from "./screenRecord";
import { browserScrimStore, watchScrims } from "./scrims/store";
import { countRecord } from "./scrims/counts";
import { isScrimMap } from "./scrims/model";

interface StatsProps {
  map: string;
  names: Record<Team, string>;
  record: ScreenRecord | null;
}

function Rate({ side, map, start }: { side: ScreenSide; map: string; start?: Start }) {
  const rate = side.rate(map);
  if (!rate) return <b>{side.missing(map)}</b>;
  if (!start) return <span><b>{rate.pct}%</b> · {rate.games} {rate.games === 1 ? "game" : "games"}</span>;
  const rounds = side.sideRounds(map)?.[start === "Attack" ? "attack" : "defense"];
  if (!rounds || rounds.pct === null) return <b>No round data</b>;
  return <span><b>{rounds.pct}%</b> · {rounds.played} {rounds.played === 1 ? "round" : "rounds"}</span>;
}

export function OwnRecord({ map }: { map: string }) {
  const [record, setRecord] = useState<ReturnType<typeof countRecord> | null>(null);
  useEffect(() => {
    const refresh = () => {
      const own = browserScrimStore().load();
      setRecord(own.ok ? countRecord(own.value.scrims.filter(row => row.map === map)) : null);
    };
    const stop = watchScrims(refresh);
    refresh();
    return stop;
  }, [map]);
  if (!record?.games || !isScrimMap(map)) return null;
  return <Go className="link" href={hrefOf({ scrims: { view: "map", map } })}
    onClick={() => browserScrimStore().show("ours")}>
    Our scrims on {mapName(map)}: {record.won}W-{record.lost}L{record.drawn ? "-" + record.drawn + "D" : ""}
  </Go>;
}

export function RecordPanel({ record, map, names, next }: StatsProps & { next: string }) {
  return <div className="cc-record">
    <div>
      <h2 className="vpanel__title" tabIndex={-1} data-retry-target="panel">{mapName(map)} record</h2>
      {record && <p>Official games · {record.mode === "summary" ? "Public summary" : "Last confirmed five"}</p>}
    </div>
    <div>
      {record && <table>
        <thead><tr><th>Team</th><th>Map wins</th><th>Attack rounds won</th><th>Defense rounds won</th></tr></thead>
        <tbody>{(["them", "us"] as const).map(team => <tr key={team}>
          <th scope="row">{names[team]}</th>
          <td><Rate side={record[team]} map={map} /></td>
          <td><Rate side={record[team]} map={map} start="Attack" /></td>
          <td><Rate side={record[team]} map={map} start="Defense" /></td>
        </tr>)}</tbody>
      </table>}
      <OwnRecord map={map} />
    </div>
    <Go className="cc-outline" href={next}>Next: agents on {mapName(map)} →</Go>
  </div>;
}
