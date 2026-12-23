// What happened in the target match, for a candidate list built BEFORE it. Kept apart from candidates.mjs on purpose:
// this file's output is for checking the filter only and must never reach the reminder files or the filtered data folder.
export const MIN_CHANCE_ELIG = 8; // eligible rounds in the new match for a candidate to count as a chance
export const MIN_APPEARED_SHARE = 0.25; // "came back": the setup shows in at least this share of rounds

const comboOf = (c) => `${c.ability.key}|${c.ability.slot}|${c.area}|${c.window.index}`;

/**
 * @param {{candidates:object[], near_misses:object[]}} file a reminder_candidates file
 * @param {{map:string, players:{player_id:string, agent:string, side:string, elig:number, combos:Record<string,number>}[]}[]} games the target match, aggregated
 */
export function buildOutcome(file, games) {
  const judge = (c) => {
    const played = games.filter((g) => g.map === c.map);
    if (!played.length) return { result: "map not played" };
    const rows = played.flatMap((g) => g.players).filter((p) => p.player_id === c.player.id && p.agent === c.agent && p.side === c.side);
    if (!rows.length) return { result: "no chance (other agent or side)" };
    const elig = rows.reduce((a, p) => a + p.elig, 0);
    if (elig < MIN_CHANCE_ELIG) return { result: `no chance (${elig} eligible rounds)` };
    const n = rows.reduce((a, p) => a + (p.combos[comboOf(c)] ?? 0), 0);
    return { result: n > 0 ? "appeared" : "did not appear", new_rounds: n, new_eligible: elig, new_rate: n / elig, in_25pct: n / elig >= MIN_APPEARED_SHARE };
  };
  const row = (c, list) => ({ list, player: c.player, agent: c.agent, map: c.map, side: c.side, ability: c.ability, area: c.area, window: c.window, old_rate: c.rate, old_games: c.games, ...judge(c) });
  return { OUTCOME: true, target: file.as_of?.target_series_id ?? null, team_id: file.team_id, rows: [...file.candidates.map((c) => row(c, "candidates")), ...file.near_misses.map((c) => row(c, "near_misses"))] };
}
