import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { advance, fresh, simulate, vetoActionLabel } from "../src/path/coachPlan.ts";
import { EXAMPLE_SCRIMS } from "../src/path/scrims/example.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const expectMatch = (source: string, pattern: RegExp, message = String(pattern)) => assert.ok(pattern.test(source), message);

test("the first page shares Scout's green action colors and uses green for Next", () => {
  const css = read("../src/path/path.css");
  expectMatch(css, /\.screen--opponents \.next \.btn,\s*\.cc \.cc-action:not\(:disabled\)\s*\{[^}]*background: var\(--cc-green\); color: var\(--page\);/);
  expectMatch(css, /\.screen--opponents \.group--first > h2\s*\{[^}]*border-color: var\(--cc-green\)/);
});

test("scrim and team thumbnails opt into the shared local-first map art", () => {
  const files = ["scrims/ScrimMaps.tsx", "scrims/ScrimMapPage.tsx", "scrims/ScrimFormPage.tsx", "AllTeams.tsx", "TeamMaps.tsx"];
  for (const file of files) {
    const thumbs = read("../src/path/" + file).match(/<MapThumb\b[^>]+>/g);
    assert.ok(thumbs?.length, file);
    for (const thumb of thumbs) expectMatch(thumb, /\blocal\s*\/>$/, file);
  }
  const receiver = read("../src/path/scrims/ScrimLinkPage.tsx");
  for (const screen of ["ScrimMaps", "ScrimMapPage"]) assert.ok(receiver.includes("<" + screen));
  expectMatch(read("../src/path/MapPicture.tsx"), /<MapArt\b[^>]*local=\{local\}/);
  const art = read("../src/components/MapArt.tsx");
  expectMatch(art, /tries === 0 \? fileUrl\(`art\/\$\{map\}\.webp`\) : tries === 1 \? \(assets\?\.maps\[map\]\?\.splash \?\? null\) : null;/);
  expectMatch(art, /onError=\{\(\) => \{[^}]*setTries\(tries \+ 1\)/);
});

test("the example has the requested Main statuses, seven exact memos and no videos", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(EXAMPLE_SCRIMS.choices ?? {}).map(([map, choice]) => [map, choice.status])), {
    haven: "ready", lotus: "ready", sunset: "ready",
    split: "testing", bind: "testing", icebox: "testing", ascent: "testing", corrode: "testing",
    abyss: "planning", pearl: "planning", fracture: "planning",
  });
  const memos = Object.fromEntries(EXAMPLE_SCRIMS.scrims.filter(row => row.memo).map(row => [
    `${row.map} ${row.date} ${row.opponent} ${row.ours}-${row.theirs}`, row.memo,
  ]));
  assert.deepEqual(memos, {
    "haven 2026-12-27 Night Cats 13-8": "Fast C behind Neon's wall won two rounds. Slow down once we get the first kill.",
    "lotus 2026-12-27 Night Cats 13-9": "Fade and Raze cleared A Main fast. Keep them together.",
    "lotus 2026-12-18 Violet Crabs 10-13": "Late to C on too many defense rounds. Agree on one early rotate call.",
    "split 2026-12-26 Grey Owls 11-13": "Lost mid control after the first minute. Send Raze and Skye mid together.",
    "ascent 2026-12-26 Grey Owls 13-10": "KAY/O's knife before every A hit. Worked well.",
    "corrode 2026-12-24 Green Moths 13-9": "Yoru's fake teleport opened the site twice. Don't overuse it.",
    "sunset 2026-12-22 Copper Lynxes 13-10": "Breach and Raze won mid early. Do this again against slow teams.",
  });
  assert.ok(EXAMPLE_SCRIMS.scrims.every(row => !row.video));
});

test("Narrow Scout and map agents use the active veto label for an empty, started or complete Plan A", () => {
  expectMatch(read("../src/path/Veto.tsx"), /vetoActionLabel\(plan, book\.active\)/);
  expectMatch(read("../src/path/MapAgents.tsx"), /vetoActionLabel\(plan, book\.active\)/);
  // The book holds answer sheets: the label reads the plan made from the active one.
  expectMatch(read("../src/path/MapAgents.tsx"), /planOf\(book\[book\.active\]/);
  const pool = ["ascent", "bind", "haven", "lotus", "pearl", "icebox", "split"];
  const empty = fresh();
  const started = advance(empty, pool, { map: "ascent" });
  let complete = empty;
  for (const map of pool.slice(0, 6)) {
    complete = advance(complete, pool, { map });
    while (simulate(complete, pool).waiting >= 0) complete = advance(complete, pool, { side: "Attack" });
  }
  assert.ok(simulate(complete, pool).done);
  assert.equal(vetoActionLabel(empty, "A"), "Start Plan A veto");
  assert.equal(vetoActionLabel(started, "A"), "Review Plan A veto");
  assert.equal(vetoActionLabel(complete, "A"), "Review Plan A veto");
});
