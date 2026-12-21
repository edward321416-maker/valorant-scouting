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
| `index.json` | `pipeline/` | `web/` team picker | the teams that have a report | proposed (example in `web/public/data/`) |
| `teams/<team_id>.json` | `pipeline/` | `web/` overview and map screens | one team: map pool, comps, plants, utility heatmaps and timing, repeated patterns | proposed (example in `web/public/data/teams/`) |

## Proposed files (draft from the web side, to agree in #3)

The TypeScript types the app uses are in `web/src/types.ts`. `web/scripts/make-example-data.mjs`
writes simulated examples in this format; no GRID data is involved.

### `index.json`

- **Purpose:** fills the opponent picker.
- **Size estimate:** one row per team, under 20 KB.

```json
{
  "schema_version": 1,
  "is_example": false,
  "generated_at": "2026-12-21T00:00:00Z",
  "teams": [{ "team_id": "<grid team id>", "name": "<team name>", "n_games": 26, "last_played": "2026-09-20" }]
}
```

### `teams/<team_id>.json`

- **Purpose:** everything the overview and per-map screens show for one opponent.
- **Size estimate:** 150–300 KB per team (mostly heatmap grids).

| Field | Type | Meaning |
|---|---|---|
| `schema_version`, `is_example` | integer, boolean | format version; `true` only for simulated files |
| `team_id`, `name`, `n_games`, `n_series` | | valid games only (`session_valid = True`) |
| `date_range.from/to`, `patches[]` | string | period and patches covered |
| `maps[].map` | string | lowercase map name, as in `games.csv` |
| `maps[].n_games`, `n_wins` | integer | maps played and won |
| `maps[].rounds.attack/defense.played/won` | integer | regulation and overtime rounds by side |
| `maps[].pistol.played/won` | integer | rounds 1 and 13 |
| `maps[].comps[]` | `{agents[5], n_games, n_wins}` | each distinct five-agent lineup, most played first |
| `maps[].plants` | `{n_attack_rounds, n_plants, sites{a,b,c}, plant_time_s{p25,median,p75}}` | where and when they plant; times in seconds after barriers drop |
| `maps[].players[]` | `{player_id, name, agents[{agent, n_games}]}` | who played what on this map |
| `maps[].utility[]` | see below | one row per player × agent × ability × side |
| `maps[].tendencies[]` | `{id, kind, side, text, n, of, player_name?, agent?}` | repeated patterns: `n` times out of `of` eligible rounds or games |

A `utility[]` row:

| Field | Type | Meaning |
|---|---|---|
| `player_id`, `player_name`, `agent`, `ability`, `side` | string | who cast what, on which side |
| `n_casts`, `n_rounds` | integer | casts, and rounds with at least one cast |
| `top_area` | string | callout (valorant-api.com) nearest the densest cell |
| `grid.size`, `grid.counts[]` | integer | `size × size` row-major counts of the **caster's position** in minimap-ratio space `[0,1]` (transform in [grid-data.md](research/grid-data.md#positions-and-minimap-transform)); row 0 is the top of the minimap |
| `timing.bin_s`, `timing.counts[]` | integer | casts per time bin, seconds after barriers drop; 20 bins of 5 s cover 0–100 s |

Open questions for #3: the ability set per agent, whether to count post-plant time separately,
and the eligibility rule for each tendency `kind`.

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
| | | |
