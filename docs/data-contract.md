# Data contract

> **Status: skeleton.** The details are agreed and filled in under [issue #3](https://github.com/edward321416-maker/valorant-scouting/issues/3).

This file describes the JSON files that the pipeline (`pipeline/`) hands to the web app (`web/`).
It lets both sides work at the same time: the app is built from example JSON that follows this contract,
and the pipeline fills in real numbers in the same format.

## Rules

- Snapshots live in `web/public/data/`. The app reads them as static files; it never reads GRID data.
- **Small aggregates only:** counts, rates, heatmap grids. No raw events, no per-event dumps, nothing that lets someone rebuild the GRID data.
- Each file stays well under 1 MB (the data guard blocks bigger files).
- A pull request that changes this file or a snapshot format should be looked at by both members (봉성현 and 김준영). This is a heads-up, not a merge condition.

## Conventions (to confirm in #3)

| Topic | Proposal |
|---|---|
| Encoding and naming | UTF-8 JSON, `snake_case` keys, file names in `kebab-case.json` |
| Versioning | every file has a top-level `schema_version` |
| IDs | GRID IDs are strings; keep them as strings |
| Times | ISO 8601 in UTC |
| Sample sizes | any number a coach may act on ships with its sample size (for example `n_games`) |
| Examples | every file has an example in `web/public/data/` that follows the schema |

## Files

| File | Written by | Used by | What it holds | Status |
|---|---|---|---|---|
| `index.json` | `pipeline/build_web_snapshots.mjs`, or `pipeline/build_team_index.mjs` from the committed team files | `web/` board, team pages and search | every team, its league category, headline numbers, map totals, last lineup, league maps and per-team `current_maps` (schema 4) | proposed, generated from GRID |
| `teams/<team_id>.json` | `pipeline/build_web_snapshots.mjs` | `web/` overview and map screens | one team: map pool, comps, plants, utility heatmaps and timing, repeated patterns | proposed, generated from GRID |

## Proposed files (schema_version 2, to agree in #3)

Written by `node pipeline/build_web_snapshots.mjs` from valid games only (`session_valid = True`).
The TypeScript types the app uses are in `web/src/types.ts`.

### `index.json`

- **Purpose:** the board (every league's teams by map), each team page's comparison with its league, and the search.
- **Size estimate:** one line per team, about 150 KB.
- **Schema 3** (2026-12-24, issue #27) adds `first_played`, `rounds`, `pistol`, `maps` and `lineup` (with `names`); the fields of
  schema 2 are unchanged.
- **Schema 4** (2026-12-27, issue #36) adds top-level `leagues` (each league's latest event and maps in play) and per-team `current_maps`;
  only additions, all schema 3 fields stay unchanged. The rules are in `pipeline/team_index.mjs`, shared by both scripts that write the file.

```json
{
  "schema_version": 4,
  "is_example": false,
  "generated_at": "2026-12-27T00:00:00Z",
  "categories": ["VCT Americas", "Masters Toronto", "Game Changers NA", "..."],
  "leagues": [
    {"category": "VCT Americas", "event": "VCT Americas - Stage 2 2025", "last_played": "2025-08-31",
     "maps": ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"]}
  ],
  "teams": [
    {"team_id": "<grid team id>", "name": "<team name>",
     "category": "VCT Americas", "leagues": ["VCT Americas", "Masters Toronto"],
     "n_games": 45, "n_wins": 23, "top_maps": ["lotus", "haven", "pearl"], "last_played": "2025-08-30",
     "first_played": "2025-01-18",
     "rounds": {"attack": {"played": 500, "won": 251}, "defense": {"played": 480, "won": 252}},
     "pistol": {"played": 90, "won": 47},
     "maps": [{"map": "lotus", "n_games": 11, "n_wins": 6, "rounds": {"played": 240, "won": 125}}],
     "lineup": {"date": "2025-08-31", "player_ids": ["<id>", "<id>", "<id>", "<id>", "<id>"],
                "names": ["<name>", "<name>", "<name>", "<name>", "<name>"], "n_games": 27},
     "current_maps": ["ascent", "bind", "corrode", "haven", "icebox", "lotus", "sunset"]}
  ]
}
```

The file has its head as before and then one team per line.

| Field | Type | Meaning |
|---|---|---|
| `leagues[]` | `{category, event, last_played, maps[]}` | one entry per category of `categories` that has a valid event, in the same order: the event with the latest valid game (`started_at`; ties pick the event name that sorts first), its `YYYY-MM-DD` date, and every lower-case map played there, sorted |
| `team_id`, `name`, `category`, `leagues`, `n_games`, `top_maps`, `last_played` | | as in the team file (`date_range.to` is `last_played`) |
| `n_wins` | integer | maps won: the sum of the team file's `maps[].n_wins` |
| `first_played` | string | the team file's `date_range.from` |
| `rounds.attack/defense.played/won`, `pistol.played/won` | integer | sums over the team file's maps |
| `maps[]` | `{map, n_games, n_wins, rounds{played, won}}` | per map, in the team file's order (most played first); `rounds` is attack and defense together |
| `lineup` | `{date, player_ids[], names[], n_games}` or null | the players of the team's last valid map (latest `started_at`, then `game_number`; valid games and players as in the team files: `session_valid`, not `inactive`), in the roster's order, and on how many of the team's maps exactly these players played together. Every player is in the team file's `maps[].players`. `names[i]` is the name of `player_ids[i]` in that last map (`rosters.csv` `player_name`), so a renamed player shows the current name |
| `current_maps` | string[] | lower-case sorted maps in play for the team: all maps of the event of its latest valid game (latest `started_at`, then numeric `game_number`), plus any map of its league's `leagues[].maps` that the team played in a valid game |

`pipeline/tests/team_index.test.mjs` checks that the committed `index.json` agrees with every committed team file and
says which command rebuilds it.

The league of a series comes from its `event` in `series.csv`: `VCT Americas`, `Masters Toronto`, or
`Game Changers <NA | Brazil | LATAM | EMEA | Asia-Pacific | Championship>` (Asia-Pacific = SEA, JPN, KR,
Oceania, Pacific). A team's `category` is the league where it played the most series; the two international
events (Masters Toronto, Game Changers Championship) count only for teams that played nothing else.

### `teams/<team_id>.json`

- **Purpose:** everything the overview and per-map screens show for one opponent.
- **Size estimate:** 20–530 KB per team (mostly heatmap cells); about 21 MB for all 160 teams.

| Field | Type | Meaning |
|---|---|---|
| `schema_version`, `is_example` | integer, boolean | format version; `true` only for simulated files |
| `team_id`, `name`, `other_names[]`, `category`, `leagues[]` | string | as in `index.json`; `other_names` from `teams.csv` |
| `n_games`, `n_series` | integer | valid games only |
| `date_range.from/to`, `patches[]` | string | period and patches covered |
| `maps[].map` | string | lowercase map name, as in `games.csv` |
| `maps[].n_games`, `n_wins` | integer | maps played and won |
| `maps[].rounds.attack/defense.played/won` | integer | rounds by side, rebuilt from `round-ended-freezetime` and `team-won-round` (matches the `games.csv` score in 1,980 of 1,983 games) |
| `maps[].pistol.played/won` | integer | rounds 1 and 13 |
| `maps[].comps[]` | `{agents[5], n_games, n_wins}` | up to six distinct lineups, most played first; agents ordered controller → initiator → duelist → sentinel |
| `maps[].plants` | `{n_attack_rounds, n_plants, sites{a,b,c}, plant_time_s{p25,median,p75}}` | where and when they plant; site = nearest A/B/C callout (valorant-api.com) to the planter; seconds after barriers drop |
| `maps[].players[]` | `{player_id, name, agents[{agent, n_games}]}` | who played what on this map |
| `maps[].utility[]` | see below | one row per player × agent × ability × side, with at least 5 casts |
| `maps[].setup_utility[]` | see below | schema 3: utility set up before the round, one row per player × agent × ability × side with at least 5 kept casts |
| `maps[].tendencies[]` | `{id, kind, side, text, n, of, n_games, of_games, player_name?, agent?}` | repeated patterns, `n` out of `of`, strongest first (12, plus the ones the cap cut that were seen in 3 or more games); rules below |

A `utility[]` row:

| Field | Type | Meaning |
|---|---|---|
| `player_id`, `player_name`, `agent`, `ability`, `slot`, `side` | string | who cast what, on which side; `ability` is the valorant-api.com display name for the agent and slot |
| `n_casts`, `n_rounds` | integer | casts, and rounds with at least one cast. Casts come from the ability supplement (`in_grid` true, quality not `gap_exceeded`), between barriers dropping and the round being won |
| `top_area` | string | the callout (valorant-api.com) nearest to the most casts |
| `grid.size`, `grid.cells[]` | integer, `[index, count][]` | sparse `size × size` row-major counts of the **caster's position** in minimap-ratio space `[0,1]` (transform in [grid-data.md](research/grid-data.md#positions-and-minimap-transform)); row 0 is the top of the minimap; empty cells are left out |
| `timing.bin_s`, `timing.counts[]` | integer | casts per time bin, seconds after barriers drop; 20 bins of 5 s cover 0–100 s |

A `setup_utility[]` row (schema 3). Set-up casts are the supplement's casts (same filters as `utility[]`) from the round's own start event (`round-started-freezetime`) to its barrier drop; which round a cast belongs to is decided by `locateCast()` in `pipeline/reminders/io.mjs` (a cast at or after the next round's start event belongs to the next round, also when the current round has no winner; a start event after the barrier drop counts as missing), and the kept casts by `keptSetupCasts()` in `pipeline/reminders/setup_rules.mjs`, from the set-up table below:

| Field | Type | Meaning |
|---|---|---|
| `player_id`, `player_name`, `agent`, `ability`, `slot`, `side` | string | as in `utility[]` |
| `n_casts` | integer | kept casts: only abilities in the set-up table; an ability a player can have out once only its last cast before the barrier drop in each round, one with two out at once all casts |
| `n_rounds` | integer | rounds with at least one kept cast |
| `of_rounds` | integer | rounds the player played that agent on that side, without rounds whose start event is missing (the script prints how many; 0 in the current data) |
| `top_area` | string | the first of `areas` |
| `areas[]` | `[callout, rounds][]` | up to 5 callouts nearest the caster, a place counted once per round, most rounds first |
| `grid` | as in `utility[]` | kept casts by caster position |

The set-up table (`SETUP_MAX_OUT` in `pipeline/reminders/setup_rules.mjs`, the only place it is defined): a set-up is utility that stays where it was put until the round starts. The number is how many of it a player can have out at once. Every other ability (guns such as Headhunter, dashes such as Lightspeed, throws such as Shock Bolt or Prowler that are gone when the round starts) is left out of the setup window; the timed windows and `utility[]` do not use the table. Astra's stars are left out of every window.

| Out at once | Rule | Abilities (normalized keys) |
|---|---|---|
| 1 | only the last cast of the round before the barrier drop counts: a repeat moves the one device | `turret`, `alarmbot`, `spycam`, `trademark`, `shear`, `chokehold`, `interceptor`, `toxic-screen`, `poison-cloud`, `gatecrash` |
| 2 | every cast counts, a place once per round | `trapwire`, `cyber-cage`, `nanoswarm`, `sonic-sensor`, `razorvine`, `crosscut` |

`build_web_snapshots.mjs` checks the table over all series before it writes anything, and stops with the names of the abilities when the data contradicts it. Rounds are counted per game, round and player; abilities with fewer than 200 rounds of data are not judged.

- **How many at once** (`setupTableProblems()`, casts after the barrier drop): an entry with 1 must not have two casts within 12 s in 10% or more of its rounds; an entry with 2 must have such a pair at least once. Not judged in the current data: `chokehold` (118 rounds), `crosscut` (139), `interceptor` (172).
- **Cast before the round** (`setupShareProblems()`, casts before and after the barrier drop): every table entry must be cast before the drop in at least a third of the rounds in which it is recorded (in the current data 37.7% for `poison-cloud` up to 97.6% for `trapwire` and `toxic-screen`), and no ability outside the table may reach a third, except `stars` (placed from anywhere, 92.3%) and `high-gear` (movement, 55.5%), which are named with their reason in `SETUP_SHARE_EXCEPTIONS`. The highest other ability is `headhunter` (a gun, 23.9%).

What the data cannot count as a set-up:

- Abilities recorded when they are triggered, not when they are placed: Vyse's Arc Rose (none of its 21,250 casts, in 13,662 rounds, is before the barrier drop; in a broadcast the recorded second is the moment the rose opens) and Chamber's Rendezvous (recorded when he teleports: 9.2% of its rounds before the drop; of 6,643 rounds with a Trademark set before the drop, 4,313 have a Rendezvous event only after it).
- Yoru's Fakeout can be sent at once or left as a marker, and the data does not say which.
- Astra's stars are placed from anywhere on the map, so the caster's spot says nothing; they are left out of every window.
- Barrier Mesh and Barrier Orb are round utility: their few casts before the drop (6.2% and 4.0% of their rounds) look like any other buy-phase cast.

Tendency rules:

| `kind` | `n` / `of` | Shown when |
|---|---|---|
| `utility` | rounds where the player cast the ability from the same callout in the same window (0–20, 20–40, 40–60, 60–100 s) / rounds they played that agent on that side | `of` ≥ 8, `n` ≥ 4, `n/of` ≥ 0.4 |
| `site` | plants on the most used site / all plants | ≥ 8 plants |
| `pistol` | attack-pistol plants on the most used site / attack-pistol plants | ≥ 3 plants |
| `comp` | games with the most played lineup / games on the map | ≥ 3 games |

Every pattern also has `n_games`, the games in which it happened at least once, and `of_games`, the games in which it could have: `utility` games with an eligible round of that player, agent and side; `site` and `pistol` games with such a plant; `comp` games on the map.
The first 12 patterns are the same as in schema 2, in the same order with the same ids. Patterns the cap cut that were seen in 3 or more games follow them, in the same order, with the next ids. The app shows patterns seen in fewer than 3 games after the others, under their own heading.

Open questions for #3: whether to count post-plant time separately, and the thresholds above.

## File template

Copy this block for each file.

### `<file-name>.json`

- **Purpose:** what screen or question it serves.
- **Produced by:** pipeline step or script.
- **Used by:** screen or component.
- **Size estimate:** rows and kilobytes.

```json
{
  "schema_version": 1
}
```

| Field | Type | Meaning |
|---|---|---|
| `schema_version` | integer | Version of this file's format |

## Change log

| Date | Change | PR |
|---|---|---|
| 2026-12-21 | Proposed `index.json` and `teams/<team_id>.json` (schema 2) | |
| 2026-12-23 | Team files schema 3: `maps[].setup_utility[]`, `tendencies[].n_games` / `of_games`, patterns beyond the 12 seen in 3 or more games. Only additions: readers of schema 2 are unaffected. `index.json` stays schema 2 | issue #16 |
| 2026-12-23 | Set-up table replaces the movement and single-device lists (Shear and Poison Cloud are single devices, Razorvine has two); `locateCast()` fix; inactive roster rows left out of lineups and players | issue #16 |
| 2026-12-23 | Rendezvous, Barrier Mesh and Barrier Orb leave the set-up table; second check on the share of rounds cast before the barrier drop | issue #16 |
| 2026-12-24 | `index.json` schema 3: `first_played`, `rounds`, `pistol`, `maps[]` and `lineup`, from the committed team files (`pipeline/build_team_index.mjs`) and two GRID tables. Only additions; team files unchanged | issue #27 |
| 2026-12-24 | `index.json` schema 3 also has `lineup.names`, the players' names in the last map; still schema 3 (the field is optional for readers) | issue #27 |
| 2026-12-27 | `index.json` schema 4: top-level `leagues[]` (latest event and maps in play per league) and per-team `current_maps`. Only additions; team files unchanged | issue #36 |

## Announced map pools in match_prep.json

The latest complete veto in the stage before the cutoff supplies the pool and its
`source_series_id`. If none exists, the target league, season and stage may match
a published seven-map pool. Use the target series league when available, otherwise
the only league in `as_of.scope.leagues`. An ambiguous or missing league gives no
match. The cutoff must fall on a later UTC day than publication.

For this fallback, `pool.status` is `"known"`, `pool.source_series_id` is null and
`pool.announced` contains exactly `url` (HTTPS) and `published` (YYYY-MM-DD).
The seven distinct lowercase names in `pool.maps` match the evaluated maps.
The optional field is absent on observed and unknown pools. It contributes no
veto counts. Counts on each map still use that team's observed vetoes, including
partial records that have all bans.

For VCT Americas 2025 Stage 2, the [VCT EMEA Stage 2 primer](https://valorantesports.com/en-GB/news/vct-emea-stage-2-2025-primer-format-and-key-dates)
was published on 26 June 2025. The first public Americas veto (2843068) confirms
the same seven maps.
