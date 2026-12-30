import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { computeRecordSummary, computeSideSummary, parseStrictMomentMs } from "./record_summary.mjs";
import { createManifestEntry, validatePublicSummary, verifyStagedRelease } from "./publish_manifest.mjs";
import { buildSummaryForView, extractVerifiedSeriesEndUtc } from "./build_match_record_summary.mjs";

const FIVE_A = ["p1", "p2", "p3", "p4", "p5"];
const FIVE_B = ["p1", "p2", "p3", "p4", "sub1"];
const CUTOFF = "2031-08-29T18:00:00Z";
const POOL = ["bind", "ascent", "pearl", "split", "icebox", "haven", "lotus"];

test("cutoff boundary: strictly before included, equality/after/unknown/estimated/overlap rejected", () => {
  const series = [
    { series_id: "s1", ended_at: "2031-08-29T17:59:59.999Z", games: [{ game_number: 1, map: "bind", started_at: "2031-08-29T17:00:00Z", score: [13, 5], five: FIVE_A }] },
    { series_id: "s2", ended_at: "2031-08-30T03:00:00+09:00", games: [{ game_number: 1, map: "bind", started_at: "2031-08-29T17:00:00Z", score: [13, 5], five: FIVE_A }] },
    { series_id: "s3", ended_at: "2031-08-29T18:30:00Z", games: [{ game_number: 1, map: "bind", started_at: "2031-08-29T16:30:00Z", score: [13, 4], five: FIVE_A }] },
    { series_id: "s4", ended_at: "2031-08-28", games: [{ game_number: 1, map: "bind", started_at: "2031-08-28T10:00:00Z", score: [13, 2], five: FIVE_A }] },
    { series_id: "s5", ended_at: "2031-08-27T12:00:00Z", end_verified: false, games: [{ game_number: 1, map: "bind", started_at: "2031-08-27T10:00:00Z", score: [13, 2], five: FIVE_A }] },
    { series_id: "900001", ended_at: "2031-08-26T12:00:00Z", games: [{ game_number: 1, map: "bind", started_at: "2031-08-26T10:00:00Z", score: [13, 2], five: FIVE_A }] },
  ];
  const { maps, reconciliation } = computeSideSummary({ series, cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["bind", "ascent"] });
  assert.deepEqual(maps.bind, { games: 1, rate: 100 });
  assert.deepEqual(maps.ascent, { games: 0, rate: null });
  assert.equal(reconciliation.reconciled, true);
  assert.equal(reconciliation.excluded_target_series, 1);
  assert.equal(reconciliation.excluded_end_unknown_or_estimated, 2);
  assert.equal(reconciliation.excluded_end_at_or_after_cutoff, 2);
  assert.equal(reconciliation.counted_games, 1);
  assert.equal(parseStrictMomentMs("2031-02-30T10:00:00Z", { requireTime: true }), null);
});

test("N1 (Q1/Q1b): invalid row does not reserve (series, game_number) slot; identical results in both orders and preserves newest lineup", () => {
  const gInvalid = { game_id: "gA", game_number: 1, map: "bind", started_at: "2031-08-25T10:00:00Z", score: [13, 5], valid: false, five: FIVE_B };
  const gValidReplay = { game_id: "gB", game_number: 1, map: "bind", started_at: "2031-08-25T10:30:00Z", score: [13, 5], valid: true, five: FIVE_A };
  const olderSeries = {
    series_id: "s0",
    ended_at: "2031-08-20T12:00:00Z",
    games: [{ game_id: "g0", game_number: 1, map: "ascent", started_at: "2031-08-20T10:00:00Z", score: [13, 8], valid: true, five: FIVE_B }],
  };

  const invalidFirst = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent"],
    series: [{ series_id: "s1", ended_at: "2031-08-25T12:00:00Z", games: [gInvalid, gValidReplay] }, olderSeries],
  });
  const validFirst = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent"],
    series: [{ series_id: "s1", ended_at: "2031-08-25T12:00:00Z", games: [gValidReplay, gInvalid] }, olderSeries],
  });

  // Both orders must produce byte-identical maps and reconciliation (FIVE_A from gValidReplay is newest lineup; older FIVE_B excluded as other_roster).
  assert.deepEqual(invalidFirst.maps, { bind: { games: 1, rate: 100 }, ascent: { games: 0, rate: null } });
  assert.deepEqual(validFirst.maps, invalidFirst.maps);
  assert.deepEqual(validFirst.reconciliation, invalidFirst.reconciliation);
  assert.equal(invalidFirst.reconciliation.excluded_invalid_or_unfinished, 1);
  assert.equal(invalidFirst.reconciliation.excluded_duplicate_game, 0);
  assert.equal(invalidFirst.reconciliation.excluded_other_roster, 1);
  assert.equal(invalidFirst.reconciliation.counted_games, 1);
  assert.equal(invalidFirst.reconciliation.reconciled, true);
});

