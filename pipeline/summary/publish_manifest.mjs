// Private build-time manifest & fail-closed release guard for public match_record_summary.json packaging.
// Binds staged match_prep.json context (series_id, cutoff_utc, teams, sorted map pool, prep_sha256) and summary SHA-256
// WITHOUT adding any public identifier to match_record_summary.json.
import { validAnnouncement } from "../../web/src/prep/announced.ts";
import { validAgents, validComposition } from "../../web/src/path/coachComposition.ts";
import { MAX_GAMES, roundsFit } from "../../web/src/path/roundRules.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FORBIDDEN_FILE_RE = /(?:^|\/)(?:match_record\.json|own_habits[^/]*|private-manifest[^/]*|private-reconciliation[^/]*)$|\.(?:zst|jsonl|csv|parquet|sqlite|duckdb|map)$/i;
const FORBIDDEN_BUNDLE_RE = /match_record\.json|recordFetch|recordStore|lineup_missing|left_out/;

export function sha256Text(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function isPlainObj(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function onlyKeys(o, keys) {
  return Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
}

/** Optional `rounds` of a cell with `games` games and `rate`: exact shape, whole counts, won <= played, never on a map without
 *  games, and the shared round rules (web/src/path/roundRules.ts, also used by the writer and the site reader). */
export function roundsErrors(rounds, games, rate) {
  if (!Number.isInteger(games) || games <= 0) return ["rounds on a map without games"];
  if (!isPlainObj(rounds) || !onlyKeys(rounds, ["attack", "defense"])) return ["invalid rounds keys"];
  const errors = [];
  for (const side of ["attack", "defense"]) {
    const c = rounds[side];
    if (!isPlainObj(c) || !onlyKeys(c, ["played", "won"])) {
      errors.push(`invalid ${side} rounds keys`);
      continue;
    }
    const { played, won } = c;
    if (!Number.isInteger(played) || !Number.isInteger(won) || played < 0 || won < 0 || won > played) {
      errors.push(`impossible ${side} rounds`);
      continue;
    }
  }
  if (!errors.length && !roundsFit(rounds, games, rate)) errors.push(`rounds do not fit ${games} games at rate ${rate}`);
  return errors;
}

function sameStringArray(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Validate strict public summary schema & allowed pool maps (mirrors web/src/path/summary.ts). */
export function validatePublicSummary(raw, poolMaps) {
  const errors = [];
  if (!isPlainObj(raw) || !onlyKeys(raw, ["schema_version", "kind", "us", "them"])) {
    return ["top-level keys invalid"];
  }
  if (raw.schema_version !== 1 || raw.kind !== "match_record_summary") {
    return ["schema_version or kind invalid"];
  }
  const allowed = new Set(poolMaps.map((m) => String(m).toLowerCase()));
  for (const sideName of ["us", "them"]) {
    const s = raw[sideName];
    if (!isPlainObj(s) || !onlyKeys(s, ["maps"]) || !isPlainObj(s.maps)) {
      errors.push(`${sideName}: invalid maps object`);
      continue;
    }
    const seen = new Set();
    for (const [k, cell] of Object.entries(s.maps)) {
      const m = k.toLowerCase();
      if (!allowed.has(m)) errors.push(`${sideName}.${k}: map not in target pool`);
      if (seen.has(m)) errors.push(`${sideName}.${k}: duplicate map casing`);
      seen.add(m);
      const extra = sideName === "them" && isPlainObj(cell) && Object.hasOwn(cell, "composition");
      const withRounds = isPlainObj(cell) && Object.hasOwn(cell, "rounds");
      const withAgents = sideName === "them" && isPlainObj(cell) && Object.hasOwn(cell, "agents");
      const keys = ["games", "rate", ...(withRounds ? ["rounds"] : []), ...(extra ? ["composition"] : []), ...(withAgents ? ["agents"] : [])];
      if (!isPlainObj(cell) || !onlyKeys(cell, keys)) {
        errors.push(`${sideName}.${k}: invalid cell keys`);
        continue;
      }
      const { games, rate } = cell;
      if (extra && !validComposition(cell.composition, games)) errors.push(`${sideName}.${k}: invalid composition`);
      // Counts are bounded first; the rounds are compared with games and rate only once both are in range.
      if (!Number.isInteger(games) || games < 0 || games > MAX_GAMES) errors.push(`${sideName}.${k}: invalid games`);
      else if (games === 0 && rate !== null) errors.push(`${sideName}.${k}: zero games must have null rate`);
      else if (games > 0 && (!Number.isInteger(rate) || rate < 0 || rate > 100 || Math.round((Math.round((rate * games) / 100) * 100) / games) !== rate)) {
        errors.push(`${sideName}.${k}: impossible rate ${rate} for ${games} games`);
      }
      if (withAgents) {
        if (!validAgents(cell.agents, games, cell.composition, cell.rate)) errors.push(`${sideName}.${k}: invalid agents`);
        else if (Object.keys(cell).at(-1) !== "agents") errors.push(`${sideName}.${k}: agents must be the last key of the cell`);
        else if (Object.keys(cell.agents).some((name, i, all) => i > 0 && all[i - 1] > name)) errors.push(`${sideName}.${k}: agents not in alphabetical order`);
      }
      const gamesInRange = Number.isInteger(games) && games >= 0 && games <= MAX_GAMES;
      if (withRounds && gamesInRange) for (const err of roundsErrors(cell.rounds, games, rate)) errors.push(`${sideName}.${k}: ${err}`);
    }
  }
  return errors;
}

/** Build a private manifest entry (kept strictly outside public site & outside git). */
export function createManifestEntry({ seriesId, summaryText, prepText, poolMaps, cutoffUtc, usTeamId, themTeamId }) {
  const entry = {
    series_id: String(seriesId),
    sha256: sha256Text(summaryText),
    maps: [...poolMaps].map((m) => String(m).trim().toLowerCase()).sort(),
    cutoff_utc: String(cutoffUtc),
    us_team_id: String(usTeamId),
    them_team_id: String(themTeamId),
  };
  if (typeof prepText === "string") entry.prep_sha256 = sha256Text(prepText);
  return entry;
}

function walkFiles(root, prefix = "") {
  const out = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, rel));
    else if (entry.isFile()) out.push({ rel, full, size: statSync(full).size });
  }
  return out;
}

