// Damage and hits per ability cast, from the GRID feed: the counting rules (pure) and the reader of one series.
// GRID records ability damage (who, whom, which ability, how much) but not flashes, slows, concusses or reveals:
// its statusEffects field was empty in every feed checked. So "hit" here always means "did damage to an enemy".
import { lines } from "./reminders/io.mjs";
import { isWeapon } from "./player_scores.mjs";

const NOT_ABILITY = new Set(["", "unknown", "knife", "melee", "bomb", "fall"]);
/** Is a damage source an ability (not a gun, a knife, the spike or a fall)? */
export const isAbility = (name) => !NOT_ABILITY.has(String(name ?? "").toLowerCase()) && !isWeapon(name);

/**
 * One round's log -> Map("<player>|<ability>" -> {casts, hit_casts, hits, dmg, kills}).
 * log, in feed order: {k:"cast", a, ab} | {k:"damage", a, v, src, dmg} | {k:"kill", a, v, gun}
 * A damaging hit belongs to the player's latest cast of that ability in the round. With two charges out at once only the
 * last one gets the credit, so hit_casts is a lower bound. A kill without a gun belongs to the ability of the killer's last damage.
 */
export function abilityFacts(log) {
  const out = new Map();
  const at = (p, ab) => {
    const k = `${p}|${ab}`;
    if (!out.has(k)) out.set(k, { casts: 0, hit_casts: 0, hits: 0, dmg: 0, kills: 0 });
    return out.get(k);
  };
  const open = new Map(); // "<player>|<ability>" -> has the latest cast hit yet?
  const last = new Map(); // "<attacker>|<victim>" -> last damage source
  for (const e of log) {
    if (e.k === "cast") {
      at(e.a, e.ab).casts++;
      open.set(`${e.a}|${e.ab}`, false);
    } else if (e.k === "damage") {
      last.set(`${e.a}|${e.v}`, e.src);
      if (!isAbility(e.src)) continue;
      const x = at(e.a, e.src);
      x.hits++;
      x.dmg += e.dmg;
      if (open.get(`${e.a}|${e.src}`) === false) {
        x.hit_casts++;
        open.set(`${e.a}|${e.src}`, true);
      }
    } else if (e.k === "kill" && !e.gun) {
      const src = last.get(`${e.a}|${e.v}`);
      if (isAbility(src)) at(e.a, src).kills++;
    }
  }
  return out;
}

const WANTED = /"type":"(game-started-round|player-!?used-ability|player-!?damaged-player|player-!?killed-player)"/;
const KIND = { "used-ability": "cast", "damaged-player": "damage", "killed-player": "kill" };

/** [[game, round, player, ability, casts, hit_casts, hits, dmg, kills], ...] of one feed. A restarted round starts empty. */
export async function readAbilitySeries(path) {
  const rounds = new Map();
  let log = null;
  for await (const line of lines(path)) {
    if (!WANTED.test(line)) continue;
    const env = JSON.parse(line);
    for (const e of env.events) {
      if (e.type === "game-started-round") {
        log = [];
        rounds.set(`${e.actor.id}|${e.target.state?.sequenceNumber ?? e.target.id.replace("round-", "")}`, log);
        continue;
      }
      const m = /^player-(!?)(used-ability|damaged-player|killed-player)$/.exec(e.type);
      if (!m || !log) continue;
      const k = KIND[m[2]];
      const d = e.actor.stateDelta?.round;
      const x = { k, a: e.actor.id };
      if (k === "cast") x.ab = e.target.id;
      else x.v = e.target.id;
      if (k === "damage") Object.assign(x, { src: d?.damageDealtSources?.[0]?.source?.name ?? "", dmg: Math.abs(d?.damageDealt ?? 0) });
      if (k === "kill") x.gun = Object.keys(d?.weaponKills ?? {}).length > 0;
      if (!m[1]) log.push(x);
      else {
        // Cancelled: remove the latest matching event.
        const i = log.findLastIndex((y) => y.k === k && y.a === x.a && y.v === x.v && y.ab === x.ab && (k !== "damage" || (y.src === x.src && y.dmg === x.dmg)));
        if (i >= 0) log.splice(i, 1);
      }
    }
  }
  const out = [];
  for (const [key, l] of rounds) for (const [pa, x] of abilityFacts(l)) out.push([...key.split("|"), ...pa.split("|"), x.casts, x.hit_casts, x.hits, x.dmg, x.kills]);
  return out;
}
