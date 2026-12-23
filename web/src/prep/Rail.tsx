import type React from "react";
// Left rail: the plan and the maps as ONE list. Each map appears once, in the group the plan gives it.
import { mapGroups, type MapGroup } from "./groups";
import type { PrepData, PrepMap } from "./model";
import { CLASS_LABEL, isThin, leftOutNote, mapName, mapTag, pctOf } from "./model";

function Bars({ m, d }: { m: PrepMap; d: PrepData }) {
  const side = (who: string, t: PrepMap["us"], tone: string) => (
    <span className="rr__team" title={`${who}: ${t.rounds_won} of ${t.rounds_played} rounds won on ${t.maps} maps`}>
      <span className="rr__who">{who}</span>
      <span className="rr__track" aria-hidden>
        {t.round_rate !== null ? <span className={`rr__fill rr__fill--${tone}`} style={{ width: `${t.round_rate * 100}%` }} /> : null}
      </span>
      <strong>{pctOf(t.round_rate)}</strong>
      <span className="rr__maps">{t.maps}</span>
    </span>
  );
  return (
    <span className="rr__bars">
      {side(d.prep.teams.us.name, m.us, "us")}
      {side(d.prep.teams.them.name, m.them, "them")}
    </span>
  );
}

function Row({ m, rank, d, active, onOpen, habits }: { m: PrepMap; rank: number | null; d: PrepData; active: boolean; onOpen: () => void; habits: number }) {
  const v = m.veto_this_stage;
  const us = d.prep.teams.us.name;
  const them = d.prep.teams.them.name;
  const both = d.prep.orders.likely_banned.some((x) => x.map === m.map);
  return (
    <li>
      <button className={`rr rr--${mapTag(m, d).cls}${active ? " on" : ""}${isThin(m) ? " rr--thin" : ""}`} onClick={onOpen} aria-pressed={active}>
        <span className="rr__head">
          <span className="rr__rank">{rank ?? ""}</span>
          <span className="rr__name">{mapName(m.map)}</span>
          {isThin(m) ? <span className="rr__thin">thin</span> : null}
          {both ? <span className="rr__both">both often ban</span> : null}
          <span className="rr__habits">{habits ? `${habits} ${habits === 1 ? "habit" : "habits"}` : "no habits"}</span>
        </span>
        <Bars m={m} d={d} />
        <span className="rr__ban">
          {v.them.vetoes_seen + v.us.vetoes_seen === 0 ? (
            "No vetoes counted this stage"
          ) : (
            <>
              {them} banned it {v.them.banned} of {v.them.vetoes_seen}, {us} {v.us.banned} of {v.us.vetoes_seen}
            </>
          )}
        </span>
      </button>
    </li>
  );
}

export function Rail({ d, map, setMap }: { d: PrepData; map: string; setMap: (m: string) => void }) {
  const o = d.prep.orders;
  const byMap = new Map(d.prep.maps.map((m) => [m.map, m]));
  const habitCount = (m: string) => d.cands.candidates.filter((h) => h.map === m).length;
  // Which maps go in which group: ./groups.ts (the backtest uses the same rule).
  const groups = new Map(mapGroups(d.prep).map((g) => [g.group, g.maps]));
  const group = (cls: MapGroup, label: string, ranked: boolean, extra?: React.ReactNode, always = false) => {
    const rows = (groups.get(cls) ?? []).map((x) => byMap.get(x)).filter((m): m is PrepMap => !!m);
    if (!rows.length && !always) return null;
    return (
      <section className={`rg rg--${cls}`} aria-label={label}>
        <h3 className="rg__head">
          {label}
          {extra}
        </h3>
        {rows.length ? <ol>
          {rows.map((m, i) => (
            <Row key={m.map} m={m} rank={ranked ? i + 1 : null} d={d} active={m.map === map} onOpen={() => setMap(m.map)} habits={habitCount(m.map)} />
          ))}
        </ol> : null}
      </section>
    );
  };
  const fallback = o.fallback_pick;
  const left = leftOutNote(d);
  const fallbackRank = fallback ? o.practice_order.findIndex((x) => x.map === fallback.map) : -1;
  return (
    <aside className="rail" aria-label="Plan and maps">
      <p className="rail__key">
        <b>%</b> share of rounds won on earlier maps, then the number of maps. <b>Banned</b>: this stage's vetoes.
      </p>
      {(() => {
        const pickTo = fallback ? (
          <>
            <button className="linklike" onClick={() => setMap(fallback.map)}>
              {mapName(fallback.map)}
            </button>
            {fallbackRank >= 0 ? ` (practice ${fallbackRank + 1}, below)` : null}
          </>
        ) : null;
        // No pick map: the Pick label still shows, with the map to use if one is needed.
        if (d.prep.pool.status === "known" && !groups.get("pick")?.length) {
          return group(
            "pick",
            "Pick",
            false,
            <span className="rail__fallback">
              {" "}
              · No map stands out.{pickTo ? <> If you need one: {pickTo}</> : null}
            </span>,
            true,
          );
        }
        return group(
          "pick",
          "Pick",
          false,
          fallback ? (
            <span className="rail__fallback">
              {" "}
              · If banned:{" "}
              <button className="linklike" onClick={() => setMap(fallback.map)}>
                {mapName(fallback.map)}
              </button>
              {fallbackRank >= 0 ? ` (practice ${fallbackRank + 1}, below)` : null}
            </span>
          ) : undefined,
        );
      })()}
      {group("practice", "Practice, in order", true)}
      {group("ban", "Ban, in order", true)}
      {group("our_usual_bans", `${d.prep.teams.us.name} usually bans`, false)}
      {group("hold", CLASS_LABEL.hold, false)}
      {group("no_recommendation", CLASS_LABEL.hold, false)}
      <p className="rail__pool">
        {d.prep.pool.status === "known" ? (
          <>
            Map pool: {d.prep.pool.maps.length} maps, from the latest complete map veto of {d.prep.pool.stage} before this match, by any two teams of the
            league.
          </>
        ) : (
          <>Map pool unknown: no complete map veto of {d.prep.pool.stage} before this match, so there is no plan. These are the maps either team played.</>
        )}
        {left ? ` ${left}` : null}
      </p>
    </aside>
  );
}