/**
 * Fail-closed release guard for a staged public production directory.
 * Binds staged match_prep.json (series_id, cutoff_utc, team IDs, exact sorted map pool, and prep_sha256 when present)
 * AND verifies summary SHA-256 + strict schema + forbidden-file / bundle leak scan.
 */
export function verifyStagedRelease(stagedSiteDir, privateManifestPath) {
  const errors = [];
  if (!existsSync(stagedSiteDir)) return { ok: false, errors: ["stagedSiteDir missing"] };
  if (!privateManifestPath || !existsSync(privateManifestPath)) {
    return { ok: false, errors: ["private manifest missing (fail-closed)"] };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(privateManifestPath, "utf8"));
  } catch {
    return { ok: false, errors: ["private manifest unreadable JSON"] };
  }
  if (!isPlainObj(manifest) || manifest.schema_version !== 1 || !isPlainObj(manifest.entries)) {
    return { ok: false, errors: ["private manifest invalid shape"] };
  }

  const allFiles = walkFiles(stagedSiteDir);
  for (const f of allFiles) {
    if (FORBIDDEN_FILE_RE.test(f.rel)) errors.push(`forbidden staged file: ${f.rel}`);
  }

  const pathBundles = allFiles.filter((f) => /^assets\/path-[^/]+\.js$/.test(f.rel));
  if (pathBundles.length === 0) {
    errors.push("missing built assets/path-*.js bundle");
  } else {
    for (const b of pathBundles) {
      const code = readFileSync(b.full, "utf8");
      if (!code.includes("match_record_summary.json")) errors.push(`${b.rel}: missing match_record_summary.json`);
      const leak = code.match(FORBIDDEN_BUNDLE_RE);
      if (leak) errors.push(`${b.rel}: forbidden detail reference "${leak[0]}"`);
    }
  }

  const matchesPath = join(stagedSiteDir, "prep-data", "matches.json");
  if (!existsSync(matchesPath)) {
    errors.push("missing prep-data/matches.json");
    return { ok: false, errors };
  }

  const matchesRaw = JSON.parse(readFileSync(matchesPath, "utf8"));
  const list = Array.isArray(matchesRaw) ? matchesRaw : matchesRaw.matches;
  if (!Array.isArray(list) || list.length === 0) {
    errors.push("prep-data/matches.json has no matches");
    return { ok: false, errors };
  }

  for (const m of list) {
    const sid = String(m.series ?? m.series_id ?? "");
    const entry = manifest.entries[sid];
    if (!entry) {
      errors.push(`${sid}: missing verified entry in private manifest`);
      continue;
    }
    if (String(entry.series_id ?? "") !== sid) {
      errors.push(`${sid}: manifest entry.series_id mismatch`);
    }
    const prepPath = join(stagedSiteDir, "prep-data", sid, "match_prep.json");
    const sumPath = join(stagedSiteDir, "prep-data", sid, "match_record_summary.json");
    if (!existsSync(prepPath)) {
      errors.push(`${sid}: missing staged match_prep.json`);
      continue;
    }
    if (!existsSync(sumPath)) {
      errors.push(`${sid}: missing staged match_record_summary.json`);
      continue;
    }

    const prepText = readFileSync(prepPath, "utf8");
    let prep;
    try {
      prep = JSON.parse(prepText);
    } catch {
      errors.push(`${sid}: unreadable staged match_prep.json`);
      continue;
    }

    // S1: strictly bind staged match_prep.json context (target_series_id, cutoff_utc, team IDs, exact sorted pool, prep_sha256)
    if (!validAnnouncement(prep)) errors.push(`${sid}: invalid pool announcement`);
    const prepTarget = prep?.as_of?.target_series_id != null ? String(prep.as_of.target_series_id) : "";
    if (!prepTarget || prepTarget !== sid) {
      errors.push(`${sid}: staged match_prep target_series_id mismatch (${prepTarget || "missing"})`);
    }
    const prepCutoff = typeof prep?.as_of?.cutoff_utc === "string" ? prep.as_of.cutoff_utc : "";
    if (!prepCutoff || prepCutoff !== entry.cutoff_utc) {
      errors.push(`${sid}: cutoff_utc mismatch between staged match_prep and private manifest`);
    }
    const prepUs = prep?.teams?.us?.team_id != null ? String(prep.teams.us.team_id) : "";
    const prepThem = prep?.teams?.them?.team_id != null ? String(prep.teams.them.team_id) : "";
    if (!prepUs || prepUs !== String(entry.us_team_id)) {
      errors.push(`${sid}: us_team_id mismatch between staged match_prep and private manifest`);
    }
    if (!prepThem || prepThem !== String(entry.them_team_id)) {
      errors.push(`${sid}: them_team_id mismatch between staged match_prep and private manifest`);
    }
    const poolMaps = (prep.maps ?? []).map((x) => String(x.map ?? "").trim().toLowerCase()).filter(Boolean);
    const sortedPool = [...poolMaps].sort();
    const manifestMaps = Array.isArray(entry.maps) ? [...entry.maps].map((x) => String(x).trim().toLowerCase()).sort() : [];
    if (!sameStringArray(sortedPool, manifestMaps)) {
      errors.push(`${sid}: map pool mismatch between staged match_prep and private manifest`);
    }
    if (typeof entry.prep_sha256 === "string" && sha256Text(prepText) !== entry.prep_sha256) {
      errors.push(`${sid}: staged match_prep.json sha256 mismatch (mutated or stale prep)`);
    }

    const sumText = readFileSync(sumPath, "utf8");
    const actualHash = sha256Text(sumText);
    if (actualHash !== entry.sha256) {
      errors.push(`${sid}: sha256 mismatch (possible cross-match swap or tampering)`);
    }
    let parsed;
    try {
      parsed = JSON.parse(sumText);
    } catch {
      errors.push(`${sid}: unreadable summary JSON`);
      continue;
    }
    for (const err of validatePublicSummary(parsed, poolMaps)) {
      errors.push(`${sid}: ${err}`);
    }
  }

  return { ok: errors.length === 0, errors, checkedMatches: list.length, checkedFiles: allFiles.length };
}
