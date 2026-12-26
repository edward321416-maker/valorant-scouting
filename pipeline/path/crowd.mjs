// Where the habit player's four teammates were when the barriers dropped, and where the spike went on attack.
// Pure: no file or network access.

const GROUP_ORDER = {
  attack: ["alone", "one_or_two", "most"],
  defense: ["alone", "one", "two_or_more"],
};

const PERMS_4 = [
  [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [0, 3, 1, 2], [0, 3, 2, 1],
  [1, 0, 2, 3], [1, 0, 3, 2], [1, 2, 0, 3], [1, 2, 3, 0], [1, 3, 0, 2], [1, 3, 2, 0],
  [2, 0, 1, 3], [2, 0, 3, 1], [2, 1, 0, 3], [2, 1, 3, 0], [2, 3, 0, 1], [2, 3, 1, 0],
  [3, 0, 1, 2], [3, 0, 2, 1], [3, 1, 0, 2], [3, 1, 2, 0], [3, 2, 0, 1], [3, 2, 1, 0],
];

/** Bucket for how many teammates stood near the habit area's site letter. */
export function groupOf(side, near) {
  if (near == null) return null;
  if (side === "attack") {
    if (near === 0) return "alone";
    if (near <= 2) return "one_or_two";
    return "most";
  }
  if (side === "defense") {
    if (near === 0) return "alone";
    if (near === 1) return "one";
    return "two_or_more";
  }
  throw new Error(`unknown side: ${side}`);
}

function pairDistance(a, b) {
  let best = Infinity;
  for (const p of PERMS_4) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const du = a[k][0] - b[p[k]][0];
      const dv = a[k][1] - b[p[k]][1];
      sum += Math.hypot(du, dv);
    }
    if (sum < best) best = sum;
  }
  return best;
}

function pickExample(entries) {
  if (!entries.length) return null;
  if (entries.length === 1) {
    const e = entries[0];
    return { series_id: e.series, game_number: e.game, round: e.round, mates: e.mates };
  }
  const n = entries.length;
  const sums = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = pairDistance(entries[i].mates, entries[j].mates);
      sums[i] += d;
      sums[j] += d;
    }
  }
  let bestIdx = 0;
  let bestSum = Math.round(sums[0] * 1e9);
  for (let i = 1; i < n; i++) {
    const s = Math.round(sums[i] * 1e9);
    if (s < bestSum) {
      bestSum = s;
      bestIdx = i;
    }
  }
  const e = entries[bestIdx];
  return { series_id: e.series, game_number: e.game, round: e.round, mates: e.mates };
}

function countSpike(entries) {
  const counts = { A: 0, B: 0, C: 0, none: 0, unknown: 0 };
  for (const e of entries) {
    if (e.spike === null || e.spike === undefined) counts.none++;
    else if (e.spike === "?") counts.unknown++;
    else if (Object.hasOwn(counts, e.spike)) counts[e.spike]++;
    else counts.unknown++;
  }
  return counts;
}

/** Summarise teammate grouping, spike site counts (attack only), and medoid example round. */
export function crowdOf(side, rounds) {
  const list = rounds ?? [];
  const attack = side === "attack";
  if (!list.length) {
    const out = { rounds: 0, group: null, n: null, any: null };
    if (attack) out.spike = { A: 0, B: 0, C: 0, none: 0, unknown: 0 };
    out.example = null;
    return out;
  }

  const noLetter = list.every((r) => r.near == null);
  let group = null;
  let n = null;
  let any = null;
  let pool = list;

  if (!noLetter) {
    const order = GROUP_ORDER[side];
    if (!order) throw new Error(`unknown side: ${side}`);
    const buckets = new Map(order.map((g) => [g, []]));
    for (const r of list) {
      const g = groupOf(side, r.near);
      if (g !== null) buckets.get(g).push(r);
    }
    let bestGroup = order[0];
    let bestEntries = buckets.get(bestGroup);
    for (const g of order.slice(1)) {
      const es = buckets.get(g);
      if (es.length > bestEntries.length) {
        bestGroup = g;
        bestEntries = es;
      }
    }
    group = bestGroup;
    n = bestEntries.length;
    any = list.filter((r) => r.near != null && r.near >= 1).length;
    pool = bestEntries;
  }

  const out = { rounds: list.length, group, n, any };
  if (attack) out.spike = countSpike(pool);
  out.example = pickExample(pool);
  return out;
}
