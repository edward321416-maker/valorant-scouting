// End-to-end test for pipeline/build_team_paths.mjs (invented data only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zstdCompressSync } from "node:zlib";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const CLI = resolve(import.meta.dirname, "..", "build_team_paths.mjs");

function writeCsv(path, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))];
  writeFileSync(path, lines.join("\n") + "\n", "utf8");
}

function writeZstdJsonl(path, objects) {
  const text = objects.map((o) => JSON.stringify(o)).join("\n") + "\n";
  writeFileSync(path, zstdCompressSync(Buffer.from(text, "utf8")));
}

function buildFeedAndSupplement(gameId, teamA, teamB, baseMs, withHabitPlayerId) {
  const feed = [];
  const supp = [];
  const t1Players = [
    { id: teamA.players[0][0], position: { x: 0, y: 0 } },
    { id: teamA.players[1][0], position: { x: 1000, y: 0 } },
    { id: teamA.players[2][0], position: { x: 1000, y: 10 } },
    { id: teamA.players[3][0], position: { x: 500, y: 300 } },
    { id: teamA.players[4][0], position: { x: 1000, y: 300 } },
  ];
  const t2Players = teamB.players.map(([id]) => ({ id, position: { x: 500, y: 500 } }));

  for (let r = 1; r <= 8; r++) {
    const fe = baseMs + (r - 1) * 60_000;
    const fs = fe - 20_000;
    const we = fe + 40_000;
    feed.push({
      occurredAt: new Date(fs - 1000).toISOString(),
      events: [{ type: "game-started-round", actor: { type: "game", id: gameId } }],
    });
    feed.push({
      occurredAt: new Date(fs).toISOString(),
      events: [{ type: "round-started-freezetime", actor: { type: "round", id: `r${r}`, state: { sequenceNumber: r } } }],
    });
    feed.push({
      occurredAt: new Date(fe).toISOString(),
      events: [
        {
          type: "round-ended-freezetime",
          actor: {
            type: "round",
            id: `r${r}`,
            state: {
              sequenceNumber: r,
              teams: [
                { id: teamA.id, side: "attacker" },
                { id: teamB.id, side: "defender" },
              ],
            },
          },
          seriesState: {
            games: [
              {
                id: gameId,
                teams: [
                  { id: teamA.id, side: "attacker", players: t1Players },
                  { id: teamB.id, side: "defender", players: t2Players },
                ],
              },
            ],
          },
        },
      ],
    });
    if (withHabitPlayerId && r <= 4) {
      // Plant at C Site (1000, 300)
      feed.push({
        occurredAt: new Date(fe + 20_000).toISOString(),
        events: [
          {
            type: "player-completed-plantBomb",
            actor: { type: "player", id: teamA.players[1][0], state: { teamId: teamA.id, game: { position: { x: 1000, y: 300 } } } },
          },
        ],
      });
      // Cast snake-bite at A Lobby (0, 0), 5.0 s after barrier drop
      supp.push({
        game_id: gameId,
        player_id: withHabitPlayerId,
        ability: "snake-bite",
        slot: "GRENADE",
        in_grid: true,
        quality: "ok",
        occurred_at: new Date(fe + 5_000).toISOString(),
        interpolated: { position: { x: 0, y: 0 } },
      });
    }
    feed.push({
      occurredAt: new Date(we).toISOString(),
      events: [
        {
          type: "team-won-round",
          actor: { id: teamA.id },
          target: { state: { sequenceNumber: r } },
          seriesStateDelta: { games: [{ id: gameId }] },
        },
      ],
    });
  }
  return { feed, supp };
}

