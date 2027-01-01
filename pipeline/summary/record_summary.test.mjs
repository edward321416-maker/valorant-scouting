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

// Games with an agent and games won with it.
const au = (played, won = 0) => ({ played, won });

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
    assert.deepEqual(res.summary.them.maps.bind, { games: 1, rate: 100, composition: ["jett", "omen", "sage", "sova", "viper"], agents: { jett: au(1, 1), omen: au(1, 1), sage: au(1, 1), sova: au(1, 1), viper: au(1, 1) } });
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
    assert.deepEqual(result.summary.them.maps.bind, { games: 3, rate: 0, composition: expected, agents: { jett: au(2), omen: au(3), raze: au(1), sage: au(3), sova: au(3), viper: au(3) } });
    assert.deepEqual(result.summary.us.maps.bind, { games: 3, rate: 0 });
    assert.deepEqual(result.summary.them.maps.haven, { games: 0, rate: null });
    assert.equal(result.reconciliation.them.counted_games, 3);
    assert.equal(result.reconciliation.them.source_games, 6);
    assert.equal(result.reconciliation.reconciled, true);
    assert.deepEqual(validatePublicSummary(result.summary, ["bind", "haven"]), []);
  }
  for (const pair of [cells.slice(0, 2), cells.slice(0, 2).reverse()]) {
    assert.deepEqual(summary(pair).summary.them.maps.bind, { games: 2, rate: 0, composition: "tie", agents: { jett: au(1), omen: au(2), raze: au(1), sage: au(2), sova: au(2), viper: au(2) } });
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

// ---- opponent agents per map (invented data only)


const AGENT_FIVE_1 = ["Jett", "Sage", "sova", " omen ", "Viper"];
const AGENT_FIVE_2 = ["Raze", "Sage", "sova", "omen", "Viper"];
const agentRow = (id, agents, { map = "bind", five = FIVE_A, started = "2031-08-20T12:00:00Z", ended = "2031-08-20T18:00:00Z", score = [13, 3] } = {}) => ({
  series_id: "s" + id, ended_at: ended,
  games: [{ game_number: 1, map, started_at: started, score, five, agents }],
});
const LOST = [3, 13];
const agentSummary = (themSeries, poolMaps = ["bind", "haven"]) => computeRecordSummary({
  usSeries: themSeries, themSeries, cutoffUtc: CUTOFF, targetSeriesId: "target", poolMaps,
});

test("agents: games played and won per agent over exactly the counted games, keys alphabetical, nothing else", () => {
  const cells = [agentRow(1, AGENT_FIVE_1), agentRow(2, AGENT_FIVE_2), agentRow(3, [...AGENT_FIVE_1].reverse()),
    // not counted: other five, after the cutoff, the target series, before the lineup date is irrelevant
    agentRow(4, ["Neon", "Fade", "Gekko", "Yoru", "Iso"], { five: FIVE_B, started: "2031-08-19T12:00:00Z" }),
    { ...agentRow(5, ["Neon", "Fade", "Gekko", "Yoru", "Iso"]), ended_at: CUTOFF }, { ...agentRow(6, ["Neon", "Fade", "Gekko", "Yoru", "Iso"]), series_id: "target" }];
  for (const order of [cells, [...cells].reverse()]) {
    const result = agentSummary(order);
    const bind = result.summary.them.maps.bind;
    assert.deepEqual(bind.agents, { jett: au(2, 2), omen: au(3, 3), raze: au(1, 1), sage: au(3, 3), sova: au(3, 3), viper: au(3, 3) });
    assert.deepEqual(Object.keys(bind.agents), ["jett", "omen", "raze", "sage", "sova", "viper"]);
    assert.deepEqual(Object.values(bind.agents).map((a) => Object.keys(a).join()), Array(6).fill("played,won"));
    assert.equal(Object.values(bind.agents).reduce((a, b) => a + b.played, 0), 5 * bind.games);
    assert.equal(Object.values(bind.agents).reduce((a, b) => a + b.won, 0), 5 * 3);
    assert.deepEqual(Object.keys(bind), ["games", "rate", "composition", "agents"].filter((k) => Object.hasOwn(bind, k)));
    assert.equal(result.summary.us.maps.bind.agents, undefined);
    assert.equal(result.summary.them.maps.haven.agents, undefined);
    assert.deepEqual(result.summary.them.maps.haven, { games: 0, rate: null });
    assert.equal(result.reconciliation.them.agents_maps, 1);
    assert.equal(result.reconciliation.them.agents_missing_maps, 0);
    assert.equal(result.reconciliation.them.agents_missing_games, 0);
    assert.equal(result.reconciliation.reconciled, true);
    assert.deepEqual(validatePublicSummary(result.summary, ["bind", "haven"]), []);
  }
});

test("agents: one game with no clear five leaves the whole map without agents and is counted privately", () => {
  for (const bad of [undefined, [...AGENT_FIVE_1.slice(1), "Sage"], ["bad", ...AGENT_FIVE_1.slice(1)], AGENT_FIVE_1.slice(1)]) {
    const result = agentSummary([agentRow(1, AGENT_FIVE_1), agentRow(2, bad)]);
    assert.deepEqual(result.summary.them.maps.bind, { games: 2, rate: 100 });
    assert.equal(result.reconciliation.them.agents_maps, 0);
    assert.equal(result.reconciliation.them.agents_missing_maps, 1);
    assert.equal(result.reconciliation.them.agents_missing_games, 1);
    assert.equal(result.reconciliation.reconciled, true);
  }
});

test("agents: duplicate rows of one game that disagree leave the map without agents; identical ones count once", () => {
  const same = agentSummary([agentRow(1, AGENT_FIVE_1), agentRow(1, AGENT_FIVE_1)]);
  assert.equal(same.summary.them.maps.bind.games, 1);
  assert.deepEqual(same.summary.them.maps.bind.agents, { jett: au(1, 1), omen: au(1, 1), sage: au(1, 1), sova: au(1, 1), viper: au(1, 1) });
  const differ = agentSummary([agentRow(1, AGENT_FIVE_1), agentRow(1, AGENT_FIVE_2)]);
  assert.equal(differ.summary.them.maps.bind.games, 1);
  assert.equal(differ.summary.them.maps.bind.agents, undefined);
  assert.equal(differ.reconciliation.them.agents_missing_maps, 1);
});

test("agents: ten agents on one map, each from 1 to games, and the release check accepts exactly that", () => {
  const ten = [["jett", "sage", "sova", "omen", "viper"], ["raze", "fade", "sova", "omen", "viper"]];
  const rows = [0, 1, 0, 1, 0, 1].map((i, n) => agentRow(n + 1, ten[i], { started: `2031-08-20T1${n}:00:00Z` }));
  const { summary } = agentSummary(rows);
  assert.deepEqual(summary.them.maps.bind.agents, { fade: au(3, 3), jett: au(3, 3), omen: au(6, 6), raze: au(3, 3), sage: au(3, 3), sova: au(6, 6), viper: au(6, 6) });
  assert.deepEqual(validatePublicSummary(summary, ["bind", "haven"]), []);
});

test("agents: wins differ by agent: jett was in the won game, raze in his place in the lost one; swapping the results swaps the wins", () => {
  const won = agentRow(1, AGENT_FIVE_1, { started: "2031-08-20T10:00:00Z" }), lost = agentRow(2, AGENT_FIVE_2, { score: LOST, started: "2031-08-20T11:00:00Z" });
  const bind = agentSummary([won, lost]).summary.them.maps.bind;
  assert.equal(bind.rate, 50);
  assert.equal(bind.composition, "tie");
  assert.deepEqual(bind.agents, { jett: au(1, 1), omen: au(2, 1), raze: au(1, 0), sage: au(2, 1), sova: au(2, 1), viper: au(2, 1) });
  const swapped = agentSummary([agentRow(1, AGENT_FIVE_1, { score: LOST, started: "2031-08-20T10:00:00Z" }), agentRow(2, AGENT_FIVE_2, { started: "2031-08-20T11:00:00Z" })]).summary.them.maps.bind;
  assert.deepEqual(swapped.agents, { jett: au(1, 0), omen: au(2, 1), raze: au(1, 1), sage: au(2, 1), sova: au(2, 1), viper: au(2, 1) });
  assert.deepEqual(validatePublicSummary(agentSummary([won, lost]).summary, ["bind", "haven"]), []);
});

test("agents: 101 games with 51 wins of the same five pass the writer and the release check", () => {
  const rows = Array.from({ length: 101 }, (_, n) => {
    const at = new Date(Date.UTC(2031, 5, 1) + n * 3600e3).toISOString();
    return agentRow(n + 1, AGENT_FIVE_1, { started: at, ended: new Date(Date.UTC(2031, 5, 1) + (n + 1) * 3600e3).toISOString(), score: n < 51 ? [13, 3] : LOST });
  });
  const { summary } = agentSummary(rows);
  assert.equal(summary.them.maps.bind.games, 101);
  assert.equal(summary.them.maps.bind.rate, 50);
  assert.deepEqual(summary.them.maps.bind.agents, Object.fromEntries(["jett", "omen", "sage", "sova", "viper"].map((a) => [a, au(101, 51)])));
  assert.deepEqual(validatePublicSummary(summary, ["bind", "haven"]), []);
});

test("agents: wins are the opponent's own, agents that change between games get their own rate, a map with no win and one with only wins", () => {
  // Four games, two won. Jett played games 1 and 4 (won one), raze games 2 and 3 (won one); the rest played all four.
  const mixed = [agentRow(1, AGENT_FIVE_1, { started: "2031-08-20T10:00:00Z" }), agentRow(2, AGENT_FIVE_2, { score: LOST, started: "2031-08-20T11:00:00Z" }),
    agentRow(3, AGENT_FIVE_2, { started: "2031-08-20T12:00:00Z" }), agentRow(4, AGENT_FIVE_1, { score: LOST, started: "2031-08-20T13:00:00Z" })];
  const bind = agentSummary(mixed).summary.them.maps.bind;
  assert.equal(bind.rate, 50);
  assert.deepEqual(bind.agents, { jett: au(2, 1), omen: au(4, 2), raze: au(2, 1), sage: au(4, 2), sova: au(4, 2), viper: au(4, 2) });
  // Our side lost every game while the opponent won every game: the opponent's numbers follow the opponent.
  const wonSeries = [agentRow(1, AGENT_FIVE_1), agentRow(2, AGENT_FIVE_1)], lostSeries = [agentRow(1, AGENT_FIVE_1, { score: LOST }), agentRow(2, AGENT_FIVE_1, { score: LOST })];
  const sides = computeRecordSummary({ usSeries: lostSeries, themSeries: wonSeries, cutoffUtc: CUTOFF, targetSeriesId: "target", poolMaps: ["bind", "haven"] }).summary;
  assert.equal(sides.us.maps.bind.rate, 0);
  assert.equal(sides.them.maps.bind.rate, 100);
  assert.deepEqual(sides.them.maps.bind.agents, { jett: au(2, 2), omen: au(2, 2), sage: au(2, 2), sova: au(2, 2), viper: au(2, 2) });
  // No win at all: every agent has won nothing.
  const none = agentSummary([agentRow(1, AGENT_FIVE_1, { score: LOST }), agentRow(2, AGENT_FIVE_2, { score: LOST })]).summary.them.maps.bind;
  assert.equal(none.rate, 0);
  assert.ok(Object.values(none.agents).every((a) => a.won === 0));
  assert.deepEqual(validatePublicSummary(agentSummary(mixed).summary, ["bind", "haven"]), []);
  assert.deepEqual(validatePublicSummary(sides, ["bind", "haven"]), []);
});

test("agents: the release check refuses every impossible value (each rule has its own case)", () => {
  // Three games: won, lost, won (67%, W = 2). Jett was in games 1 and 3 (won both), raze in game 2 (lost).
  const good = () => agentSummary([agentRow(1, AGENT_FIVE_1, { started: "2031-08-20T10:00:00Z" }), agentRow(2, AGENT_FIVE_2, { score: LOST, started: "2031-08-20T11:00:00Z" }),
    agentRow(3, AGENT_FIVE_1, { started: "2031-08-20T12:00:00Z" })]).summary;
  const errors = (edit) => { const s = good(); edit(s); return validatePublicSummary(s, ["bind", "haven"]); };
  assert.deepEqual(errors(() => {}), []);
  assert.deepEqual(good().them.maps.bind.agents, { jett: au(2, 2), omen: au(3, 2), raze: au(1, 0), sage: au(3, 2), sova: au(3, 2), viper: au(3, 2) });
  const set = (s, patch) => { Object.assign(s.them.maps.bind.agents, patch); };
  const refused = {
    "the old form, a plain count": (s) => { s.them.maps.bind.agents = { jett: 2, omen: 3, raze: 1, sage: 3, sova: 3, viper: 3 }; },
    "a fraction in played": (s) => set(s, { jett: au(1.5, 1) }),
    "a fraction in won": (s) => set(s, { jett: au(2, 1.5) }),
    "zero played": (s) => set(s, { jett: au(0, 0), raze: au(3, 0) }),
    "more played than games": (s) => set(s, { omen: au(4, 2), raze: au(0, 0) }),
    "played as a string": (s) => set(s, { jett: { played: "2", won: 2 } }),
    "won as a string": (s) => set(s, { jett: { played: 2, won: "2" } }),
    "more won than played": (s) => set(s, { raze: au(1, 2), jett: au(2, 0) }),
    "a negative won": (s) => set(s, { raze: au(1, -1), jett: au(2, 3) }),
    "a third key": (s) => set(s, { jett: { played: 2, won: 2, lost: 0 } }),
    "a missing key": (s) => set(s, { jett: { played: 2 } }),
    "an array instead of the pair": (s) => set(s, { jett: [2, 2] }),
    "more wins than the map has, everything else adds up": (s) => set(s, { jett: au(2, 1), omen: au(3, 3), raze: au(1, 0) }),
    "more losses than the map has, everything else adds up": (s) => set(s, { raze: au(1, 1), sage: au(3, 1) }),
    "played adds up to the wrong total": (s) => set(s, { neon: au(1, 0) }),
    "won adds up to the wrong total": (s) => set(s, { jett: au(2, 1) }),
    "unknown agent": (s) => { delete s.them.maps.bind.agents.raze; s.them.maps.bind.agents.nobody = au(1, 0); },
    "unknown agent in its alphabetical place": (s) => { const a = s.them.maps.bind.agents; delete a.raze; s.them.maps.bind.agents = Object.fromEntries(Object.entries({ ...a, pixie: au(1, 0) }).sort(([x], [y]) => (x < y ? -1 : 1))); },
    "fewer than five": (s) => { s.them.maps.bind.agents = { omen: au(3, 2), sage: au(3, 2), sova: au(3, 2), viper: au(3, 2) }; },
    "composition agent missing": (s) => { delete s.them.maps.bind.agents.jett; s.them.maps.bind.agents.fade = au(2, 2); },
    "agents not the last key": (s) => { const c = s.them.maps.bind; s.them.maps.bind = { games: c.games, rate: c.rate, agents: c.agents, composition: c.composition }; },
    "a tie with only five agents": (s) => { const c = s.them.maps.bind; c.composition = "tie"; c.agents = { jett: au(3, 2), omen: au(3, 2), sage: au(3, 2), sova: au(3, 2), viper: au(3, 2) }; },
    "not in alphabetical order": (s) => { const a = s.them.maps.bind.agents; s.them.maps.bind.agents = Object.fromEntries(Object.entries(a).reverse()); },
    "array": (s) => { s.them.maps.bind.agents = Object.entries(s.them.maps.bind.agents); },
    "on a map without games": (s) => { s.them.maps.haven.agents = s.them.maps.bind.agents; },
    "on our side": (s) => { s.us.maps.bind.agents = s.them.maps.bind.agents; },
    "extra key beside agents": (s) => { s.them.maps.bind.extra = 1; },
  };
  for (const [name, edit] of Object.entries(refused)) assert.ok(errors(edit).length, `${name} must be refused`);
  // composition may be a tie: then only the sum and the bounds apply
  const tie = agentSummary([agentRow(1, AGENT_FIVE_1), agentRow(2, AGENT_FIVE_2)]).summary;
  assert.equal(tie.them.maps.bind.composition, "tie");
  assert.deepEqual(validatePublicSummary(tie, ["bind", "haven"]), []);
});
