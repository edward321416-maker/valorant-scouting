// Exploratory coverage measurement for one team. Prints COUNTS ONLY (no names, IDs or rows).
// Not a selection: nothing here chooses, scores or recommends a threshold.
//
//   node pipeline/reminders/coverage_summary.mjs <team-v2.json> <reminder-aggregates.json>
//
// "all rows"           = every evidence row of the supplemented mode (v2 rows with 5+ casts, plus aggregate-only rows)
// "legacy-compatible"  = only rows that also exist in the v2 snapshot (5+ casts)
// A row counts once, however many of its setups qualify. "Across matches" needs 2+ distinct games.
import { readFileSync } from "node:fs";
import { buildAbilityEvidence, isValid } from "../../web/src/reminders/evidence.ts";
import { parseReminderAggregates } from "../../web/src/reminders/aggregates.ts";

const [teamPath, aggPath] = process.argv.slice(2);
if (!teamPath || !aggPath) throw new Error("usage: coverage_summary.mjs <team-v2.json> <aggregates.json>");
const team = JSON.parse(readFileSync(teamPath, "utf8"));
const agg = parseReminderAggregates(JSON.parse(readFileSync(aggPath, "utf8")));
if (!agg) throw new Error("aggregate file failed validation");

const RULES = {
  "n>=2 (aggregate minimum)": (s) => s.roundsMatching >= 2,
  "denominator>=8, n>=4, rate>=40%": (s) => s.eligibleRounds >= 8 && s.roundsMatching >= 4 && s.roundsMatching / s.eligibleRounds >= 0.4,
  "denominator>=12, n>=6, rate>=50%": (s) => s.eligibleRounds >= 12 && s.roundsMatching >= 6 && s.roundsMatching / s.eligibleRounds >= 0.5,
};

const rows = [];
let v2Tendencies = 0;
for (const m of team.maps) {
  v2Tendencies += m.tendencies.filter((t) => t.kind === "utility").length;
  rows.push(...buildAbilityEvidence(m, { supplement: { mode: "supplemented", teamId: team.team_id, aggregates: agg } }));
}
const sets = { "all rows": rows, "legacy-compatible rows (v2, 5+ casts)": rows.filter((r) => r.provenance === "v2+aggregate") };
const out = { team_rows_in_v2: rows.filter((r) => r.provenance !== "aggregate-only").length, v2_utility_tendencies_shown: v2Tendencies, aggregate_rejections: agg.rejected.length };
for (const [label, list] of Object.entries(sets)) {
  const valid = list.filter(isValid);
  const block = {
    rows: list.length,
    invalid_or_unknown: list.length - valid.filter((r) => r.eligibleRounds !== null).length,
    with_denominator: valid.filter((r) => r.eligibleRounds !== null).length,
    with_any_setup: valid.filter((r) => r.setups.length > 0).length,
  };
  for (const [name, rule] of Object.entries(RULES)) {
    const q = valid.filter((r) => r.setups.some(rule));
    block[name] = {
      rows: q.length,
      across_matches: q.filter((r) => r.setups.some((s) => rule(s) && s.acrossMatches === true)).length,
      single_match_only: q.filter((r) => r.setups.every((s) => !rule(s) || s.acrossMatches === false)).length,
      games_unknown: q.filter((r) => r.setups.some((s) => rule(s) && s.acrossMatches === null) && !r.setups.some((s) => rule(s) && s.acrossMatches === true)).length,
    };
  }
  out[label] = block;
}
const late = rows.filter((r) => (r.outsideWindowCasts ?? 0) > 0);
out.rows_with_casts_after_100s = late.length;
out.casts_after_100s_total = late.reduce((a, r) => a + r.outsideWindowCasts, 0);
out.casts_total = rows.reduce((a, r) => a + (r.totalCasts ?? 0), 0);
console.log(JSON.stringify(out, null, 2));
