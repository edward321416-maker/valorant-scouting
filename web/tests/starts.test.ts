// Was the team there? Reading match_starts.json as untrusted input, the groups, the spike line and the tags on the map.
// Invented numbers only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstGroup, groupsOf, readMatchStarts, roundsWithoutStart, spikeCounts, spikeWords, startGroupOf, stepsBack, type StartT } from "../src/prep/starts.ts";
import { lettersClearOf, overlaps, placeSiteTags, siteBox, type Box } from "../src/prep/layout.ts";

const st = (round: number, near: number | null, spike?: StartT["spike"]): StartT => ({
  series: "s", game: 1, round, mates: [[0.1, 0.1], [0.2, 0.2], [0.3, 0.3], [0.4, 0.4]], near, ...(spike !== undefined ? { spike } : {}),
});
const attackA = { side: "attack" as const, area: "A Lobby" };
const defenseB = { side: "defense" as const, area: "B Main" };

test("attack groups: alone, with 1-2, with the team; empty ones are left out", () => {
  const g = groupsOf(attackA, [st(1, 0), st(2, 4), st(3, 0), st(4, 3), st(5, 1)]);
  assert.deepEqual(g.map((x) => [x.key, x.label, x.rounds.map((r) => r.round)]), [
    ["0", "Alone at A", [1, 3]],
    ["1", "With 1–2", [5]],
    ["3", "With the team", [2, 4]],
  ]);
  assert.equal(g[2].words, "with the team");
  assert.equal(g[1].words, "with 1–2 others");
  assert.equal(g[1].label, "With 1–2");
  assert.deepEqual(groupsOf(attackA, [st(1, 0), st(2, 0)]).map((x) => x.key), ["0"]);
  assert.deepEqual(groupsOf(attackA, []), []);
});

test("defence groups: alone at B, one more, two or more", () => {
  const g = groupsOf(defenseB, [st(1, 2), st(2, 1), st(3, 0), st(4, 4)]);
  assert.deepEqual(g.map((x) => [x.label, x.rounds.length]), [["Alone at B", 1], ["One more", 1], ["Two or more", 2]]);
  assert.equal(g[1].words, "one more at B");
});

test("an area without a letter is one group with every round", () => {
  const g = groupsOf({ side: "attack", area: "Attacker Cave" }, [st(1, null), st(2, null)]);
  assert.equal(g.length, 1);
  assert.equal(g[0].key, "all");
  assert.equal(g[0].rounds.length, 2);
  // a near count on such an area is ignored rather than trusted
  assert.equal(groupsOf({ side: "defense", area: "Mid Bottom" }, [st(1, 3)]).length, 1);
});

test("the biggest group is selected first; a tie goes to the smaller near", () => {
  assert.equal(firstGroup(groupsOf(attackA, [st(1, 0), st(2, 4), st(3, 4)])), "3");
  assert.equal(firstGroup(groupsOf(attackA, [st(1, 0), st(2, 4)])), "0");
  assert.equal(firstGroup(groupsOf(defenseB, [st(1, 1), st(2, 3)])), "1");
  assert.equal(firstGroup([]), null);
});

test("which group a round is in", () => {
  const g = groupsOf(attackA, [st(1, 0), st(2, 4)]);
  assert.equal(startGroupOf(g, "s", 1, 2)?.key, "3");
  assert.equal(startGroupOf(g, "s", 1, 9), null);
});

test("spike after: biggest first, unknown and none last", () => {
  const rs = [st(1, 0, "C"), st(2, 0, "A"), st(3, 0, "C"), st(4, 0, null), st(5, 0, "B"), st(6, 0, "?"), st(7, 0, "A"), st(8, 0, "C")];
  assert.equal(spikeWords(rs), "C 3 · A 2 · B 1 · unknown 1 · none 1");
  assert.equal(spikeWords([st(1, 0, null)]), "none 1");
  assert.deepEqual(spikeCounts(rs, ["A", "B", "C"]), { A: 2, B: 1, C: 3 });
  assert.deepEqual(spikeCounts([st(1, 0, "A")], ["A", "B"]), { A: 1, B: 0 });
});

