import type { RateShare, ScreenSide } from "./screenRecord";

export function Track({ rate }: { rate: RateShare }) {
  const width = rate.won !== undefined ? (100 * rate.won) / rate.games : rate.pct;
  return <span className="win-track" aria-hidden="true"><span style={{ width: `${width}%` }} /></span>;
}

export function MapRate({ team, side, map }: { team: string; side: ScreenSide; map: string }) {
  const rate = side.rate(map);
  const confirmed = side.confirmed();
  const excluded = side.excluded(map);
  return (
    <div className="win-side">
      <strong>{team}</strong>
      {rate ? (
        <>
          <div className="win-number">{rate.pct}%</div>
          <div>
            {rate.games} {rate.games === 1 ? "map" : "maps"}
            {rate.won !== undefined ? ` · ${rate.won}W–${rate.games - rate.won}L` : ""}
          </div>
          <Track rate={rate} />
        </>
      ) : <p>{side.missing(map)}</p>}
      {confirmed ? <small>{confirmed}</small> : null}
      {excluded ? <small>Excluded · {[excluded.others && `${excluded.others} other roster`, excluded.unknown && `${excluded.unknown} unknown`].filter(Boolean).join(" · ")}</small> : null}
    </div>
  );
}
