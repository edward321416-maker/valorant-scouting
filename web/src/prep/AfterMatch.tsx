// After the match: our suggestion next to what happened, misses first. A separate view, not part of the preparation.
import { title } from "../data";
import type { PrepData } from "./model";
import { abilityName, mapTag } from "./model";
import { afterMatch } from "./verdicts";
import { WINDOW_LABELS, windowLabel } from "./windows";

export function AfterMatch({ d }: { d: PrepData }) {
  const { prep, outcome, remOutcome } = d;
  const usId = prep.teams.us.team_id;
  const us = prep.teams.us.name;
  const them = prep.teams.them.name;
  const acts = outcome.veto.actions;
  const sum = afterMatch(prep, outcome, remOutcome.rows);
  const { ourPicks, ourBans, vetoKnown, complete, status } = sum;
  const firstThemBan = acts.find((a) => a.action === "ban" && a.team_id !== null && a.team_id !== usId)?.map;
  const score = (m: (typeof outcome.maps)[number]) => (m.team1_id === usId ? [m.team1_score, m.team2_score] : [m.team2_score, m.team1_score]);
  const pickedBy = (map: string) => {
    if (!vetoKnown) return "";
    const a = acts.find((x) => x.map === map);
    if (!a) return complete ? "decider" : "not on record";
    if (a.action === "decider") return "decider";
    return a.action === "pick" && a.team_id !== null ? `picked by ${a.team_id === usId ? us : them}` : "";
  };
  const rows = remOutcome.rows.filter((r) => r.list === "candidates");
  const chance = rows.filter((r) => r.result === "appeared");
  const back = chance.filter((r) => r.in_25pct);
  const missed = chance.filter((r) => !r.in_25pct);
  const missGroups = [...new Set(missed.map((r) => `${r.player.name}|${r.agent}|${r.map}`))].map((k) => {
    const [p, a, m] = k.split("|");
    const all = chance.filter((r) => r.player.name === p && r.agent === a && r.map === m).length;
    const miss = missed.filter((r) => r.player.name === p && r.agent === a && r.map === m).length;
    return `${p}'s ${title(a)} setup on ${title(m)} changed: ${miss} of ${all} parts showed in under a quarter of the rounds.`;
  });
  return (
    <main className="after">
      <header className="after__head">
        <span className="after__tag">After the match · not part of the preparation</span>
        <h2 tabIndex={-1} data-step-heading>
          What happened: {us} {outcome.series_score[usId]}–{outcome.series_score[prep.teams.them.team_id]} {them}
        </h2>
      </header>
      <div className="after__grid">
        <section>
          <h3>Our suggestion next to the veto</h3>
          <table className="ev">
            <thead>
              <tr>
                <th>Step</th>
                <th>Suggested</th>
                <th>Happened</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Pick</td>
                <td>{sum.pick.suggested}</td>
                <td>
                  {vetoKnown ? ourPicks.map(title).join(", ") : <span className="muted">not recorded</span>}
                  {firstThemBan ? <span className="muted"> ({them} banned {title(firstThemBan)} first)</span> : null}
                </td>
                <td>{sum.pick.verdict}</td>
              </tr>
              <tr>
                <td>Bans</td>
                <td>{sum.bans.suggested}</td>
                <td>{vetoKnown ? ourBans.map(title).join(", ") : <span className="muted">not recorded</span>}</td>
                <td>{sum.bans.verdict}</td>
              </tr>
              <tr>
                <td>Practice</td>
                <td>{sum.practice.suggested}</td>
                <td>{sum.practice.happened}</td>
                <td>{sum.practice.verdict}</td>
              </tr>
            </tbody>
          </table>
          {!vetoKnown ? (
            <p className="after__note muted">The veto of this match is not in the data, so picks and bans cannot be compared.</p>
          ) : !complete ? (
            <p className="after__note muted">
              The veto record of this match is incomplete ({acts.length} {acts.length === 1 ? "step" : "steps"}
              {status === "unexpected" ? ", not in a known veto order" : ""}), so it shows only what is on record and picks and bans are not compared.
            </p>
          ) : null}
          <ul className="after__maps">
            {outcome.maps.map((m) => {
              const [a, b] = score(m);
              const pm = prep.maps.find((x) => x.map === m.map);
              const tag = pm ? mapTag(pm, d) : null;
              return (
                <li key={m.game_number}>
                  Map {m.game_number}: <b>{title(m.map)}</b> {a}–{b} {a > b ? "won" : "lost"} {tag ? <span className={`cls cls--${tag.cls}`}>{tag.label}</span> : null}{" "}
                  <span className="muted small">{pickedBy(m.map)}</span>
                </li>
              );
            })}
          </ul>
          {outcome.maps
            .filter((m) => sum.bannedButPicked.includes(m.map))
            .map((m) => (
              <p key={m.map} className="after__note">
                {title(m.map)} was in our ban list and {us} picked it: {score(m)[0]}–{score(m)[1]}.
              </p>
            ))}
        </section>
        <section>
          <h3>{sum.habits.heading}</h3>
          {sum.habits.table ? (
            <table className="ev">
              <thead>
                <tr>
                  <th>Habit</th>
                  <th className="num">Before</th>
                  <th className="num">In this match</th>
                </tr>
              </thead>
              <tbody>
                {[...missed, ...back].map((r) => (
                  <tr key={`${r.player.id}${r.map}${r.side}${r.ability.key}${r.area}${r.window.index}`} className={r.in_25pct ? "" : "row-miss"}>
                    <td>
                      {r.player.name} · {abilityName(r.ability.name)}{" "}
                      <span className="muted small">
                        {title(r.map)}, {r.area}, {(windowLabel(r.window.index) ?? WINDOW_LABELS[0]).toLowerCase()}
                      </span>
                    </td>
                    <td className="num">{Math.round(r.old_rate * 100)}%</td>
                    <td className="num">
                      {r.new_rounds} of {r.new_eligible} {r.in_25pct ? "✓ came back" : "✗ changed"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {missGroups.map((g) => (
            <p key={g} className="after__note">
              Missed: {g}
            </p>
          ))}
          {sum.habits.noChance ? <p className="muted small">{sum.habits.noChance}</p> : null}
        </section>
      </div>
    </main>
  );
}