test("match_starts.json is untrusted: another match, another kind or bad entries are left out", () => {
  const good = { kind: "match_starts", schema_version: 1, target_series_id: "T", habits: { h: [st(4, 2, "A")] } };
  assert.deepEqual(readMatchStarts(good, "T"), { habits: { h: [st(4, 2, "A")] } });
  assert.equal(readMatchStarts(good, "OTHER"), null);
  assert.equal(readMatchStarts(good, undefined), null);
  assert.equal(readMatchStarts({ ...good, kind: "match_scenes" }, "T"), null);
  assert.equal(readMatchStarts({ ...good, schema_version: 2 }, "T"), null);
  assert.equal(readMatchStarts(null, "T"), null);
  assert.equal(readMatchStarts("x", "T"), null);
  assert.equal(readMatchStarts({ ...good, habits: [] }, "T"), null);
  const bad = readMatchStarts(
    {
      ...good,
      habits: {
        h: [
          st(4, 2, "A"),
          { ...st(5, 2), mates: [[0.1, 0.1]] }, // not four
          { ...st(6, 2), mates: [[0.1, 2], [0, 0], [0, 0], [0, 0]] }, // off the map
          { ...st(7, 5) }, // five of four
          { ...st(8, 1), spike: "D" },
          { ...st(9, 1.5) },
          { ...st(10, 1), round: 99 },
          { ...st(11, 1), mates: [[0.1, "0.1"], [0, 0], [0, 0], [0, 0]] },
          { ...st(12, null) },
          "junk",
        ],
        g: "not a list",
      },
    },
    "T",
  );
  assert.deepEqual(bad?.habits.h.map((x) => x.round), [4, 12]);
  assert.deepEqual(Object.keys(bad!.habits), ["h"]);
  // only the known fields are kept
  const extra = readMatchStarts({ ...good, habits: { h: [{ ...st(4, 2, "B"), x: 1 }] } }, "T");
  assert.deepEqual(Object.keys(extra!.habits.h[0]).sort(), ["game", "mates", "near", "round", "series", "spike"]);
});

test("spike tags sit near their site, inside the frame, and cover no site letter, no marker and no other tag", () => {
  const size = 400;
  const sites = [{ letter: "A", u: 0.9, v: 0.3 }, { letter: "B", u: 0.5, v: 0.5 }, { letter: "C", u: 0.05, v: 0.98 }];
  const letters: Box[] = sites.map((s) => ({ x: s.u * size - 12, y: s.v * size - 14, w: 24, h: 28 }));
  const marker: Box = { x: 0.5 * size - 17, y: 0.5 * size + 16, w: 34, h: 34 }; // right below B
  const tags = placeSiteTags(size, sites, [marker], 62, 20);
  assert.equal(tags.length, 3);
  for (const t of tags) {
    assert.equal(t.forced, false, t.letter);
    assert.ok(t.box.x >= 2 && t.box.y >= 2 && t.box.x + t.box.w <= size - 2 && t.box.y + t.box.h <= size - 2, `${t.letter} inside`);
    assert.ok(![...letters, marker].some((b) => overlaps(t.box, b)), `${t.letter} covers nothing`);
    for (const o of tags) if (o !== t) assert.ok(!overlaps(t.box, o.box), `${t.letter} and ${o.letter}`);
  }
  // below the letter when there is room (the pictures the owner approved)
  const a = tags.find((t) => t.letter === "A")!;
  assert.ok(a.box.y > 0.3 * size && Math.abs(a.box.x + a.box.w / 2 - 0.9 * size) < 40);
});

test("a site letter under the open marker moves just beside it; the others stay", () => {
  const size = 400;
  const sites = [{ letter: "A", u: 0.5, v: 0.5 }, { letter: "B", u: 0.1, v: 0.1 }];
  const marker: Box = { x: 190, y: 190, w: 30, h: 30 };
  const out = lettersClearOf(size, sites, [marker]);
  assert.equal(out[1].moved, false);
  assert.equal(out[1].u, 0.1);
  assert.equal(out[0].moved, true);
  assert.ok(!overlaps(siteBox(out[0], size), marker));
  assert.ok(Math.hypot(out[0].u - 0.5, out[0].v - 0.5) * size < 40);
});

test("rounds without a start entry are counted and never step back", () => {
  // invented: the evidence has 6 rounds, the file has entries for 4 of them, one of those without a near count
  const evidence = [{ series_id: "s", game_number: 1, rounds: [1, 2, 3] }, { series_id: "s", game_number: 2, rounds: [7, 8, 9] }];
  const starts = [st(1, 0), st(2, 4), st(3, 4), { ...st(7, null), game: 2 }];
  const g = groupsOf(attackA, starts);
  assert.equal(roundsWithoutStart(evidence, g), 3); // rounds 8 and 9 have no entry, round 7 has no near count
  assert.equal(stepsBack(g, "3", "s", 1, 1), true); // alone, while "with the team" is selected
  assert.equal(stepsBack(g, "3", "s", 1, 2), false);
  assert.equal(stepsBack(g, "3", "s", 2, 8), false); // no entry: not dimmed
  assert.equal(stepsBack(g, "3", "s", 2, 7), false);
  assert.equal(stepsBack(groupsOf(attackA, [st(1, 0)]), "0", "s", 1, 1), false); // one group: nothing to step back from
  assert.equal(roundsWithoutStart(evidence.slice(0, 1), groupsOf(attackA, [st(1, 0), st(2, 4), st(3, 4)])), 0);
});

test("match_starts.json: a repeated series, game and round in one habit keeps only the first entry", () => {
  const f = { kind: "match_starts", schema_version: 1, target_series_id: "T", habits: { h: [st(4, 0, "A"), st(4, 4, "C"), { ...st(4, 4), game: 2 }, st(5, 1)], k: [st(4, 3)] } };
  const r = readMatchStarts(f, "T")!;
  assert.deepEqual(r.habits.h.map((x) => [x.game, x.round, x.near]), [[1, 4, 0], [2, 4, 4], [1, 5, 1]]);
  assert.equal(r.habits.k.length, 1); // another habit may have the same round
});