function makeFixture(root) {
  const dataDir = join(root, "data");
  const metaDir = join(root, "meta");
  mkdirSync(join(dataDir, "meta"), { recursive: true });
  mkdirSync(join(dataDir, "val"), { recursive: true });
  mkdirSync(join(dataDir, "val-ability-supplements"), { recursive: true });
  mkdirSync(metaDir, { recursive: true });

  const team10 = {
    id: "10",
    name: "Red",
    players: [
      ["1", "ann", "Viper"],
      ["2", "bea", "Omen"],
      ["3", "cal", "Raze"],
      ["4", "dan", "Fade"],
      ["5", "eli", "Cypher"],
    ],
  };
  const team20 = {
    id: "20",
    name: "Blue",
    players: [
      ["21", "b1", "Astra"],
      ["22", "b2", "Sova"],
      ["23", "b3", "Jett"],
      ["24", "b4", "Killjoy"],
      ["25", "b5", "Breach"],
    ],
  };
  const team79 = {
    id: "79",
    name: "Cloud9",
    players: [
      ["71", "c1", "Omen"],
      ["72", "c2", "Sova"],
      ["73", "c3", "Jett"],
      ["74", "c4", "Cypher"],
      ["75", "c5", "Kay/O"],
    ],
  };

  const seriesSpecs = [
    { sid: "s1", gid: "g1", at: "2025-04-01T18:00:00.000Z", a: team10, b: team20, habit: "1" },
    { sid: "s2", gid: "g2", at: "2025-04-02T18:00:00.000Z", a: team10, b: team20, habit: "1" },
    { sid: "s3", gid: "g3", at: "2025-04-03T18:00:00.000Z", a: team10, b: team20, habit: "1" },
    { sid: "s4", gid: "g4", at: "2025-04-04T18:00:00.000Z", a: team79, b: team20, habit: null },
  ];

  const seriesRows = [];
  const gameRows = [];
  const rosterRows = [];

  for (const sp of seriesSpecs) {
    const feedRel = `val/events_${sp.sid}_grid.jsonl.zst`;
    const suppRel = `val-ability-supplements/${sp.sid}.jsonl.zst`;
    seriesRows.push({
      series_id: sp.sid,
      event: "VCT Americas - Stage 1 2025",
      file: feedRel,
      ability_supplement: suppRel,
    });
    gameRows.push({
      title: "val",
      game_id: sp.gid,
      series_id: sp.sid,
      game_number: "1",
      map: "lotus",
      started_at: sp.at,
      team1_id: sp.a.id,
      team1_name: sp.a.name,
      team2_id: sp.b.id,
      team2_name: sp.b.name,
      session_valid: "True",
    });
    for (const tm of [sp.a, sp.b]) {
      for (const [pid, pname, agent] of tm.players) {
        rosterRows.push({
          title: "val",
          game_id: sp.gid,
          team_id: tm.id,
          player_id: pid,
          player_name: pname,
          character_name: agent,
          participation_status: "active",
        });
      }
    }
    const { feed, supp } = buildFeedAndSupplement(sp.gid, sp.a, sp.b, Date.parse(sp.at), sp.habit);
    writeZstdJsonl(join(dataDir, feedRel), feed);
    writeZstdJsonl(join(dataDir, suppRel), supp);
  }

  writeCsv(join(dataDir, "val", "series.csv"), ["series_id", "event", "file", "ability_supplement"], seriesRows);
  writeCsv(
    join(dataDir, "meta", "games.csv"),
    ["title", "game_id", "series_id", "game_number", "map", "started_at", "team1_id", "team1_name", "team2_id", "team2_name", "session_valid"],
    gameRows,
  );
  writeCsv(
    join(dataDir, "meta", "rosters.csv"),
    ["title", "game_id", "team_id", "player_id", "player_name", "character_name", "participation_status"],
    rosterRows,
  );

  // Small valorant-api.com-shaped maps.json & agents.json
  writeFileSync(
    join(metaDir, "maps.json"),
    JSON.stringify({
      data: [
        {
          displayName: "Lotus",
          // Map the invented caster and teammates into the actual Lotus area grid.
          xMultiplier: -0.0005,
          xScalarToAdd: 0.665,
          yMultiplier: -0.0005,
          yScalarToAdd: 0.729,
          callouts: [
            { superRegionName: "A", regionName: "Lobby", location: { x: 0, y: 0 } },
            { superRegionName: "A", regionName: "Site", location: { x: 0, y: 300 } },
            { superRegionName: "B", regionName: "Site", location: { x: 500, y: 300 } },
            { superRegionName: "C", regionName: "Lobby", location: { x: 1000, y: 0 } },
            { superRegionName: "C", regionName: "Site", location: { x: 1000, y: 300 } },
          ],
        },
      ],
    }),
  );
  writeFileSync(
    join(metaDir, "agents.json"),
    JSON.stringify({
      data: [
        {
          displayName: "Viper",
          isPlayableCharacter: true,
          abilities: [{ slot: "Grenade", displayName: "Snake Bite" }],
        },
      ],
    }),
  );

  const indexPath = join(root, "index.json");
  writeFileSync(
    indexPath,
    JSON.stringify({
      schema_version: 4,
      teams: [
        { team_id: "79", name: "Cloud9", current_maps: ["lotus", "bind"] },
        { team_id: "10", name: "Red", current_maps: ["lotus", "bind"] },
        { team_id: "20", name: "Blue", current_maps: ["lotus", "bind"] },
      ],
    }),
  );

  return { dataDir, metaDir, indexPath };
}

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

