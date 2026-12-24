// A team's page: how does this team play? The conclusion first (one sentence, next to the league), then its maps
// strongest first, its last lineup and what those players repeat.
import { useState } from "react";
import { MapArt } from "../components/MapArt";
import { dayOf, matchHref, prepHome, type MatchEntry } from "../matchLink";
import { abilityIconOf, type PrepAssets } from "../prep/assets";
import { inPage, navigate } from "../prep/nav";
import { teamArt } from "../prep/teamArt";
import type { MapReport, TeamReport } from "../types";
import { currentName, habitsOf, lineupPlayers, readHabit, roleOf, type MapHabit, type Player } from "./habits";
import { boardHref, mapHref } from "./route";
import { bestAndWeakest, compare, day, initials, lineupLine, pct, say, solid, title, type Team, type TeamMap } from "./rules";

const go = (href: string) => inPage(() => navigate(href));
const BASE = import.meta.env.BASE_URL;

function Hero({ t, all }: { t: Team; all: readonly Team[] }) {
  const art = teamArt(t.id);
  const [bad, setBad] = useState(false);
  const pic = art && !bad;
  const c = compare(t, all);
  return (
    <section className="tm-hero">
      <div className={pic ? "tm-hero__id" : "tm-hero__id tm-hero__id--plain"}>
        {pic ? (
          <img src={art.wide} alt="" decoding="async" onError={() => setBad(true)} />
        ) : (
          <span className="tm-hero__ini" aria-hidden>
            {initials(t.name)}
          </span>
        )}
        <div>
          <h1 className="tm-hero__name" tabIndex={-1} data-step-heading>
            {t.name}
          </h1>
          <p className="tm-hero__say">{say(t, all)}</p>
          <p className="tm-hero__facts">
            {t.category} · {t.w} maps won, {t.n - t.w} lost · {day(t.first)} to {day(t.last)}
          </p>
        </div>
      </div>
      <div className="tm-hero__lg">
        <h2>{c.head}</h2>
        {c.rows.map((r) => (
          <div key={r.key} className="tm-rug" title={r.note}>
            <span className="tm-rug__k">{r.label}</span>
            {c.strips ? (
              <span className="tm-rug__t" aria-hidden>
                {r.others.map((x, i) => (
                  <i key={i} style={{ left: `${x.toFixed(1)}%` }} />
                ))}
                <b style={{ left: `${r.at.toFixed(1)}%` }} />
              </span>
            ) : (
              <span className="tm-rug__t tm-rug__t--none" />
            )}
            <span className="tm-rug__v">{pct(r.value)}%</span>
            <span className="tm-rug__r">{r.rank ?? ""}</span>
          </div>
        ))}
        {c.strips ? (
          <div className="tm-rug__ends" aria-hidden>
            <span>lowest</span>
            <span>highest</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function MapCard({ t, m, r, tag, assets, art }: { t: Team; m: TeamMap; r: MapReport | undefined; tag: string | null; assets: PrepAssets | null; art: boolean | null }) {
  const href = mapHref(t.id, m.map);
  const sites = r ? Object.entries(r.plants.sites) : [];
  const total = r?.plants.n_plants ?? 0;
  const top = [...sites].sort((a, b) => b[1] - a[1])[0];
  const comp = r?.comps[0];
  return (
    <li>
      <a className={m.thin ? "tm-mc tm-mc--thin" : "tm-mc"} href={href} onClick={go(href)}>
        <span className="tm-mc__pic">
          {art === null ? null : <MapArt key={String(art)} map={m.map} assets={assets} className="" local={art} />}
          {m.thin ? <span className="tm-mc__tag tm-mc__tag--thin">too few maps</span> : tag ? <span className="tm-mc__tag">{tag}</span> : null}
          <span className="tm-mc__name">{title(m.map)}</span>
        </span>
        <span className="tm-mc__in">
          <span className="tm-mc__rate">
            <b>{pct(m.rate)}%</b>
            <span>
              {m.w} won, {m.n - m.w} lost
            </span>
          </span>
          <span className={m.thin ? "tm-rr tm-rr--soft" : "tm-rr"} aria-hidden>
            <i style={{ width: `${(m.rate * 100).toFixed(1)}%` }} />
          </span>
          {total && top ? (
            <span className="tm-mc__site">
              <span className="tm-nowrap">
                Plants{" "}
                <b>
                  {top[0].toUpperCase()} {pct(top[1] / total)}%
                </b>
              </span>
              <span className="tm-sbar" aria-hidden>
                {sites.map(([k, n]) => (
                  <i key={k} className={k === top[0] ? "tm-on" : undefined} style={{ flex: n }} />
                ))}
              </span>
            </span>
          ) : null}
          {comp && r ? (
            <span className="tm-mc__comp">
              {comp.agents.map((a, i) =>
                assets?.agentIcon[a] ? <img key={`${a}${i}`} src={assets.agentIcon[a]} title={title(a)} alt={title(a)} width={27} height={27} loading="lazy" /> : null,
              )}
              <span>
                {comp.n_games} of {r.n_games}
              </span>
            </span>
          ) : null}
        </span>
      </a>
    </li>
  );
}

function HabitRow({ t, h, assets, players }: { t: Team; h: MapHabit; assets: PrepAssets | null; players: readonly Player[] }) {
  const href = mapHref(t.id, h.map);
  const x = readHabit(h.text);
  const agent = (h.agent ?? x?.agent ?? "").toLowerCase();
  const face = assets?.agentIcon[agent];
  const ability = x ? abilityIconOf(assets, agent, x.ability) : undefined;
  return (
    <li>
      <a className="tm-hb" href={href} onClick={go(href)}>
        <span className="tm-hb__i">
          {face ? <img src={face} alt="" width={44} height={44} loading="lazy" /> : null}
          {ability ? <img src={ability} alt="" width={22} height={22} loading="lazy" /> : null}
        </span>
        {x ? (
          <span>
            <b>
              {currentName(players, x.player)}: {x.ability} from {x.area}
            </b>
            <span className="tm-hb__s">
              {title(h.map)}, {h.side}, {x.when}, on {x.agent}
            </span>
          </span>
        ) : (
          <span>
            <b>{h.text}</b>
            <span className="tm-hb__s">
              {title(h.map)}, {h.side}
            </span>
          </span>
        )}
        <span className="tm-hb__n">
          <b>{pct(h.n / h.of)}%</b>
          {h.n} of {h.of} rounds
        </span>
      </a>
    </li>
  );
}

export function TeamPage({
  t,
  all,
  report,
  assets,
  art,
  prep,
  failed = false,
}: {
  t: Team;
  all: readonly Team[];
  /** The team file, null while it loads (or when it failed: the page says so above). */
  report: TeamReport | null;
  assets: PrepAssets | null;
  art: boolean | null;
  /** The way into match prep: this team's match, Cloud9's own page, or none. */
  prep: { side: "us" | "them"; entry: MatchEntry | null; own: boolean } | null;
  /** The team file failed to load (the message is above): no players and habits, rather than "Loading…". */
  failed?: boolean;
}) {
  const s = solid(t);
  const order = [...s, ...t.maps.filter((m) => m.thin).sort((a, b) => b.n - a.n)];
  const two = bestAndWeakest(t);
  const byMap = new Map((report?.maps ?? []).map((m) => [m.map, m]));
  const ids = t.lineup?.player_ids ?? [];
  const players = report ? lineupPlayers(report.maps, ids, t.lineup?.names ?? []) : [];
  const habits = report ? habitsOf(report, new Set(players.flatMap((p) => p.names))) : [];
  const back = boardHref(t.category);
  const them = prep?.side === "them" ? prep.entry : null;
  const line = lineupLine(t);
  return (
    <main>
      <div className="tm-top">
        <a className="tm-back" href={back} onClick={go(back)}>
          ‹ All teams
        </a>
        {them ? (
          <>
            <span className="tm-note">
              Match prep uses only the {them.them.maps} {them.them.maps === 1 ? "map" : "maps"} before {dayOf(them.cutoff_utc)}
            </span>
            <a className="cta" href={matchHref(them, null, BASE, prep!.own)}>
              Prepare {them.us.name} vs {t.name}
            </a>
          </>
        ) : prep?.side === "us" ? (
          <a className="cta" href={prepHome(BASE)} style={{ marginLeft: "auto" }}>
            Choose an opponent
          </a>
        ) : null}
      </div>
      <Hero key={t.id} t={t} all={all} />

      <section className="tm-sec">
        <header className="tm-sec__h">
          <h2>Maps, strongest first</h2>
          <p>% of rounds won, where they plant the spike, and the five agents they use most. Open a map for the details.</p>
        </header>
        <ol className="tm-maps">
          {order.map((m) => (
            <MapCard
              key={m.map}
              t={t}
              m={m}
              r={byMap.get(m.map)}
              tag={two && m === two.best ? "Best map" : two && m === two.weakest ? "Weakest map" : null}
              assets={assets}
              art={art}
            />
          ))}
        </ol>
      </section>

      {failed ? null : (
      <section className="tm-sec tm-two">
        <div>
          <header className="tm-sec__h">
            <h2>Players</h2>
            {line ? <p>{line}</p> : null}
          </header>
          {!report ? (
            <p className="muted">Loading…</p>
          ) : players.length ? (
            <ul className="tm-list">
              {players.map((p) => {
                const top = p.agents.slice(0, 4);
                const face = top[0] ? assets?.agentIcon[top[0].agent] : undefined;
                const role = assets ? roleOf(p, assets.agentRole) : null;
                return (
                  <li key={p.id} className="tm-pl">
                    {face ? <img src={face} alt="" width={44} height={44} loading="lazy" /> : <i aria-hidden />}
                    <span className="tm-pl__n">
                      {p.name}
                      {role ? <span className="tm-pl__r">{role}</span> : null}
                    </span>
                    <span className="tm-pl__a">
                      {top.map((a) => (
                        <span key={a.agent} title={title(a.agent)}>
                          {assets?.agentIcon[a.agent] ? <img src={assets.agentIcon[a.agent]} alt={title(a.agent)} width={26} height={26} loading="lazy" /> : title(a.agent)}
                          {a.n}
                        </span>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">No lineup in the data.</p>
          )}
        </div>
        <div>
          <header className="tm-sec__h">
            <h2>What they repeat</h2>
            <p>Same player, same ability, same place</p>
          </header>
          {!report ? (
            <p className="muted">Loading…</p>
          ) : habits.length ? (
            <ul className="tm-list">
              {habits.map((h) => (
                <HabitRow key={`${h.map}-${h.id}`} t={t} h={h} assets={assets} players={players} />
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing repeats in 3 or more games yet.</p>
          )}
        </div>
      </section>
      )}
    </main>
  );
}
