# GRID starter dataset (VALORANT)

Technical reference for the official hackathon dataset in `stl-hackathon-2026-grid-starter`.
**Never commit, copy or publish the dataset or extracts derived from it** — see
[AGENTS.md](../../AGENTS.md#1-the-data-rule-read-this-first). All schema examples below are
schematic placeholders; counts are dataset-wide aggregates only. For official field definitions,
see the [GRID API documentation](https://docs.grid.gg/public/documentation).

## Repository layout

Load the data folder through the `STL_DATA_DIR` environment variable (`pipeline/config.py`).
The VALORANT portion is organized in three layers:

```text
<STL_DATA_DIR>/
├── meta/                                  6 CSV index tables (~5.3 MB total)
├── val/
│   ├── series.csv                         VALORANT series index (857 rows)
│   └── events_<series_id>_grid.jsonl.zst  857 compressed event feeds (~816 MB)
└── val-ability-supplements/
    └── <series_id>.jsonl.zst              856 compressed ability supplements (~164 MB)
```

| Layer | Contents | Typical use |
|---|---|---|
| Index tables (CSV) | Tournaments, teams, players, agents, games and rosters | Filtering matches and resolving IDs without opening feeds |
| Event feeds | Match events (kills, abilities, rounds, plants, items) with attached state | Round flow, side, economy, 2D player positions and outcomes |
| Ability supplements | 3D caster position, aim vector and velocity at each ability cast | Higher-precision cast location and aim analysis |

## Coverage

- **Series:** 857 VALORANT matches (BO1/BO3/BO5). 856 have ability supplements; one series has no supplement file.
- **Games (maps):** 2,081 total; **1,983 valid** (`session_valid = True`). Always filter to valid games when aggregating results.
- **Rounds:** roughly 40,000 rounds across valid games (represented as `segments` in the feed).
- **Period and patches:** 2025–2026 seasons, patches `10.00` (2025-01) through `13.05` (2026-09). All timestamps are UTC.

Valid VALORANT games by competition group:

| Competition group | Valid games | Notes |
|---|---:|---|
| VCT Americas 2025 | 265 | Includes 45 Cloud9 VCT games (Kickoff, Stage 1 and Stage 2) |
| Masters Toronto 2025 | 57 | International 2025 event |
| Game Changers NA 2025 | 268 | Regional 2025 season |
| Game Changers NA 2026 | 176 | Includes 21 Cloud9 GC games (Stage 2, patches `12.11`–`13.05`) |
| Other regional Game Changers | 1,217 | Non-NA Game Changers competitions |
| **Total** | **1,983** | **2026 VCT main league is not in the dataset** |

Cloud9 acquired the Ghost Gaming GC roster in July 2026, so individual players on the 2026
Cloud9 GC roster have additional 2025–2026 games under their prior team ID in the same dataset.

## Index tables (CSV)

Every CSV table includes a `title` column (`val` or `lol`). IDs are unique only within a `title`,
so always join on `(title, id)`. Row counts below are for `title = val` only.

| File | One row represents | Rows | Key columns |
|---|---|---:|---|
| `val/series.csv` | Series | 857 | `series_id`, `event`, `stage`, `scheduled_start`, `teams`, `file`, `ability_supplement` |
| `meta/tournaments.csv` | Tournament stage | 63 | `tournament_id`, `tournament_name`, `event`, `stage`, `series_count`, date range |
| `meta/teams.csv` | Team | 160 | `team_id`, `name`, `other_names`, `series_count`, `events`, date range |
| `meta/players.csv` | Player | 820 | `player_id`, `name` (in-game handle only), `other_names`, `latest_team_id`, `team_ids` |
| `meta/characters.csv` | Agent | 29 | `character_id`, `name` (lowercase), `games_played` |
| `meta/games.csv` | Map (game) | 2,081 | `series_id`, `game_id`, `game_number`, `map` (lowercase), `patch`, `started_at`, `finished`, `winner_team_id`, team scores/sides, `session`, `session_valid` |
| `meta/rosters.csv` | Player in one game | 20,878 | `game_id`, `team_id`, `side`, `player_id`, `player_name`, `character_id`, `character_name`, `participation_status` |

`meta/players.csv` contains in-game handles only (no real names or account credentials).

## Event feeds

### Streaming and envelope format

The feeds are Zstandard-compressed JSON Lines. Decompression expands them 50–150× (~160 GB
total, up to ~1 GB for a single series), so **stream line by line** using Python 3.14's
`compression.zstd` module and never decompress feeds into this repository.

Each line is one **envelope** bundling events that occurred at the same timestamp:

```text
envelope: id, correlationId, occurredAt (UTC, ms), seriesId, sequenceNumber, events[]
event:    id, type, actor, action, target, seriesState, seriesStateDelta, includesFullState
```

- `type` follows `{actor-type}-{action}-{target-type}` (for example, `player-used-ability`, `team-won-round`).
- A `!` prefix on `action` cancels an earlier event (for example, `series-!started-game` cancels a map start after a technical remake). Replay or aggregation logic must handle cancellations.

### Event types (dataset totals)

Across all 857 VALORANT series there are roughly 3.49 million events across 75 types (including `!` cancellations):

| Group | Main event types (dataset total) | Notes |
|---|---|---|
| Abilities | `player-used-ability` (1,409,503) | Caster, ability and 2D position; 3D/aim is in supplements |
| Combat | `player-damaged-player` (1,145,430), `player-killed-player` (298,700), team/self damage, revives | Attacker, victim, damage and positions |
| Round flow | `game-started-round` (43,032), `round-started/ended-freezetime`, `team-won-round` (42,800), `game-ended-round` | Round boundaries, winner and win type |
| Spike | `player-completed-plantBomb` (29,117), begin/stop/checkpoint/complete defuse (8,503), `explodeBomb` (3,701) | Plant, defuse and detonation timestamps and positions |
| Items | `player-pickedUp-item` (86,848), `player-dropped-item` (43,343) | No `purchased-item` event; infer buys from `inventory` and `money` across freezetime |
| Ultimate orbs | `player-completed-captureUltimateOrb` (25,436) | Orb capture timing |
| Clock | `game-set-gameClock` (120,784), `game-started/stopped-gameClock` | Elapsed round-clock sync |
| Game / series | `series-started-game` (2,168), `series-ended-game`, `team-won-game`, `team-won-series`, tournament series events | Map and match boundaries |
| Map veto | `team-banned-map` (347), `team-picked-map` (193), `series-picked-map` (87) | Present in **only 90 series** |
| Timeouts | `freezetime-started/ended-timeout` (2,631) | Tactical timeout boundaries |
| Feed lifecycle | `grid-started/ended-feed`, `grid-validated/invalidated-series`, `player-left/rejoined-series` | Feed start/end and validity |
| Cancellations (`!`) | `player-!used-ability` (5,840), `player-!damaged-player` (4,450), `player-!killed-player` (1,179), `game-!started-round` (443) | Rollback of earlier events |

### Attached state (`seriesState`)

Every event carries the state immediately after the event:

| Field value | When emitted | How to read |
|---|---|---|
| `includesFullState: true` | Series, game, round and freezetime start/end; spike plant | Complete snapshot. The last full state gives the final box score. |
| `includesFullState: false` | Most gameplay events (kills, damage, abilities, pickups) | Partial update containing touched subtrees only. Omitted fields mean unchanged, not deleted; merge by ID onto the latest full state. |

Schematic state hierarchy (main fields):

```text
series: id, format, started, finished, valid, forfeited, startedAt, duration
├── teams[]                                 series-level team totals (score, won, kills, deaths, headshots ...)
└── games[]                                 one entry per map in the series
    ├── id, map{ name, bounds{ min{x,y}, max{x,y} } }   coordinate bounds in cm
    ├── clock{ currentSeconds, ticking }, started, finished, paused, startedAt, duration
    ├── teams[]
    │   ├── id, name, side (attacker|defender), score, won
    │   ├── money, loadoutValue, netWorth, kills, deaths, headshots, damageDealt/Taken
    │   ├── objectives[]                    plantBomb, defuseBomb, explodeBomb, captureUltimateOrb counts
    │   └── players[]                       all 10 players
    │       ├── id, name, character{ id, name }, participationStatus
    │       ├── alive, currentHealth, maxHealth, currentArmor
    │       ├── position{ x, y }            2D position in cm
    │       ├── money, loadoutValue, netWorth, ultimatePoints
    │       ├── inventory.items[]           weapons, armor, spike (name, equipped, stashed, quantity)
    │       ├── abilities[]                 id, name, charges, ready
    │       └── kills, deaths, killAssistsGiven, headshots, firstKill, damageDealt/Taken
    └── segments[]                          rounds (type: round, sequenceNumber: 1, 2, ...)
        ├── teams[]: side, won, winType (opponentEliminated|bombDefused|bombExploded ...), round stats
        │   └── players[]: alive, round kills/deaths/damage
        └── segments[]                      nested buy phase (type: freezetime)
```

Schematic `actor` / `target` payload for `player-used-ability`:

```text
actor  (type: player)   id: "<player_id>", state{ name, teamId, side, game{ position{x,y}, abilities[], money, loadoutValue } }
target (type: ability)  id: "<ability_id>", state{ name, charges, ready }
```

## Ability supplements

Each line in `val-ability-supplements/<series_id>.jsonl.zst` records one ability cast (roughly
1.517 million rows total):

| Field | Meaning |
|---|---|
| `series_id`, `game_id`, `player_id` | GRID string IDs |
| `grid_event_id` | Links to `events[].id` of the matching `player-used-ability` event |
| `in_grid` | Whether the cast appears in the GRID feed (`false` is mostly buy-phase or between-round signature casts) |
| `occurred_at` | Cast timestamp (matches envelope `occurredAt`) |
| `ability`, `slot` | Ability ID and slot (`ABILITY_1`, `ABILITY_2`, `GRENADE`, `ULTIMATE`) |
| `charges_consumed` | Number of charges spent |
| `frame_before`, `frame_after` | Movement samples bracketing the cast: `offset_ms`, `position{x,y,z}`, `view{x,y,z}` (unit aim vector), `velocity` |
| `interpolated` | Interpolated `position`, `view`, `velocity` and interpolation `weight` at cast time |
| `quality` | Interpolation quality flag (see below) |

Quality distribution across all supplement rows:

| Quality | Meaning | Rows | Share |
|---|---|---:|---:|
| `ok` | Both bracketing frames within 0.5 s (1.2 s for 1 Hz feeds) | 1,498,686 | 98.8% |
| `gap_exceeded` | One frame is too far away (often cast right before death); do not use `interpolated` | 17,853 | 1.2% |
| `missing_after` | No following frame; extrapolated from `frame_before` | 294 | <0.1% |

VCT Americas 2025 is sampled at 1 Hz (producing ~7% `gap_exceeded`), whereas other leagues in
the dataset are sampled at 5 Hz (0.2–0.3% `gap_exceeded`).

## Positions and minimap transform

| Source | Dimensions | Frequency | Notes |
|---|---|---|---|
| Event `seriesState` | 2D (`x`, `y`) | Snapshot of all 10 players on each player event | GRID position values; may lag true server time by a few meters |
| Ability supplements | 3D (`x`, `y`, `z`) + aim + velocity | Ability cast moments only | Interpolated from 5 Hz samples (1 Hz in VCT Americas 2025) |

- Units are centimeters (`cm`). There is no continuous frame-by-frame trajectory stream.
- **No landing or placement coordinates:** GRID records only where and which way the caster stood at cast time, not where a projectile landed or where a trap/turret was placed.
- **Minimap transform:** using the per-map parameters (`xMultiplier`, `yMultiplier`, `xScalarToAdd`, `yScalarToAdd`) from [valorant-api.com](data-sources.md#game-metadata) (matching Riot's Public Content Catalog), convert world coordinates to `[0, 1]` minimap ratios:

```text
imageX = world.y * xMultiplier + xScalarToAdd
imageY = world.x * yMultiplier + yScalarToAdd
```

Note that `world.x` and `world.y` are swapped. Multiply the `[0, 1]` ratio by the minimap pixel
dimensions.

## Joining IDs across layers

All GRID IDs are strings. Display names change over time (for both teams and players), so
**always join by ID**, never by name. Map and agent names are lowercase.

```text
series.csv.series_id     ──▶ feed & supplement filenames ──▶ envelope.seriesId
games.csv.game_id        ──▶ seriesState.games[].id      ──▶ supplement.game_id
rosters.csv.player_id    ──▶ ...players[].id             ──▶ supplement.player_id
supplement.grid_event_id ──▶ events[].id (player-used-ability)
supplement.occurred_at   ──▶ envelope.occurredAt
```

## Known caveats

- **Invalid series and games:** 58 series across both titles have `valid: false` (40 in VALORANT). Filter games with `session_valid = True`.
- **Completed maps stay in `seriesState.games[]`:** when reading live positions from `seriesState`, select only the currently active map (`finished: false`), or positions from an earlier map will be misread.
- **Technical remakes:** aborted maps remain in the feed and are rolled back with `series-!started-game`; the restarted map gets a new `game_id`.
- **Multi-session files:** 3 files contain two sessions recorded days apart, where `sequenceNumber` resets to 1.
- **Incomplete series endings:** some games or `team-won-series` events are missing; compute match outcomes from game-level states rather than relying solely on series-end events.
- **Missing supplements:** maps missing from GRID or merged into an earlier game have no supplement rows, and one VALORANT series has no supplement file at all.
- **Missing ability events:** GRID does not emit `player-used-ability` for certain abilities (for example, Phoenix's ultimate); those casts can only be inferred at round-state granularity.
