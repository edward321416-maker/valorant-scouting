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
| _TBD_ | `pipeline/` | `web/` | _TBD_ | not defined |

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