test("N1 conflicting valid identities fail closed on affected map and on ambiguous newest lineup in both orders", () => {
  // Case A: conflicting valid identities on an OLDER game (bind) -> newest lineup (FIVE_A on ascent) is unambiguous,
  // but bind is omitted (fail closed) even though bind also had another clean game.
  const c1 = { game_id: "gX", game_number: 1, map: "bind", started_at: "2031-08-20T10:00:00Z", score: [13, 5], five: FIVE_A };
  const c2 = { game_id: "gY", game_number: 1, map: "bind", started_at: "2031-08-20T10:00:00Z", score: [5, 13], five: FIVE_A };
  const cleanBind = { game_id: "gClean", game_number: 1, map: "bind", started_at: "2031-08-19T10:00:00Z", score: [13, 9], five: FIVE_A };
  const newestAscent = { game_id: "gNew", game_number: 1, map: "ascent", started_at: "2031-08-25T10:00:00Z", score: [13, 4], five: FIVE_A };

  const order1 = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent", "pearl"],
    series: [
      { series_id: "sNew", ended_at: "2031-08-25T12:00:00Z", games: [newestAscent] },
      { series_id: "sConf", ended_at: "2031-08-20T12:00:00Z", games: [c1, c2] },
      { series_id: "sClean", ended_at: "2031-08-19T12:00:00Z", games: [cleanBind] },
    ],
  });
  const order2 = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent", "pearl"],
    series: [
      { series_id: "sNew", ended_at: "2031-08-25T12:00:00Z", games: [newestAscent] },
      { series_id: "sConf", ended_at: "2031-08-20T12:00:00Z", games: [c2, c1] },
      { series_id: "sClean", ended_at: "2031-08-19T12:00:00Z", games: [cleanBind] },
    ],
  });
  assert.deepEqual(order1.maps, { ascent: { games: 1, rate: 100 }, pearl: { games: 0, rate: null } });
  assert.equal("bind" in order1.maps, false); // affected map omitted
  assert.deepEqual(order2.maps, order1.maps);
  assert.deepEqual(order2.reconciliation, order1.reconciliation);
  assert.equal(order1.reconciliation.reconciled, true);

  // Case B: conflicting valid identities at the NEWEST timestamp -> lineup itself is ambiguous -> ALL maps omitted!
  const newC1 = { game_id: "gNew1", game_number: 1, map: "bind", started_at: "2031-08-26T10:00:00Z", score: [13, 5], five: FIVE_A };
  const newC2 = { game_id: "gNew2", game_number: 1, map: "bind", started_at: "2031-08-26T10:00:00Z", score: [13, 5], five: FIVE_B };
  const ambigLineup = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "ascent"],
    series: [
      { series_id: "sNewConf", ended_at: "2031-08-26T12:00:00Z", games: [newC1, newC2] },
      { series_id: "sOld", ended_at: "2031-08-25T12:00:00Z", games: [newestAscent] },
    ],
  });
  assert.deepEqual(ambigLineup.maps, {});
  assert.equal(ambigLineup.reconciliation.has_verified_lineup, false);
  assert.equal(ambigLineup.reconciliation.reconciled, true);
});

