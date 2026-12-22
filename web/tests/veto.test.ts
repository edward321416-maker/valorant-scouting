// Invented vetoes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { vetoStatus, type VetoAction } from "../src/prep/veto.ts";
// @ts-expect-error: plain JavaScript module without type declarations
import { classifySeriesVeto } from "../../pipeline/c9_vct_matchup_summary.mjs";

const A = "79";
const B = "97";
const MAPS = ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"];
const full: VetoAction[] = [
  { action: "ban", team_id: A, map: "bind" }, { action: "ban", team_id: B, map: "icebox" },
  { action: "pick", team_id: A, map: "haven" }, { action: "pick", team_id: B, map: "corrode" },
  { action: "ban", team_id: A, map: "sunset" }, { action: "ban", team_id: B, map: "ascent" },
  { action: "decider", team_id: null, map: "lotus" },
];

test("complete, partial, missing and contradicting Bo3 vetoes", () => {
  assert.equal(vetoStatus({ format: "best-of-3", actions: full }), "complete");
  assert.equal(vetoStatus({ format: "best-of-3", actions: full.slice(0, 6) }), "partial");
  assert.equal(vetoStatus({ format: "best-of-3", actions: [] }), "missing");
  assert.equal(vetoStatus({ format: "best-of-3", actions: full.map((a) => ({ ...a, team_id: a.team_id === A ? B : a.team_id === B ? A : null })) }), "complete"); // the other team starts
  assert.equal(vetoStatus({ format: "best-of-3", actions: [full[0], full[0], full[1]] }), "partial"); // an exact repeat is dropped
  assert.equal(vetoStatus({ format: "best-of-3", actions: [full[0], { ...full[1], map: "bind" }] }), "unexpected");
  assert.equal(vetoStatus({ format: "best-of-1", actions: full }), "unexpected");
});

test("the same answer as the pipeline's classifySeriesVeto, on 2000 random vetoes", () => {
  const seen: Record<string, number> = {};
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor(seed / 65536) % n);
  for (let i = 0; i < 2000; i++) {
    const n = rnd(9);
    const actions: VetoAction[] = Array.from({ length: n }, () => {
      const kind = ["ban", "pick", "decider", "ban", "pick", "remove"][rnd(6)];
      return { action: kind, team_id: kind === "decider" ? null : [A, B, "5", null][rnd(rnd(4) === 0 ? 4 : 2)], map: MAPS[rnd(7)] };
    });
    // Often start from a real veto, cut or changed, so complete and partial ones are common too.
    const base = rnd(2) ? full.slice(0, rnd(8)).concat(actions.slice(0, rnd(2))) : actions;
    const format = ["best-of-3", "best-of-5", "bo3", "best-of-1", null][rnd(5)];
    const expect = classifySeriesVeto({ rawVeto: { format, actions: base } }).status;
    assert.equal(vetoStatus({ format, actions: base }), expect, JSON.stringify({ format, base }));
    seen[expect] = (seen[expect] ?? 0) + 1;
  }
  for (const s of ["complete", "partial", "missing", "unexpected"]) assert.ok((seen[s] ?? 0) >= 20, `${s}: ${seen[s] ?? 0}`);
});
