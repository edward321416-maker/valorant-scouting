// After the match: which habits came back (view=after) and the habit-by-habit numbers (&show=why).
import type { CSSProperties } from "react";
import { dayOf, type MatchEntry } from "../matchLink";
import type { PrepAssets } from "../prep/assets";
import { habitId } from "../prep/noteSync";
import { afterMaps, againWords, chanceLine, hadChance, noChance, type AfterMap, type Judged } from "./after";
import { Frame } from "./Frame";
import { doesLine } from "./habitWords";
import { MapGround, Mark, n2 } from "./MapPicture";
import { LARGER, layFaces } from "./marks";
import { FLAT, modelOf } from "./models";
import { dayKey, mapName, shortTeam } from "./names";
import { Crumb, Go, Sign, Steps, Title } from "./parts";
import { hrefOf } from "./route";

function WholeMap({ item, assets }: { item: AfterMap; assets: PrepAssets | null }) {
  const ground = modelOf(item.map) ?? FLAT;
  const k = Math.round(ground.k * LARGER * 1000) / 1000;
  const label = mapName(item.map);

  let content = null;
  let minimap: string | null = null;

  // Marks wait for assets so agent faces (and flat-map minimaps and site letters) are ready on first draw.
  if (assets) {
    const geo = assets.maps[item.map];
    minimap = geo?.minimap ?? null;
    const sites = ground.sites ?? (geo?.sites ?? []).map((s) => ({ letter: s.letter, x: s.u * 100, y: s.v * 100 }));
    const layout = layFaces({
      ...ground,
      k,
      sites,
      people: item.marks.map(({ habit: h }) => ({ foot: ground.at(h.spot!.u, h.spot!.v), name: h.player.name })),
    });
    // Nearer players (larger foot.y) stand in front of farther ones.
    const people = item.marks
      .map(({ habit, result }, i) => ({ habit, result, ...layout.people[i] }))
      .sort((a, b) => a.foot.y - b.foot.y);
    content = (
      <>
        {layout.sites.map((s) => (
          <span key={s.letter} className="spot__site" style={{ left: `${n2(s.x)}%`, top: `${n2(s.y / ground.tall)}%` }}>
            {s.letter}
          </span>
        ))}
        {people.map((p) => (
          <Mark
            key={habitId(p.habit)}
            foot={p.foot}
            face={p.face}
            tall={ground.tall}
            faceIcon={assets.agentIcon[p.habit.agent.toLowerCase()]}
            fallback={p.habit.player.name.charAt(0).toUpperCase()}
            label={p.label}
            place={p.habit.player.name}
            not={p.result.is !== "back"}
          >
            {hadChance(p.result) ? <Sign back={p.result.is === "back"} className="mark__sign" /> : null}
          </Mark>
        ))}
      </>
    );
  }

  return (
    <li className="whole">
      <MapGround map={item.map} k={k} ariaLabel={item.says} minimap={minimap}>
        {content}
      </MapGround>
      <h2>
        {label}
        {item.line ? (
          <>
            {" "}
            <span>{item.line}</span>
          </>
        ) : null}
      </h2>
    </li>
  );
}

export function After({
  entry,
  judged,
  why,
  hasMaps,
  assets,
  entryId,
}: {
  entry: MatchEntry;
  judged: readonly Judged[];
  why: boolean;
  hasMaps: boolean;
  assets: PrepAssets | null;
  entryId: string;
}) {
  const them = shortTeam(entry.them.name);
  const mapsHref = hrefOf({ match: entry.series });
  const afterHref = hrefOf({ match: entry.series, view: "after" });
  const day = dayOf(entry.cutoff_utc);
  const date = <time dateTime={dayKey(entry.cutoff_utc)}>{day}</time>;

  if (why) {
    return (
      <Frame title={`Did it come true? Why · ${them} · Opponent Scout`} kind="after" entry={entryId}>
        <Crumb
          items={[
            ["Opponents", hrefOf({})],
            [them, mapsHref],
            ["After the match", afterHref],
            ["Why we say this", null],
          ]}
        />
        <Title>How often, before and on the day</Title>
        <section className="sheet again" aria-label="Habit by habit">
          <p className="again__head" aria-hidden="true">
            <span>Before</span>
            {date}
          </p>
          <ol>
            {judged.map((x) => {
              const { habit: h, result: r } = x;
              const icon = assets?.agentIcon[h.agent.toLowerCase()];
              return (
                <li key={habitId(h)}>
                  <Go href={hrefOf({ match: entry.series, map: h.map, habit: h.player.id })}>
                    {icon ? <img src={icon} alt="" /> : null}
                    <span>
                      {`${h.player.name} ${doesLine(h)}`}
                      <small>{mapName(h.map)}</small>
                    </span>
                  </Go>
                  <b>
                    <span className="sr">Before</span> {h.rounds_seen} of {h.eligible_rounds} rounds
                  </b>
                  {hadChance(r) ? (
                    <>
                      <b>
                        <span className="sr">{day}</span> {r.rounds} of {r.of} rounds
                      </b>
                      <Sign back={r.is === "back"} label={r.is === "back" ? "Did it again" : "Did not do it again"} />
                    </>
                  ) : (
                    <b className="again__none">
                      <span className="sr">{day}</span> {noChance(x)}
                    </b>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
        <Steps back={["Back", afterHref]} />
      </Frame>
    );
  }

  const maps = afterMaps(judged);
  const next: [string, string] = hasMaps
    ? ["And the maps?", hrefOf({ match: entry.series, view: "after-maps" })]
    : ["Next opponent", hrefOf({})];

  return (
    <Frame title={`Did it come true? · ${them} · Opponent Scout`} kind="after" entry={entryId}>
      <Crumb items={[["Opponents", hrefOf({})], [them, mapsHref], ["After the match", null]]} />
      <Title>
        On {date}, {againWords(judged)}
      </Title>
      <p className="lead">{chanceLine(judged)}</p>
      <ul className="wholes" style={{ "--n": maps.length } as CSSProperties}>
        {maps.map((item) => (
          <WholeMap key={item.map} item={item} assets={assets} />
        ))}
      </ul>
      <Steps
        back={["Maps", mapsHref]}
        next={next}
        faces={
          <div className="steps__mid">
            <Go className="why" href={hrefOf({ match: entry.series, view: "after", show: "why" })}>
              Why we say this
            </Go>
          </div>
        }
      />
    </Frame>
  );
}
