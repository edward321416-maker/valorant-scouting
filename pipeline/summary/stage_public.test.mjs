// No source data or operator scripts: run the real public build and producer on invented fixtures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { zstdCompressSync } from "node:zlib";
import { madeUp } from "../../web/tests/browser/made-up.mjs";
import { madeUpIndex } from "../../web/tests/browser/made-up-teams.mjs";
import { prepare, finalize, verifyCandidate } from "./stage_public.mjs";
import { sha256Text, verifyStagedRelease } from "./publish_manifest.mjs";

const put = (path, body) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, { flag: "wx" });
};
const encode = (value) => JSON.stringify(value);
const root = mkdtempSync(join(tmpdir(), "public-test-"));
const board = join(root, "board"), headers = join(root, "vercel.json");
const reference = new Map();
for (const name of ["areas.json", "close/bind.json", "bind.webp", "close/bind.webp"]) {
  reference.set("models/" + name, () => Buffer.from(name.endsWith(".json") ? "{}" : "RIFF0000WEBP"));
}
function asset(name, value) {
  const bytes = Buffer.from(encode(value));
  put(join(board, name), bytes);
  reference.set("data/" + name, () => bytes);
}
const index = madeUpIndex([]);
asset("index.json", index);
for (const t of index.teams) {
  asset("teams/" + t.team_id + ".json", {
    ...t, other_names: [], date_range: { from: t.first_played, to: t.last_played }, n_series: 6, patches: ["Demo"],
    maps: t.maps.map((m) => ({
      ...m, rounds: t.rounds, pistol: t.pistol, comps: [], players: [], utility: [], tendencies: [],
      plants: { n_attack_rounds: 7, n_plants: 3, sites: { A: 3 }, plant_time_s: { p25: 12, median: 24, p75: 40 } },
    })),
  });
}
const config = { $schema: "https://openapi.vercel.sh/vercel.json", headers: [{ source: "/(.*)", headers: [
  { key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
] }] };
put(headers, encode(config));
const matches = join(root, "matches"), views = join(root, "views");
const fixtures = madeUp().slice(0, 2);
const adapter = new Map();
const sid = fixtures[0].entry.series;
const entries = fixtures.map(({ entry }) => entry);
put(join(matches, "matches.json"), JSON.stringify(entries, null, 2));
adapter.set("matches.json", encode(entries));
for (const { entry, files } of fixtures) {
  const id = entry.series, team = entry.them.id;
  const view = join(views, id);
  put(join(view, "asof.json"), encode(files["match_prep.json"].as_of));
  put(join(view, "events.bin"), zstdCompressSync(Buffer.from(encode({
    occurredAt: "2031-01-02T12:00:00Z", events: [{ type: "team-won-series", actor: { id: team } }],
  }) + "\n")));
  put(join(view, "val/series.csv"), "series_id,file\n100,events.bin\n");
  put(join(view, "meta/games.csv"), "title,series_id,game_id,game_number,map,started_at,finished,winner_team_id,team1_id,team1_score,team2_id,team2_score,session_valid\n" +
    "val,100,g1,1,bind,2031-01-02T11:00:00Z,True," + team + "," + team + ",13,81,4,True\n");
  put(join(view, "meta/rosters.csv"), "title,game_id,team_id,player_id,character_name\n" +
    ["sova", "omen", "jett", "viper", "sage"].map((a, i) => "val,g1," + team + ",p" + i + "," + a + "\n").join(""));
  files["match_starts.json"] = { kind: "match_starts", schema_version: 1, target_series_id: id, habits: {} };
  files["reminder_candidates.json"].near_misses = [{ map: "bind", evidence: [1], withheld: true }];
  files["reminder_outcome.json"].rows.push({ list: "near_misses", withheld: true });
  for (const name of ["match_prep", "reminder_candidates", "match_outcome", "reminder_outcome", "match_scenes", "match_starts"]) {
    const file = name + ".json", data = files[file];
    put(join(matches, id, file), JSON.stringify(data, null, 2));
    if (name === "reminder_candidates") data.near_misses = [{ map: "bind", evidence: [] }];
    if (name === "reminder_outcome") data.rows.pop();
    adapter.set(id + "/" + file, encode(data));
  }
}
const work = join(root, "work");
const legacyPrepDir = join(root, "legacy-copy");
const art = Buffer.from("RIFF0000WEBPsynthetic");
adapter.set("art/bind.webp", art);
put(join(matches, "art/bind.webp"), art);
for (const [name, bytes] of adapter) put(join(legacyPrepDir, name), bytes);
function supply(target, data) {
  for (const [name, bytes] of data) put(join(target, "candidate", "prep-data", name), bytes);
}

test("real public build, serialized prep binding, two complete fixtures, separate private files", async () => {
  prepare({ work, board, headers }, () => reference);
  assert.throws(() => prepare({ work, board, headers }, () => reference), /Fresh/);
  assert.equal(existsSync(join(work, "candidate/prep-data")), false);
  assert.equal(existsSync(join(work, "site")), false);
  supply(work, adapter);
  const result = await finalize({ work, matches, views, legacyPrepDir });
  assert.equal(result.matches, 2);
  const site = join(work, "site"), manifest = join(work, "private/private-manifest.json");
  const entry = JSON.parse(readFileSync(manifest)).entries[sid];
  assert.equal(entry.prep_sha256, sha256Text(adapter.get(sid + "/match_prep.json")));
  assert.notEqual(entry.prep_sha256, sha256Text(readFileSync(join(matches, sid, "match_prep.json"), "utf8")));
  assert.equal(verifyStagedRelease(site, manifest).ok, true);
  assert.equal(readFileSync(join(site, "vercel.json"), "utf8"), encode(config));
  assert.equal(existsSync(join(site, "private")), false);
  assert.equal(existsSync(join(work, "candidate")), false);
  assert.deepEqual(JSON.parse(readFileSync(join(site, "prep-data", sid, "match_record_summary.json"))).them.maps.bind,
    { games: 1, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"], agents: Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, { played: 1, won: 1 }])) });
  await assert.rejects(finalize({ work, matches, views, legacyPrepDir }));
  console.log("Synthetic stage:", root);
});

test("reject changed board, dangerous headers and output inside repo", () => {
  const changed = new Map(reference);
  changed.set("data/index.json", () => Buffer.from("{}"));
  assert.throws(() => prepare({ work: join(root, "changed"), board, headers }, () => changed), /Board bytes/);
  const unsafe = join(root, "unsafe.json");
  put(unsafe, encode({ ...config, redirects: [] }));
  assert.throws(() => prepare({ work: join(root, "other"), board, headers: unsafe }, () => reference), /Vercel/);
  assert.throws(() => prepare({ work: process.cwd(), board, headers }, () => reference), /outside|Fresh/);
});

test("finished artifacts reject missing hashes, original prep bytes, private output and undeclared files", () => {
  const manifest = join(work, "private/private-manifest.json");
  const sealed = JSON.parse(readFileSync(join(work, "private/sealed.json")));
  const site = join(work, "site");
  assert.equal(verifyCandidate(site, manifest, sealed).matches, 2);
  for (const value of [undefined, sha256Text(readFileSync(join(matches, sid, "match_prep.json"), "utf8"))]) {
    const altered = JSON.parse(readFileSync(manifest));
    altered.entries[sid].prep_sha256 = value;
    const file = join(mkdtempSync(join(root, "bad-manifest-")), "private.json");
    put(file, encode(altered));
    assert.throws(() => verifyCandidate(site, file, sealed), /prep hash/);
  }
  assert.throws(() => verifyCandidate(site, join(site, "manifest.json"), sealed), /private/);
  for (const extra of ["prep-data/" + sid + "/match_path.json", "prep-data/" + sid + "/example_lines.json",
    "prep-data/paths/1.json", "assets/photo.png", "assets/a.js.map", "models/README.md", "private-reconciliation.json"]) {
    const copy = mkdtempSync(join(root, "bad-site-"));
    for (const name of Object.keys(sealed)) put(join(copy, name), readFileSync(join(site, name)));
    put(join(copy, extra), "{}");
    assert.throws(() => verifyCandidate(copy, manifest, { ...sealed, [extra]: sha256Text("{}") }), /Unexpected public build/);
  }
});

test("mutations never produce a site or permit a second attempt", async () => {
  const base = JSON.parse(readFileSync(join(work, "private/base.json")));
  const attempt = (mutate) => {
    const dir = mkdtempSync(join(root, "case-"));
    put(join(dir, "private/base.json"), encode(base));
    const data = new Map(adapter);
    mutate(data, dir);
    for (const name of Object.keys(base)) put(join(dir, "candidate", name), readFileSync(join(work, "site", name)));
    supply(dir, data);
    return dir;
  };
  for (const mutation of [
    (data) => data.delete(sid + "/match_starts.json"),
    (data) => data.set(sid + "/match_record.json", "{}"),
    (data) => data.set(sid + "/match_record_summary.json", "{}"),
    (data) => data.set(sid + "/own_habits.json", "{}"),
    (data) => data.set(sid + "/match_path.json", "{}"),
    (data) => data.set("art/unknown.webp", "not an image"),
    (data) => data.set("matches.json", encode(entries.slice(1))),
    (data) => data.set("matches.json", encode([entries[0], entries[0]])),
    (data) => data.set("matches.json", encode([{ ...entries[0], series: "../private" }])),
    (data) => data.set(sid + "/match_prep.json", data.get(entries[1].series + "/match_prep.json")),
    (data) => data.set(sid + "/reminder_candidates.json", encode(JSON.parse(readFileSync(join(matches, sid, "reminder_candidates.json"))))),
    (data) => data.set(sid + "/reminder_outcome.json", encode(JSON.parse(readFileSync(join(matches, sid, "reminder_outcome.json"))))),
    (_, dir) => put(join(dir, "candidate/assets/leak.js.map"), "{}"),
    (_, dir) => put(join(dir, "candidate/assets/other.js"), "match_record.json"),
    (_, dir) => put(join(dir, "candidate/private-manifest.json"), "{}"),
    (_, dir) => put(join(dir, "candidate/data/extra.json"), "{}"),
    (_, dir) => put(join(dir, "candidate/.env"), "secret"),
  ]) {
    const dir = attempt(mutation);
    await assert.rejects(finalize({ work: dir, matches, views, legacyPrepDir }));
    assert.equal(existsSync(join(dir, "site")), false);
    await assert.rejects(finalize({ work: dir, matches, views, legacyPrepDir }), /Already started/);
  }
  const dir = attempt(() => {});
  await assert.rejects(finalize({ work: dir, matches, views: join(root, "missing"), legacyPrepDir }));
  assert.equal(existsSync(join(dir, "site")), false);
  const wrapped = attempt((data) => data.set("matches.json", encode({ matches: entries.map(({ series, ...r }) => ({ series_id: series, ...r })) })));
  await assert.rejects(finalize({ work: wrapped, matches, views, legacyPrepDir }));
  // L-3: same series ID and otherwise valid reminder data from a different projection.
  const file = sid + "/reminder_candidates.json";
  const alternate = JSON.parse(adapter.get(file));
  alternate.candidates.reverse();
  assert.notDeepEqual(alternate, JSON.parse(adapter.get(file)));
  for (const mutate of [
    (data) => data.set(file, encode(alternate)),
    (data) => data.set(file, data.get(file) + "\n"),
    (data) => data.delete("art/bind.webp"),
    (data) => data.set("art/bind.webp", Buffer.from("RIFF0000WEBPother")),
  ]) {
    const changed = attempt(mutate);
    await assert.rejects(finalize({ work: changed, matches, views, legacyPrepDir }));
    assert.ok(!existsSync(join(changed, "site")));
  }
  for (const mutation of [
    (data) => data.delete("art/bind.webp"),
    (data) => data.set("extra.json", "{}"),
    (data) => data.set(file, encode(alternate)),
    (data) => data.set("art/bind.webp", Buffer.from("RIFF0000WEBPother")),
  ]) {
    const other = mkdtempSync(join(root, "other-copy-"));
    const old = new Map(adapter);
    mutation(old);
    for (const [name, bytes] of old) put(join(other, name), bytes);
    const target = attempt(() => {});
    await assert.rejects(finalize({ work: target, matches, views, legacyPrepDir: other }), /Legacy/);
    assert.ok(!existsSync(join(target, "site")));
    for (const [name, bytes] of old) assert.deepEqual(readFileSync(join(other, name)), Buffer.from(bytes));
  }
  const missing = attempt(() => {});
  await assert.rejects(finalize({ work: missing, matches, views }), /legacy/i);
  await assert.rejects(finalize({ work: missing, matches, views, legacyPrepDir: join(missing, "candidate/prep-data") }));
  for (const [name, bytes] of adapter) assert.deepEqual(readFileSync(join(legacyPrepDir, name)), Buffer.from(bytes));
});
