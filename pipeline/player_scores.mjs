// Counting rules behind the per-game player scores (build_player_scores.mjs): pure functions, no file access.
//
// Three scores are built from the same rows:
//  - ACS     rebuilt from the community-documented combat score rules (Riot does not publish them);
//  - TRS est an ESTIMATE of Tracker Network's Tracker Score. Tracker names the four inputs (win %, KAST, ACS, damage
//            delta per round), says they are weighted and scaled to 1,000 points against the player population, and
//            keeps the weights secret. Here: equal weights (250 each) and percentile ranks in this dataset;
//  - VLR est a public linear approximation of the VLR.gg rating (github.com/markzhdan/reverse-eng-vlr-rating).

export const TRADE_MS = 5000; // a death is traded when its killer dies within 5 s (common convention, not published by VLR/Tracker)
export const KILL_POINTS = [0, 70, 90, 110, 130, 150]; // by enemies alive just before the kill
export const MULTIKILL_POINTS = 50; // each kill after the first in a round
export const ASSIST_POINTS = 25; // assists without damage to the victim
export const TRS_KEYS = ["round_win_pct", "kast", "acs", "dd_per_round"];

const WEAPONS = new Set(
  "classic shorty frenzy ghost bandit sheriff stinger spectre bucky judge bulldog guardian phantom vandal marshal outlaw operator ares odin".split(" "),
);
export const isWeapon = (name) => WEAPONS.has(String(name ?? "").toLowerCase());

/**
 * One round's event log -> per-player facts the box score does not hold.
 * @param players [{id, team}] the ten players
 * @param log events in feed order: {k:"kill"|"teamkill"|"selfkill"|"revive"|"damage", t, a, v, assists?, src?, part?, dmg?}
 * @param winner team id or null
 */
export function roundFacts(players, log, winner) {
  const team = new Map(players.map((p) => [p.id, p.team]));
  const alive = new Map();
  for (const p of players) {
    if (!alive.has(p.team)) alive.set(p.team, new Set());
    alive.get(p.team).add(p.id);
  }
  const f = new Map(
    players.map((p) => [
      p.id,
      { kills: 0, deaths: 0, assists: 0, kill_points: 0, multikill_points: 0, nd_assists: 0, dmg: 0, dmg_taken: 0, weapon_dmg: 0, hits: 0, head: 0, leg: 0, fk: 0, fd: 0, trade_kills: 0, traded: 0, self_deaths: 0, clutch_vs: 0, clutch_won: 0, survived: 0 },
    ]),
  );
  const hurt = new Map(); // victim -> enemies who damaged them in this life
  const kills = [];
  const noteClutch = () => {
    const ids = [...alive.keys()];
    for (const t of ids) {
      const other = ids.find((x) => x !== t);
      if (alive.get(t).size !== 1 || !other || !alive.get(other).size) continue;
      const x = f.get([...alive.get(t)][0]);
      x.clutch_vs ||= alive.get(other).size; // size of the clutch when the player was first left alone
    }
  };
  let first = true;
  for (const e of log) {
    const a = f.get(e.a);
    const v = f.get(e.v);
    if (!v) continue;
    const vTeam = team.get(e.v);
    if (e.k === "damage") {
      if (!a || team.get(e.a) === vTeam) continue;
      a.dmg += e.dmg;
      v.dmg_taken += e.dmg;
      if (isWeapon(e.src)) {
        a.weapon_dmg += e.dmg;
        a.hits++;
        if (e.part === "head") a.head++;
        if (e.part === "leg") a.leg++;
      }
      if (!hurt.has(e.v)) hurt.set(e.v, new Set());
      hurt.get(e.v).add(e.a);
    } else if (e.k === "revive") {
      alive.get(vTeam).add(e.v);
      hurt.delete(e.v);
    } else {
      if (e.k === "kill" && a) {
        a.kills++;
        a.kill_points += KILL_POINTS[Math.min(5, Math.max(1, alive.get(vTeam).size))];
        if (a.kills > 1) a.multikill_points += MULTIKILL_POINTS;
        if (first) {
          a.fk = 1;
          v.fd = 1;
          first = false;
        }
        for (const id of e.assists ?? []) {
          const x = f.get(id);
          if (!x) continue;
          x.assists++;
          if (!hurt.get(e.v)?.has(id)) x.nd_assists++;
        }
        // Did this kill avenge a teammate? One trade kill at most, but every teammate avenged counts as traded.
        let avenged = false;
        for (const k of kills) {
          if (k.a !== e.v || team.get(k.v) !== team.get(e.a) || e.t - k.t > TRADE_MS) continue;
          f.get(k.v).traded = 1;
          avenged = true;
        }
        if (avenged) a.trade_kills++;
        kills.push(e);
      }
      if (e.k === "selfkill") v.self_deaths++;
      else v.deaths++;
      alive.get(vTeam).delete(e.v);
      hurt.delete(e.v);
      noteClutch();
    }
  }
  for (const [id, x] of f) {
    x.survived = alive.get(team.get(id)).has(id) ? 1 : 0;
    x.clutch_won = x.clutch_vs && team.get(id) === winner ? 1 : 0;
  }
  return f;
}

/** Combat score of one round. */
export const combatScore = (r) => r.dmg + r.kill_points + r.multikill_points + ASSIST_POINTS * r.nd_assists;

/** Kill, assist, survived or traded. */
export const isKast = (r) => (r.kills || r.assists || r.survived || r.traded ? 1 : 0);

/** Share of `values` below each value, ties counted half: 0-1. */
export function percentiles(values) {
  const s = [...values].sort((a, b) => a - b);
  const bound = (x, upper) => {
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s[m] < x || (upper && s[m] === x)) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  return values.map((x) => (bound(x, false) + bound(x, true)) / 2 / s.length);
}

/** Adds the estimated Tracker Score and its four parts to rows, ranked within `rows`. */
export function addTrackerScore(rows, name = "trs_est", weights = [250, 250, 250, 250]) {
  const parts = TRS_KEYS.map((k) => percentiles(rows.map((r) => r[k])));
  rows.forEach((r, i) => {
    const pts = parts.map((p, j) => p[i] * weights[j]);
    r[name] = Math.round(pts.reduce((a, b) => a + b, 0));
    TRS_KEYS.forEach((k, j) => (r[`${name}_${k}`] = Math.round(pts[j] * 10) / 10));
  });
  return rows;
}

/**
 * Approximate VLR.gg rating. Coefficients and the definitions of adjusted damage (ADR - 140 x KPR) and survival
 * (1 - DPR) are from github.com/markzhdan/reverse-eng-vlr-rating, fitted there on VALORANT Champions 2023 event totals.
 * It cannot see the economy and round context VLR itself uses. kast is a fraction.
 */
export const vlrEstimate = ({ kpr, dpr, apr, adr, kast }) =>
  0.898060946867 * kpr + 0.227872913948 * apr - 0.433940698092 * dpr + 0.00252436539 * (adr - 140 * kpr) + 0.433940698092 * (1 - dpr) + 0.312874869548 * kast + 0.17492523147187433;
