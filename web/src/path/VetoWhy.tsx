// Why, for the maps (spec 5.4): map win rates, in the groups of the veto screen. Needs match_record.json: until it
// is there the title stands with the notice, and "Try again" is in its place.
import { useMemo } from "react";
import type { MatchEntry } from "../matchLink";
import type { MatchPrep } from "../prep/model";
import { ScoutSteps } from "./PrepSteps";
import { Frame } from "./Frame";
import { mapName, shortTeam } from "./names";
import { Crumb, Retry, Steps, Title } from "./parts";
import { useScreenRecord } from "./recordAdapter";
import { hrefOf } from "./route";
import type { RateShare, RateWord, ScreenRecord, ScreenSide } from "./screenRecord";
import { Track } from "./MapRate";
import { groupsOf } from "./veto.ts";

function Cell({ side, map, share, ahead }: { side: ScreenSide; map: string; share: RateShare | null; ahead: boolean }) {
  if (!share) return <td>{side.missing(map)}</td>;
  return (
    <td>
      <span className={`rate${ahead ? " rate--ahead" : ""}`}>
        <Track rate={share} />
        <span>{share.pct}%</span>
        <small>
          {share.games} {share.games === 1 ? "game" : "games"}
        </small>
      </span>
    </td>
  );
}

const leftOutLine = (team: string, n: number) =>
  `${n} ${n === 1 ? "game" : "games"} of ${team} ${n === 1 ? "is" : "are"} left out: the data does not name all five players.`;

function Table({ entry, prep, record }: { entry: MatchEntry; prep: MatchPrep; record: ScreenRecord }) {
  const us = shortTeam(entry.us.name);
  const them = shortTeam(entry.them.name);
  const groups = groupsOf(prep);
  const words = useMemo(() => new Map<string, RateWord>(prep.maps.map((m) => [m.map, record.word(m.map)])), [prep, record]);
  const unknown = prep.pool.status !== "known";
  const mapNames = useMemo(() => prep.maps.map((m) => m.map), [prep]);
  const mine = record.us.leftOutTotal(mapNames);
  const theirs = record.them.leftOutTotal(mapNames);
  return (
    <>
      <p className="lead">
        {record.mode === "summary"
          ? "Maps won divided by maps played. We compare after 2 games each and call a lead at 5 percentage points."
          : "Maps won divided by maps played with each team’s last confirmed five. We compare after 2 games each and call a lead at 5 percentage points."}
      </p>
      <div className="sheet rates rates--veto">
        <table>
          <colgroup>
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                {prep.as_of.scope.leagues.join(", ")} {prep.as_of.scope.season}
              </th>
              <th scope="col">{them}</th>
              <th scope="col">{us}</th>
              <th scope="col">We say</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              <tr>
                <th scope="rowgroup" colSpan={4}>
                  {g.title}
                </th>
              </tr>
              {g.maps.map((m) => {
                const w = words.get(m)!;
                return (
                  <tr key={m}>
                    <th scope="row">{mapName(m)}</th>
                    <Cell side={record.them} map={m} share={record.them.rate(m)} ahead={w.kind === "them"} />
                    <Cell side={record.us} map={m} share={record.us.rate(m)} ahead={w.kind === "us"} />
                    <td>{w.text}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {unknown ? null : (
        <p className="lead">
          Our pick: a map where we win more and that we don&apos;t usually ban. Our ban: a map where they win more, the ones they pick most first.
        </p>
      )}
      {theirs > 0 || mine > 0 ? (
        <p className="lead">
          {[theirs > 0 ? leftOutLine(them, theirs) : "", mine > 0 ? leftOutLine(us, mine) : ""].filter(Boolean).join(" ")}
        </p>
      ) : null}
    </>
  );
}

export function VetoWhy({ entry, prep, entryId, open }: { open: string | null; entry: MatchEntry; prep: MatchPrep; entryId: string }) {
  const them = shortTeam(entry.them.name);
  const { record, notice, retry, busy, announce } = useScreenRecord(entry.series, prep);
  const vetoHref = hrefOf({ match: entry.series, open });
  return (
    <Frame title={`${them}: why these maps · Opponent Scout`} kind="rates" entry={entryId}>
      <ScoutSteps entry={entry} prep={prep} back={["Scout", vetoHref]} />
      <Crumb items={[["Opponents", hrefOf({})], [them, vetoHref], ["Why we say this", null]]} />
      <Title>Map win rates</Title>
      {record ? <Table entry={entry} prep={prep} record={record} /> : notice ? <Retry text={notice.text} retry={notice.retry || busy ? retry : null} busy={busy} role={notice.role} slot="why" series={entry.series} /> : null}
      <p className="sr" role="status" aria-live="polite">
        {announce}
      </p>
      <Steps restoreBack back={["Maps", vetoHref]} />
    </Frame>
  );
}
