// Writes SYNTHETIC summary test data for the summary-path browser check into <out>/summary-test/ (a folder of its own, never beside
// the matches): one folder per slot, `slot-1`, `slot-2`, ..., each with a match_record_summary.json, and a slots.json that lists the
// slots with their maps. The slot names are throwaway test labels, NOT identifiers of anything and not a public addressing proposal.
// Nothing of the match is copied: no series id, team id, cutoff, date or name reaches these files. Only the MAP NAMES of the first
// matches of an existing made-up folder are read (made-up.mjs writes it), so the fixtures have real map names.
//
//   node web/tests/browser/made-up-summary.mjs "<temporary fixture directory>" [<count>]
//
// Refuses a folder inside this repository.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { syntheticSummary } from "../summary-fixture.ts";

export function writeSyntheticSummaries(out, count = 2) {
  const list = JSON.parse(readFileSync(join(out, "matches.json"), "utf8")).slice(0, count);
  const dir = join(out, "summary-test");
  const slots = [];
  list.forEach(({ series }, i) => {
    const prep = JSON.parse(readFileSync(join(out, series, "match_prep.json"), "utf8"));
    const slot = `slot-${i + 1}`;
    const maps = prep.maps.map((m) => ({ map: m.map }));
    mkdirSync(join(dir, slot), { recursive: true });
    writeFileSync(join(dir, slot, "match_record_summary.json"), JSON.stringify(syntheticSummary({ maps })));
    slots.push({ slot, maps: maps.map((m) => m.map) });
  });
  writeFileSync(join(dir, "slots.json"), JSON.stringify(slots));
  return slots;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] && resolve(process.argv[2]);
  const repo = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
  const rel = out && relative(repo, out);
  if (!out || rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    console.error("Usage: node web/tests/browser/made-up-summary.mjs <made-up folder outside this repository> [<count>]");
    process.exit(1);
  }
  console.log(`${writeSyntheticSummaries(out, Number(process.argv[3] ?? 2)).length} synthetic summaries -> ${join(out, "summary-test")}`);
}
