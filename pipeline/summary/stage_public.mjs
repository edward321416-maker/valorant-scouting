// Offline, two-phase staging. See STAGING.md. Only a completed site/ may leave the private workspace.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isInside, realPath } from "../paths.mjs";
import { buildSummaryForView } from "./build_match_record_summary.mjs";
import { verifyStagedRelease } from "./publish_manifest.mjs";
import { readMatchList } from "../../web/src/matchLink.ts";
import { momentOf } from "../../web/src/path/eligible.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const web = join(repo, "web");
const required = ["match_prep", "reminder_candidates", "match_outcome", "reminder_outcome", "match_scenes", "match_starts"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const put = (file, bytes) => writeFileSync(file, bytes, { flag: "wx" });
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
function check(condition, reason) {
  if (!condition) throw new Error(reason);
}
function exact(actual, expected, reason) {
  check(isDeepStrictEqual([...actual].sort(), [...expected].sort()), reason);
}
function folder(path) {
  check(lstatSync(path).isDirectory(), "Expected a plain directory");
}
function files(root, prefix = "") {
  folder(root);
  const names = readdirSync(root);
  check(names.length, "Empty directory");
  return names.flatMap((name) => {
    const full = join(root, name), stat = lstatSync(full);
    if (stat.isDirectory()) return files(full, prefix + name + "/");
    check(stat.isFile() && stat.nlink === 1 && stat.size > 0, "Unexpected link, empty or special file");
    return prefix + name;
  });
}
function paths(work) {
  check(isAbsolute(work) && !isInside(work, repo), "Use a new absolute workspace outside the repo");
  const root = realPath(work);
  return { root, candidate: join(root, "candidate"), priv: join(root, "private"), site: join(root, "site") };
}
function headers(file) {
  const raw = readFileSync(file), value = JSON.parse(raw);
  exact(Object.keys(value), ["$schema", "headers"], "Unexpected Vercel settings");
  check(/^https:\/\/(?:openapi\.vercel\.sh\/vercel\.json|vercel\.com\/schemas\/vercel\.json)$/.test(value.$schema), "Unknown schema");
  const [rule] = value.headers;
  check(value.headers.length === 1 && rule.source === "/(.*)", "Expected one global rule");
  exact(Object.keys(rule), ["source", "headers"], "Unexpected rule");
  const expected = { "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" };
  exact(rule.headers.map((h) => h.key.toLowerCase()), Object.keys(expected), "Unexpected headers");
  for (const h of rule.headers) {
    exact(Object.keys(h), ["key", "value"], "Unexpected header fields");
    check(expected[h.key.toLowerCase()] === h.value, "Unsafe header");
  }
  return raw;
}

// Git provides the immutable board reference and the tracked models, never a recursive directory copy.
function committedAssets() {
  const git = (...args) => execFileSync("git", args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
  const entries = git("ls-tree", "-rz", "HEAD", "--", "web/public/data", "web/public/models").toString();
  const assets = new Map();
  for (const row of entries.split("\0").filter(Boolean)) {
    const match = /^100644 blob ([a-f0-9]+)\tweb\/public\/(.+)$/.exec(row);
    check(match, "Unexpected committed asset");
    const [, id, name] = match;
    if (name === "models/README.md") continue;
    check(/^(?:data\/(?:index|teams\/\d+)\.json|models\/(?:close\/)?[a-z]+\.(?:webp|json))$/.test(name), "Unapproved asset");
    assets.set(name, () => git("cat-file", "blob", id));
  }
  return assets;
}
function staticAssets(candidate, board, assets) {
  const names = files(board);
  const teams = json(join(board, "index.json")).teams;
  const ids = teams.map((team) => String(team.team_id));
  check(ids.length === 160 && new Set(ids).size === 160 && ids.every((id) => /^\d+$/.test(id)), "Invalid board index");
  exact(names, ["index.json", ...ids.map((id) => "teams/" + id + ".json")], "Incomplete or extra board file");
  exact(names.map((n) => "data/" + n), [...assets.keys()].filter((n) => n.startsWith("data/")), "Board differs from HEAD");
  for (const [name, read] of assets) {
    const bytes = read();
    if (name.startsWith("data/")) {
      check(readFileSync(join(board, name.slice(5))).equals(bytes), "Board bytes differ from HEAD");
    } else {
      check(/^models\/(?:close\/)?[a-z]+\.(?:json|webp)$/.test(name), "Invalid model");
    }
    const target = join(candidate, name);
    mkdirSync(join(target, ".."), { recursive: true });
    put(target, bytes);
  }
}
function inspectBuild(root, names = files(root)) {
  exact(names.filter((n) => !/^assets\/[\w.-]+\.(?:js|css|woff2)$/.test(n)),
    ["index.html", "teams.html", "prep.html", "path.html"], "Unexpected public build contents");
  check(readFileSync(join(root, "index.html")).equals(readFileSync(join(root, "path.html"))), "Wrong chooser");
  for (const name of names) {
    if (!/\.(js|css|html)$/.test(name)) continue;
    const code = readFileSync(join(root, name), "utf8");
    // The existing prep UI reads games_left_out and vetoes_left_out, never the detail field left_out.
    check(!/match_record\.json|recordFetch|recordStore|lineup_missing|\bleft_out\b|sourceMappingURL|own_habits|private-manifest/i.test(code), "Private reference in build");
  }
  const pathBundle = names.find((n) => /^assets\/path-.*\.js$/.test(n));
  check(pathBundle && readFileSync(join(root, pathBundle), "utf8").includes("match_record_summary.json") &&
    readFileSync(join(root, "index.html"), "utf8").includes(pathBundle), "Not summary mode");
}
const inventory = (dir, names) => Object.fromEntries(names.map((n) => [n, digest(readFileSync(join(dir, n)))]));

// The optional reference supplier is for synthetic tests only. The CLI always compares against HEAD.
export function prepare({ work, board, headers: config }, reference = committedAssets) {
  const { root, candidate, priv } = paths(work);
  check(isAbsolute(board) && isAbsolute(config) && !existsSync(work), "Fresh workspace and absolute inputs required");
  mkdirSync(root);
  mkdirSync(priv);
  const vercel = headers(config);
  const win = process.platform === "win32";
  execFileSync(win ? "cmd.exe" : "npm", win ? ["/d", "/c", "npm.cmd run build:public"] : ["run", "build:public"], {
    cwd: web, stdio: "pipe", env: { ...process.env, PUBLIC_OUT: candidate, npm_config_offline: "true", npm_config_update_notifier: "false" },
  });
  inspectBuild(candidate);
  staticAssets(candidate, board, reference());
  put(join(candidate, "vercel.json"), vercel);
  put(join(priv, "base.json"), JSON.stringify(inventory(candidate, files(candidate))));
}

function list(raw) {
  const entries = Array.isArray(raw) ? raw : raw.matches;
  check(Array.isArray(entries) && entries.length, "Missing matches");
  const rows = entries.map((e) => {
    const { series_id, ...rest } = e;
    const series = String(e.series ?? series_id);
    check(/^\d{1,12}$/.test(series) && (series_id == null || series === String(series_id)), "Invalid fixture ID");
    return { ...rest, series };
  });
  check(readMatchList("application/json", JSON.stringify(rows))?.length === rows.length, "Duplicate or unreadable fixture");
  return rows;
}
function checkFiles(matches, prep, row) {
  const sid = row.series;
  const data = {};
  for (const name of required) {
    const file = name + ".json";
    const input = json(join(matches, sid, file));
    if (name === "reminder_candidates") input.near_misses = input.near_misses.map(({ map }) => ({ map, evidence: [] }));
    if (name === "reminder_outcome") input.rows = input.rows.filter((r) => r.list === "candidates");
    const raw = readFileSync(join(prep, sid, file), "utf8");
    const staged = JSON.parse(raw);
    check(isDeepStrictEqual(staged, input) && raw.trim() === JSON.stringify(staged), "Adapter output or reduction mismatch");
    data[name] = staged;
  }
  const match = data.match_prep;
  const cutoff = momentOf(row.cutoff_utc);
  check(cutoff !== null && momentOf(match.as_of.cutoff_utc) === cutoff &&
    String(match.teams.us.team_id) === String(row.us.id) && String(match.teams.them.team_id) === String(row.them.id) &&
    String(row.us.id) !== String(row.them.id), "Wrong teams or cutoff");
  const maps = match.maps.map((m) => m.map.toLowerCase());
  exact(maps, row.maps, "Wrong map list");
  check(new Set(maps).size === maps.length && maps.every((m) => /^[a-z]+$/.test(m)), "Bad maps");
  const c = data.reminder_candidates;
  check([match.as_of.target_series_id, c.as_of.target_series_id, data.match_outcome.target_series_id,
    data.reminder_outcome.target, data.match_scenes.target_series_id, data.match_starts.target_series_id]
    .every((id) => String(id) === sid), "Wrong fixture");
  check(String(c.team_id) === String(row.them.id) && momentOf(c.as_of.cutoff_utc) === cutoff &&
    String(data.reminder_outcome.team_id) === String(row.them.id) && c.candidates.length === row.habits, "Wrong reminders");
}

// Recheck the finished tree, including the serialized private manifest. The legacy verifier alone
// permits an absent prep hash and extra files. Neither is acceptable for a new release.
export function verifyCandidate(candidate, manifestPath, sealed) {
  check(!isInside(manifestPath, candidate), "Manifest must remain private");
  const names = files(candidate);
  check(names.includes("models/areas.json") && ["models/", "models/close/"].every((folder) =>
    names.some((n) => n.startsWith(folder) && /^[a-z]+\.webp$/.test(n.slice(folder.length)))) &&
    names.some((n) => /^models\/close\/[a-z]+\.json$/.test(n)), "Missing model assets");
  const teams = json(join(candidate, "data/index.json")).teams;
  check(teams.length === 160, "Wrong team count");
  exact(names.filter((n) => n.startsWith("data/teams/")), teams.map((t) => "data/teams/" + t.team_id + ".json"), "Wrong team assets");
  const allowed = /^(?:data\/(?:index|teams\/\d+)\.json|models\/(?:areas\.json|[a-z]+\.webp|close\/[a-z]+\.(?:json|webp))|vercel\.json|prep-data\/(?:art\/[a-z]+\.webp|matches\.json))$/;
  const rows = list(json(join(candidate, "prep-data/matches.json")));
  const entries = json(manifestPath).entries;
  exact(Object.keys(entries), rows.map((r) => r.series), "Manifest fixture set mismatch");
  const fixtures = new Set();
  for (const { series } of rows) {
    const prefix = "prep-data/" + series + "/";
    for (const name of [...required, "match_record_summary"]) fixtures.add(prefix + name + ".json");
    const hash = entries[series].prep_sha256;
    check(/^[0-9a-f]{64}$/.test(hash) && hash === sealed[prefix + "match_prep.json"], "Missing or changed prep hash");
  }
  exact(names.filter((n) => fixtures.has(n)), fixtures, "Missing fixture files");
  inspectBuild(candidate, names.filter((n) => !allowed.test(n) && !fixtures.has(n)));
  headers(join(candidate, "vercel.json"));
  check(isDeepStrictEqual(inventory(candidate, names), sealed), "Candidate mutated");
  const result = verifyStagedRelease(candidate, manifestPath);
  check(result.ok && result.checkedMatches === rows.length, "Release verification failed");
  return { matches: rows.length, files: result.checkedFiles };
}

export async function finalize({ work, matches, views, legacyPrepDir }) {
  const { root, candidate, priv, site } = paths(work);
  folder(work);
  folder(priv);
  check(legacyPrepDir && isAbsolute(legacyPrepDir), "Missing legacy reference");
  for (const input of [matches, views, legacyPrepDir]) {
    check(isAbsolute(input) && !isInside(input, root) && !isInside(root, input), "Keep private inputs separate");
  }
  exact(readdirSync(root), ["candidate", "private"], "Not a fresh candidate");
  exact(readdirSync(priv), ["base.json"], "Already started");
  put(join(priv, "started"), "1");
  const base = json(join(priv, "base.json"));
  const names = files(candidate);
  const prep = join(candidate, "prep-data");
  const initial = names.filter((n) => !n.startsWith("prep-data/"));
  check(isDeepStrictEqual(inventory(candidate, initial), base), "Public build changed");
  const rows = list(json(join(matches, "matches.json")));
  const listPath = join(prep, "matches.json");
  const listText = readFileSync(listPath, "utf8");
  const staged = JSON.parse(listText);
  check(listText.trim() === JSON.stringify(staged), "Noncanonical adapter list");
  check(isDeepStrictEqual(list(staged), rows), "Mixed match sets");
  // Never rewrite adapter bytes. A list both readers cannot use is a release failure.
  check(isDeepStrictEqual(staged, rows), "Expected an array with series IDs");
  const art = names.filter((n) => /^prep-data\/art\/[a-z]+\.webp$/.test(n));
  const expected = [...initial, ...art, "prep-data/matches.json",
    ...rows.flatMap(({ series }) => required.map((n) => "prep-data/" + series + "/" + n + ".json"))];
  exact(names, expected, "Incomplete or unexpected staged files");
  // Compare every legacy path before adding summaries. The same digests are checked again
  // against the finished candidate, including art, reduced reminders and serialization.
  const sealed = inventory(candidate, names);
  const legacyNames = files(legacyPrepDir);
  exact(legacyNames.map((name) => "prep-data/" + name), names.filter((n) => n.startsWith("prep-data/")), "Legacy file set mismatch");
  for (const name of legacyNames) {
    check(digest(readFileSync(join(legacyPrepDir, name))) === sealed["prep-data/" + name], "Legacy bytes changed");
  }
  const artSource = join(matches, "art");
  const artNames = existsSync(artSource) ? readdirSync(artSource).filter((name) => /^[a-z]+\.webp$/.test(name)) : [];
  exact(art, artNames.map((name) => "prep-data/art/" + name), "Map art set mismatch");
  for (const name of art) {
    const bytes = readFileSync(join(candidate, name));
    check(bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" &&
      bytes.equals(readFileSync(join(matches, name.slice(10)))), "Unexpected map art");
  }
  const manifest = { schema_version: 1, entries: {} };
  const reconciliations = {};
  for (const row of rows) {
    const sid = row.series;
    checkFiles(matches, prep, row);
    const viewDir = join(views, sid);
    const matchPrepPath = join(prep, sid, "match_prep.json");
    const asOf = json(matchPrepPath).as_of;
    const view = json(join(viewDir, "asof.json"));
    if (asOf.fingerprint != null) check(asOf.fingerprint === view.fingerprint, "Mixed view snapshot");
    const { summaryText, manifestEntry, reconciliation } = await buildSummaryForView({ viewDir, matchPrepPath });
    check(reconciliation.reconciled && manifestEntry.series_id === sid && manifestEntry.prep_sha256 === sealed["prep-data/" + sid + "/match_prep.json"], "Unbound summary");
    manifest.entries[sid] = manifestEntry;
    reconciliations[sid] = reconciliation;
    const name = "prep-data/" + sid + "/match_record_summary.json";
    put(join(candidate, name), summaryText);
    sealed[name] = digest(summaryText);
  }
  const manifestPath = join(priv, "private-manifest.json");
  put(manifestPath, JSON.stringify(manifest));
  put(join(priv, "private-reconciliation.json"), JSON.stringify({ reconciliations, missing_views: [] }));
  put(join(priv, "sealed.json"), JSON.stringify(sealed));
  const result = verifyCandidate(candidate, manifestPath, sealed);
  check(!existsSync(site), "Site already exists");
  renameSync(candidate, site);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, ...args] = process.argv.slice(2);
    const keys = command === "prepare" ? ["work", "board", "headers"] : ["work", "matches", "views", "legacy-prep-dir"];
    check(["prepare", "finalize"].includes(command) && args.length === keys.length * 2, "Usage");
    const options = Object.fromEntries(keys.map((k, i) => {
      check(args[i * 2] === "--" + k && isAbsolute(args[i * 2 + 1]), "Usage");
      return [k === "legacy-prep-dir" ? "legacyPrepDir" : k, args[i * 2 + 1]];
    }));
    if (command === "prepare") {
      prepare(options);
      console.log("Prepared. Run the approved adapter with a new candidate/prep-data target.");
    } else console.log(JSON.stringify(await finalize(options)));
  } catch {
    // Do not print operator paths, fixture identifiers, source JSON or subprocess output.
    console.error("Staging stopped. Discard this attempt from release consideration. See STAGING.md.");
    process.exitCode = 1;
  }
}
