// Writes a SYNTHETIC match_record.json beside each match of an existing made-up folder (made-up.mjs writes the rest):
//
//   node web/tests/browser/made-up.mjs "<temporary fixture directory>"
//   node web/tests/browser/made-up-record.mjs "<temporary fixture directory>" [<series> ...]
//
// It only reads matches.json and each match_prep.json of that folder, and writes only match_record.json. Invented data, not
// the producer of the file (none exists yet). It refuses a folder inside this repository: the data guard blocks the name there.
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { syntheticRecord } from "../record-fixture.ts";

export function writeSyntheticRecords(out, only = []) {
  const list = JSON.parse(readFileSync(join(out, "matches.json"), "utf8"));
  const written = [];
  for (const { series } of list) {
    if (only.length && !only.includes(series)) continue;
    const prep = JSON.parse(readFileSync(join(out, series, "match_prep.json"), "utf8"));
    writeFileSync(join(out, series, "match_record.json"), JSON.stringify(syntheticRecord(prep)));
    written.push(series);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] && resolve(process.argv[2]);
  const repo = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
  const rel = out && relative(repo, out);
  if (!out || rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    console.error("Usage: node web/tests/browser/made-up-record.mjs <made-up folder outside this repository> [<series> ...]");
    process.exit(1);
  }
  const written = writeSyntheticRecords(out, process.argv.slice(3));
  console.log(`${written.length} synthetic match_record.json -> ${out}`);
}