test("build_team_paths end-to-end: files, habit math, --team, guards, stale cleanup, and --jobs determinism", () => {
  const root = mkdtempSync(join(tmpdir(), "c9-team-paths-e2e-"));
  try {
    const { dataDir, metaDir, indexPath } = makeFixture(root);
    const cache1 = join(root, "cache1");
    const out1 = join(root, "out1");

    // Pre-populate stale 999.json and non-matching notes.txt to test cleanup on full run.
    mkdirSync(join(out1, "paths"), { recursive: true });
    writeFileSync(join(out1, "paths", "999.json"), '{"stale":true}');
    writeFileSync(join(out1, "paths", "notes.txt"), "keep me");

    const r1 = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", out1, "--index", indexPath, "--cache", cache1, "--jobs", "1"]);
    assert.equal(r1.status, 0, r1.stderr);

    // One file per non-own team (10, 20), none for 79; stale 999.json removed; notes.txt kept.
    const files1 = readdirSync(join(out1, "paths")).sort();
    assert.deepEqual(files1, ["10.json", "20.json", "notes.txt"]);
    assert.equal(readFileSync(join(out1, "paths", "notes.txt"), "utf8"), "keep me");

    // Check Team 10's file in detail (worked out by hand).
    const raw10 = readFileSync(join(out1, "paths", "10.json"), "utf8");
    const t10 = JSON.parse(raw10);
    assert.equal(t10.schema_version, 1);
    assert.equal(t10.kind, "team_path");
    assert.equal(t10.team_id, "10");
    assert.equal(t10.from, "2025-04-01T18:00:00.000Z");
    assert.equal(t10.to, "2025-04-03T18:00:00.000Z");
    assert.deepEqual(
      t10.maps.lotus.recent[0].five.map((p) => `${p.name}:${p.agent}`),
      ["ann:viper", "bea:omen", "cal:raze", "dan:fade", "eli:cypher"],
    );
    assert.equal(t10.maps.lotus.games, 3);
    assert.equal(t10.maps.lotus.in_a_row, 3);
    assert.equal(t10.maps.bind.games, 0);

    const key = "1|lotus|attack|snake-bite|A Lobby|0";
    assert.deepEqual(t10.maps.lotus.habits, [key]);
    assert.equal(t10.habits.length, 1);
    assert.equal(t10.habits[0].rounds_seen, 12);
    assert.equal(t10.habits[0].eligible_rounds, 24);
    assert.equal(t10.habits[0].rate, 0.5);
    assert.equal(t10.habits[0].games, 3);
    assert.equal(t10.habits[0].ability.name, "Snake Bite");

    assert.deepEqual(t10.crowd[key], {
      rounds: 12,
      group: "alone",
      n: 12,
      any: 0,
      spike: { A: 0, B: 0, C: 12, none: 0, unknown: 0 },
      example: {
        series_id: "s1",
        game_number: 1,
        round: 1,
        mates: [
          [0.665, 0.229],
          [0.66, 0.229],
          [0.515, 0.479],
          [0.515, 0.229],
        ],
      },
    });

    // Scene timestamps worked out by hand: 5s, 65s, 125s, 185s in each of s1, s2, s3.
    assert.deepEqual(
      t10.scenes.habits[key],
      ["s1", "s2", "s3"].flatMap((series) =>
        [1, 2, 3, 4].map((round) => ({ series, game: 1, round, t: (round - 1) * 60 + 5 })),
      ),
    );
    assert.deepEqual(t10.scenes.series.s1, { maps: [{ game: 1, map: "lotus", rounds: 8, t: 0 }] });

    // --jobs 3 with a fresh cache produces byte-identical output to --jobs 1.
    const cache3 = join(root, "cache3");
    const out3 = join(root, "out3");
    const r3 = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", out3, "--index", indexPath, "--cache", cache3, "--jobs", "3"]);
    assert.equal(r3.status, 0, r3.stderr);
    assert.equal(readFileSync(join(out3, "paths", "10.json"), "utf8"), raw10);
    assert.equal(readFileSync(join(out3, "paths", "20.json"), "utf8"), readFileSync(join(out1, "paths", "20.json"), "utf8"));

    // --team 10 rewrites only 10.json and does not touch 20.json or delete stale files.
    writeFileSync(join(out1, "paths", "20.json"), "SENTINEL");
    writeFileSync(join(out1, "paths", "999.json"), "STALE");
    const rOne = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", out1, "--index", indexPath, "--cache", cache1, "--team", "10"]);
    assert.equal(rOne.status, 0, rOne.stderr);
    assert.equal(readFileSync(join(out1, "paths", "10.json"), "utf8"), raw10);
    assert.equal(readFileSync(join(out1, "paths", "20.json"), "utf8"), "SENTINEL");
    assert.equal(readFileSync(join(out1, "paths", "999.json"), "utf8"), "STALE");

    // --team 79 exits 1 and writes nothing.
    const outOwn = join(root, "out-own");
    const rOwn = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outOwn, "--index", indexPath, "--cache", cache1, "--team", "79"]);
    assert.equal(rOwn.status, 1);
    assert.equal(existsSync(outOwn), false);

    // --out inside the repository exits 1 and writes nothing.
    const outInsideRepo = join(REPO_ROOT, "pipeline", "out", "should-not-exist-step7");
    const rInside = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outInsideRepo, "--index", indexPath, "--cache", cache1]);
    assert.equal(rInside.status, 1);
    assert.equal(existsSync(outInsideRepo), false);

    // --out inside the data folder exits 1 and writes nothing.
    const outInsideData = join(dataDir, "sub-out");
    const rInData = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outInsideData, "--index", indexPath, "--cache", cache1]);
    assert.equal(rInData.status, 1);
    assert.equal(existsSync(outInsideData), false);

    // Unknown --team id exits 1 and writes nothing.
    const outMissing = join(root, "out-missing");
    const rMissing = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outMissing, "--index", indexPath, "--cache", cache1, "--team", "99999"]);
    assert.equal(rMissing.status, 1);
    assert.equal(existsSync(outMissing), false);

    // A feed that cannot be read, or is gone while the cache still knows the series: exit 1 with the series id, nothing written.
    const feed2 = join(dataDir, "val", "events_s2_grid.jsonl.zst");
    const bytes2 = readFileSync(feed2);
    const outBroken = join(root, "out-broken");
    for (const spoil of [() => writeFileSync(feed2, "not a feed"), () => rmSync(feed2)]) {
      spoil();
      const r = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outBroken, "--index", indexPath, "--cache", cache1]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /^series s2: /);
      assert.equal(existsSync(outBroken), false);
    }
    writeFileSync(feed2, bytes2);

    // Index without current_maps exits 1 and writes nothing.
    const oldIndex = join(root, "old-index.json");
    writeFileSync(oldIndex, JSON.stringify({ schema_version: 3, teams: [{ team_id: "10", name: "Red" }] }));
    const outOldIdx = join(root, "out-old-idx");
    const rOldIdx = runCli(["--data", dataDir, "--meta-dir", metaDir, "--out", outOldIdx, "--index", oldIndex, "--cache", cache1]);
    assert.equal(rOldIdx.status, 1);
    assert.equal(existsSync(outOldIdx), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