test("N1 (Q7) end-to-end builder: games.csv with invalid g10 then valid replay g11 counts sole valid replay once", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "summary-q7-"));
  try {
    const viewDir = join(tmp, "view");
    mkdirSync(join(viewDir, "meta"), { recursive: true });
    mkdirSync(join(viewDir, "val"), { recursive: true });

    const feedFile = "val/events_5001.jsonl.zst";
    const feedLine = JSON.stringify({ occurredAt: "2031-08-20T12:00:00Z", events: [{ type: "team-won-series", actor: { id: "97" } }] });
    writeFileSync(join(viewDir, feedFile), zstdCompressSync(Buffer.from(feedLine + "\n", "utf8")));
    writeFileSync(join(viewDir, "asof.json"), JSON.stringify({ schema: 1, target_series_id: "900001", cutoff_utc: CUTOFF }));
    writeFileSync(join(viewDir, "val", "series.csv"), `series_id,event,stage,scheduled_start,teams,file,ability_supplement\n5001,Test,Stage 1,2031-08-20T10:00:00Z,97;81,${feedFile},\n`);
    writeFileSync(
      join(viewDir, "meta", "games.csv"),
      [
        "title,series_id,game_id,game_number,map,patch,started_at,finished,winner_team_id,team1_id,team1_name,team1_side,team1_score,team2_id,team2_name,team2_side,team2_score,session,session_valid",
        "val,5001,g10,1,bind,1,2031-08-20T10:00:00Z,False,97,97,Red Foxes,atk,2,81,Blue Herons,def,1,1,False",
        "val,5001,g11,1,bind,1,2031-08-20T10:30:00Z,True,97,97,Red Foxes,atk,13,81,Blue Herons,def,5,2,True",
      ].join("\n") + "\n",
    );
    writeFileSync(
      join(viewDir, "meta", "rosters.csv"),
      [
        "title,series_id,game_id,game_number,team_id,team_name,side,player_id,player_name,character_id,character_name,participation_status,session",
        ...FIVE_A.map((pid) => `val,5001,g10,1,97,Red Foxes,atk,${pid},P,c1,Omen,active,1`),
        ...FIVE_A.map((pid, i) => `val,5001,g11,1,97,Red Foxes,atk,${pid},P,c1,${["Sage", "Omen", "Jett", "Viper", "Sova"][i]},active,2`),
      ].join("\n") + "\n",
    );
    const prepPath = join(tmp, "match_prep.json");
    writeFileSync(prepPath, JSON.stringify({
      as_of: { target_series_id: "900001", cutoff_utc: CUTOFF },
      teams: { us: { team_id: "79" }, them: { team_id: "97" } },
      maps: [{ map: "bind" }, { map: "ascent" }],
    }));

    const res = await buildSummaryForView({ viewDir, matchPrepPath: prepPath });
    assert.deepEqual(res.summary.them.maps.bind, { games: 1, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"] });
    assert.deepEqual(res.summary.them.maps.ascent, { games: 0, rate: null });
    assert.equal(res.reconciliation.them.excluded_invalid_or_unfinished, 1);
    assert.equal(res.reconciliation.them.excluded_duplicate_game, 0);
    assert.equal(res.reconciliation.them.counted_games, 1);
    assert.equal(res.reconciliation.reconciled, true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("S2: unknown-end series or invalid/unfinished games only on a map omit that map (never verified zero)", () => {
  const { maps, reconciliation } = computeSideSummary({
    cutoffUtc: CUTOFF,
    targetSeriesId: "900001",
    poolMaps: ["bind", "lotus", "pearl", "ascent"],
    series: [
      { series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [
        { game_id: "g1", game_number: 1, map: "bind", started_at: "2031-08-20T10:00:00Z", score: [13, 5], five: FIVE_A },
        { game_id: "g2", game_number: 2, map: "pearl", started_at: "2031-08-20T11:00:00Z", score: [13, 5], valid: false, five: FIVE_A },
      ] },
      { series_id: "s2", ended_at: null, end_verified: false, games: [
        { game_id: "g3", game_number: 1, map: "lotus", started_at: "2031-08-21T10:00:00Z", score: [13, 5], five: FIVE_A },
      ] },
    ],
  });
  assert.deepEqual(maps.bind, { games: 1, rate: 100 });
  assert.deepEqual(maps.ascent, { games: 0, rate: null });
  assert.equal("lotus" in maps, false);
  assert.equal("pearl" in maps, false);
  assert.equal(reconciliation.excluded_invalid_or_unfinished, 1);
  assert.equal(reconciliation.excluded_end_unknown_or_estimated, 1);
  assert.equal(reconciliation.reconciled, true);
});

test("S4: extractVerifiedSeriesEndUtc requires team-won-series and never infers end from series-ended-game alone", () => {
  const truncated = [
    { occurredAt: "2031-08-29T16:00:00Z", events: [{ type: "series-ended-game", target: { id: "g1" } }] },
    { occurredAt: "2031-08-29T17:00:00Z", events: [{ type: "series-ended-game", target: { id: "g2" } }] },
  ];
  assert.equal(extractVerifiedSeriesEndUtc(truncated), null);

  const completed = [
    ...truncated,
    { occurredAt: "2031-08-29T17:05:00Z", events: [{ type: "team-won-series", actor: { id: "79" } }] },
  ];
  assert.equal(extractVerifiedSeriesEndUtc(completed), "2031-08-29T17:05:00.000Z");
});

test("S7: mixed game_id / missing game_id true duplicate is deduped in both orders and equal start_ms tie-breaks by series end", () => {
  const withId = { game_id: "g1", game_number: 1, map: "bind", started_at: "2031-08-20", score: [13, 5], five: FIVE_B };
  const withoutId = { game_number: 1, map: "bind", started_at: "2031-08-20", score: [13, 5], five: FIVE_B };
  const newer = { series_id: "s0", ended_at: "2031-08-20T18:00:00Z", games: [{ game_id: "g2", game_number: 1, map: "bind", started_at: "2031-08-20", score: [8, 13], five: FIVE_A }] };

  const a = computeSideSummary({ cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["bind"], series: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [withId, withoutId] }, newer] });
  const b = computeSideSummary({ cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["bind"], series: [{ series_id: "s1", ended_at: "2031-08-20T12:00:00Z", games: [withoutId, withId] }, newer] });
  assert.deepEqual(a.maps.bind, { games: 1, rate: 0 });
  assert.deepEqual(b.maps, a.maps);
  assert.deepEqual(b.reconciliation, a.reconciliation);
  assert.equal(a.reconciliation.excluded_duplicate_game, 1);
  assert.equal(a.reconciliation.excluded_other_roster, 1);
  assert.equal(a.reconciliation.reconciled, true);
});

test("exact 5/5 roster (no 4/5), substitution, duplicates, malformed scores, map wins not rounds, zero wins vs zero games vs unknown", () => {
  const series = [
    {
      series_id: "s10",
      ended_at: "2031-08-25T12:00:00Z",
      games: [
        { game_id: "g1", game_number: 1, map: "ascent", started_at: "2031-08-25T10:00:00Z", score: [11, 13], five: FIVE_A },
        { game_id: "g1", game_number: 1, map: "ascent", started_at: "2031-08-25T10:00:00Z", score: [11, 13], five: FIVE_A },
        { game_id: "g2", game_number: 2, map: "pearl", started_at: "2031-08-25T11:00:00Z", score: [12, 12], five: FIVE_A },
      ],
    },
    {
      series_id: "s9",
      ended_at: "2031-08-20T12:00:00Z",
      games: [
        { game_id: "g3", game_number: 1, map: "bind", started_at: "2031-08-20T10:00:00Z", score: [13, 1], five: FIVE_B },
        { game_id: "g4", game_number: 2, map: "lotus", started_at: "2031-08-20T11:00:00Z", score: [13, 5], five: ["p1", "p2", "p3", "p4"] },
      ],
    },
  ];
  const { maps, reconciliation } = computeSideSummary({ series, cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: ["ascent", "bind", "pearl", "lotus", "haven"] });
  assert.deepEqual(maps.ascent, { games: 1, rate: 0 });
  assert.deepEqual(maps.bind, { games: 0, rate: null });
  assert.deepEqual(maps.haven, { games: 0, rate: null });
  assert.equal("lotus" in maps, false);
  assert.equal("pearl" in maps, false);
  assert.equal(reconciliation.reconciled, true);
});

test("known synthetic Bind scenario: Cloud9 2/4 50% vs Red Foxes 2/3 67% with 1 other roster + 1 unknown excluded per side", () => {
  const usSeries = [
    {
      series_id: "u1",
      ended_at: "2031-08-19T22:00:00Z",
      games: [
        { game_number: 1, map: "bind", started_at: "2031-08-19T18:00:00Z", score: [5, 13], five: FIVE_A },
        { game_number: 2, map: "bind", started_at: "2031-08-18T18:00:00Z", score: [13, 10], five: FIVE_A },
        { game_number: 3, map: "bind", started_at: "2031-08-17T18:00:00Z", score: [13, 8], five: FIVE_A },
        { game_number: 4, map: "bind", started_at: "2031-08-16T18:00:00Z", score: [9, 13], five: FIVE_A },
        { game_number: 5, map: "bind", started_at: "2031-08-12T18:00:00Z", score: [13, 5], five: FIVE_B },
        { game_number: 6, map: "bind", started_at: "2031-08-11T18:00:00Z", score: [13, 5], five: null },
      ],
    },
  ];
  const themSeries = [
    {
      series_id: "t1",
      ended_at: "2031-08-19T22:00:00Z",
      games: [
        { game_number: 1, map: "bind", started_at: "2031-08-19T18:00:00Z", score: [13, 5], five: FIVE_A },
        { game_number: 2, map: "bind", started_at: "2031-08-18T18:00:00Z", score: [13, 5], five: FIVE_A },
        { game_number: 3, map: "bind", started_at: "2031-08-17T18:00:00Z", score: [8, 13], five: FIVE_A },
        { game_number: 4, map: "bind", started_at: "2031-08-12T18:00:00Z", score: [13, 5], five: FIVE_B },
        { game_number: 5, map: "bind", started_at: "2031-08-11T18:00:00Z", score: [13, 5], five: ["p1", "p1", "p3", "p4", "p5"] },
      ],
    },
  ];
  const { summary, reconciliation } = computeRecordSummary({ usSeries, themSeries, cutoffUtc: CUTOFF, targetSeriesId: "900001", poolMaps: POOL });
  assert.deepEqual(summary.us.maps.bind, { games: 4, rate: 50 });
  assert.deepEqual(summary.them.maps.bind, { games: 3, rate: 67 });
  assert.equal(reconciliation.reconciled, true);
  assert.deepEqual(validatePublicSummary(summary, POOL), []);
});

test("S1: private manifest release guard binds staged prep cutoff, teams, map pool, prep_sha256, and blocks swaps/leaks", () => {
  const tmp = mkdtempSync(join(tmpdir(), "summary-guard-"));
  try {
    const site = join(tmp, "site");
    const priv = join(tmp, "private-manifest.json");
    mkdirSync(join(site, "assets"), { recursive: true });
    mkdirSync(join(site, "prep-data", "900001"), { recursive: true });
    mkdirSync(join(site, "prep-data", "900002"), { recursive: true });
    writeFileSync(join(site, "assets", "path-test.js"), 'const f = "match_record_summary.json";');
    writeFileSync(join(site, "prep-data", "matches.json"), JSON.stringify([{ series: "900001" }, { series: "900002" }]));
    const prep1 = JSON.stringify({ as_of: { target_series_id: "900001", cutoff_utc: CUTOFF }, teams: { us: { team_id: "79" }, them: { team_id: "97" } }, maps: [{ map: "bind" }, { map: "ascent" }] });
    const prep2 = JSON.stringify({ as_of: { target_series_id: "900002", cutoff_utc: CUTOFF }, teams: { us: { team_id: "79" }, them: { team_id: "96" } }, maps: [{ map: "bind" }, { map: "ascent" }] });
    writeFileSync(join(site, "prep-data", "900001", "match_prep.json"), prep1);
    writeFileSync(join(site, "prep-data", "900002", "match_prep.json"), prep2);

    const sum1 = JSON.stringify({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: { games: 4, rate: 50 } } }, them: { maps: { bind: { games: 3, rate: 67, composition: ["jett", "omen", "sage", "sova", "viper"] } } } });
    const sum2 = JSON.stringify({ schema_version: 1, kind: "match_record_summary", us: { maps: { bind: { games: 2, rate: 100 } } }, them: { maps: { bind: { games: 2, rate: 0 } } } });
    writeFileSync(join(site, "prep-data", "900001", "match_record_summary.json"), sum1);
    writeFileSync(join(site, "prep-data", "900002", "match_record_summary.json"), sum2);

    const manifest = {
      schema_version: 1,
      entries: {
        "900001": createManifestEntry({ seriesId: "900001", summaryText: sum1, prepText: prep1, poolMaps: ["bind", "ascent"], cutoffUtc: CUTOFF, usTeamId: "79", themTeamId: "97" }),
        "900002": createManifestEntry({ seriesId: "900002", summaryText: sum2, prepText: prep2, poolMaps: ["bind", "ascent"], cutoffUtc: CUTOFF, usTeamId: "79", themTeamId: "96" }),
      },
    };
    writeFileSync(priv, JSON.stringify(manifest));

    assert.equal(verifyStagedRelease(site, priv).ok, true);
    const cellPath = join(site, "prep-data", "900001", "match_record_summary.json");
    writeFileSync(cellPath, sum1.replace("jett", "neon"));
    assert.ok(verifyStagedRelease(site, priv).errors.some((e) => /sha256 mismatch/.test(e)));
    writeFileSync(cellPath, sum1);

    writeFileSync(join(site, "prep-data", "900001", "match_prep.json"), JSON.stringify({
      as_of: { target_series_id: "900001", cutoff_utc: "2031-09-05T18:00:00Z" },
      teams: { us: { team_id: "1" }, them: { team_id: "55" } },
      maps: [{ map: "bind" }, { map: "ascent" }, { map: "pearl" }],
    }));
    const stalePrep = verifyStagedRelease(site, priv);
    assert.equal(stalePrep.ok, false);
    assert.ok(stalePrep.errors.some((e) => /cutoff_utc mismatch/.test(e)));
    assert.ok(stalePrep.errors.some((e) => /us_team_id mismatch/.test(e)));
    assert.ok(stalePrep.errors.some((e) => /them_team_id mismatch/.test(e)));
    assert.ok(stalePrep.errors.some((e) => /map pool mismatch/.test(e)));

    writeFileSync(join(site, "prep-data", "900001", "match_prep.json"), prep1 + " ");
    const mutated = verifyStagedRelease(site, priv);
    assert.equal(mutated.ok, false);
    assert.ok(mutated.errors.some((e) => /prep\.json sha256 mismatch/.test(e)));
    writeFileSync(join(site, "prep-data", "900001", "match_prep.json"), prep1);

    writeFileSync(join(site, "prep-data", "900001", "match_record_summary.json"), sum2);
    writeFileSync(join(site, "prep-data", "900002", "match_record_summary.json"), sum1);
    const swapped = verifyStagedRelease(site, priv);
    assert.equal(swapped.ok, false);
    assert.equal(swapped.errors.length, 2);
    assert.ok(swapped.errors.every((e) => /sha256 mismatch/.test(e)));
    writeFileSync(join(site, "prep-data", "900001", "match_record_summary.json"), sum1);
    writeFileSync(join(site, "prep-data", "900002", "match_record_summary.json"), sum2);

    assert.equal(verifyStagedRelease(site, join(tmp, "missing.json")).ok, false);
    writeFileSync(join(site, "prep-data", "900001", "match_record.json"), "{}");
    assert.equal(verifyStagedRelease(site, priv).ok, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("composition uses only counted maps, collapses order, exposes no frequencies or tie candidates", () => {
  const a = ["Jett", "Sage", "sova", " omen ", "Viper"];
  const b = ["Raze", ...a.slice(1)];
  const row = (id, agents, five = FIVE_A) => ({
    series_id: "s" + id, ended_at: "2031-08-20T18:00:00Z",
    games: [{ game_number: 1, map: "bind", started_at: "2031-08-20T12:00:00Z", score: [3, 13], five, agents }],
  });
  const summary = (series) => computeRecordSummary({
    usSeries: series, themSeries: series, cutoffUtc: CUTOFF, targetSeriesId: "target", poolMaps: ["bind", "haven"],
  });
  const cells = [row(1, a), row(2, b), row(3, [...a].reverse()),
    { ...row(4, b, FIVE_B), games: [{ ...row(4, b, FIVE_B).games[0], started_at: "2031-08-19" }] },
    { ...row(5, b), ended_at: CUTOFF }, { ...row(6, b), series_id: "target" }];
  const expected = ["jett", "omen", "sage", "sova", "viper"];
  for (const order of [cells, [...cells].reverse()]) {
    const result = summary(order);
    assert.deepEqual(result.summary.them.maps.bind, { games: 3, rate: 0, composition: expected });
    assert.deepEqual(result.summary.us.maps.bind, { games: 3, rate: 0 });
    assert.deepEqual(result.summary.them.maps.haven, { games: 0, rate: null });
    assert.equal(result.reconciliation.them.counted_games, 3);
    assert.equal(result.reconciliation.them.source_games, 6);
    assert.equal(result.reconciliation.reconciled, true);
    assert.deepEqual(validatePublicSummary(result.summary, ["bind", "haven"]), []);
  }
  for (const pair of [cells.slice(0, 2), cells.slice(0, 2).reverse()]) {
    assert.deepEqual(summary(pair).summary.them.maps.bind, { games: 2, rate: 0, composition: "tie" });
  }
  for (const missing of [undefined, [...a.slice(1), "Sage"], ["bad", ...a.slice(1)]]) {
    assert.deepEqual(summary([row(1, a), row(2, missing)]).summary.them.maps.bind, { games: 2, rate: 0 });
  }
  assert.deepEqual(summary([row(1, a), row(1, b)]).summary.them.maps.bind, { games: 1, rate: 0 });
  for (const bad of [a, [expected], "tie", [...expected, "omen"], { names: expected, count: 1 }]) {
    const sample = summary([row(1, a)]).summary;
    sample.them.maps.bind.composition = bad;
    assert.ok(validatePublicSummary(sample, ["bind", "haven"]).length);
  }
});
