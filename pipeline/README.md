# pipeline/

Python code that turns the GRID hackathon data into small aggregate results for the app.
Data analysis and insights. IDE: PyCharm.

## Where the data comes from

The GRID data is **not** in this repository and must never be committed (see the [data rule in AGENTS.md](../AGENTS.md)).
Code here reads it from the folder named by the `STL_DATA_DIR` environment variable.
If the variable is not set, the default is `../stl-hackathon-2026-grid-starter`, the data repository cloned next to this one:

```
cloud9/
├── stl-hackathon-2026-grid-starter/   ← data (never committed)
└── valorant-scouting/                 ← this repository
```

[`config.py`](config.py) resolves that path, so scripts never hard-code it:

```python
from config import data_dir

feed = data_dir() / "val" / "events_2748743_grid.jsonl.zst"
```

Check that your setup works: `python pipeline/config.py` prints the data folder it found, or says what is wrong.
A relative `STL_DATA_DIR` is resolved against the repository root.

## Where results go

| What | Where | Committed? |
|---|---|---|
| Intermediate or large output, caches | `pipeline/out/`, `pipeline/cache/` (ignored by git) | No |
| Small aggregates the app shows (counts, rates, heatmap grids) | `web/public/data/`, in the format of [docs/data-contract.md](../docs/data-contract.md) | Yes |

Never write raw or decompressed GRID data, CSV or Parquet extracts, or databases anywhere in this repository.
The data guard (git hooks and the `data-guard` check on every pull request) blocks them.

## Scripts

| Script | What it does |
|---|---|
| `build_web_snapshots.mjs` | Builds the app's snapshots (`web/public/data/`) for every team: map pool, side and pistol rounds, comps, plant sites and times, utility heatmaps and timing, repeated patterns. Node 24+ (`node pipeline/build_web_snapshots.mjs`, about 2 minutes on 14 workers). Caches per-series results in `pipeline/cache/series/` (ignored); `--fresh` re-reads every feed. `--meta-dir <folder with maps.json, agents.json>` (or `VALORANT_API_DIR`) reads saved valorant-api.com data instead of fetching it. Also writes the utility set up before the round (`setup_utility`) and the games behind each pattern; the counting is in `snapshot_patterns.mjs` (tests in `tests/snapshot_patterns.test.mjs`). Written in Node because Python 3.14 was not installed on the web machine; port it to Python if that suits the pipeline better. |
| `match_cutoff.mjs` | Builds an as-of view of the data: only the matches of the chosen leagues and season that ended before the target series started, plus `asof.json`. `node pipeline/match_cutoff.mjs --target-series <id> --league "VCT Americas" --season 2025 --out D:/Temp/c9-asof-views/<id>`. Writes the view (hard links and recomputed CSVs) to `--out`, which must be outside this repository. The two teams of the target series always have a `teams.csv` row; a team with no earlier match in scope gets its id and name only, 0 series and no dates. |
| `build_match_prep.mjs` | Runs the map rule (`match_prep.mjs`) on an as-of view. `STL_DATA_DIR=<as-of view> node pipeline/build_match_prep.mjs --us <team> --them <team> --stage "Stage 2" --out <dir>` (or `--full-data <full data folder>` instead of `--them`/`--stage`). Writes `match_prep.json`, and with `--full-data` a separate `match_outcome.json`, to `--out`; refuses `web/public/data/`. |
| `build_reminder_candidates.mjs` | Builds the player reminder candidates from an as-of view. `node pipeline/build_reminder_candidates.mjs --data <as-of view> --out <dir> --meta-dir <folder with maps.json, agents.json> --job <them>=reminder_candidates.json --job <us>=own_habits.json [--outcome-data <full data folder> --outcome-team <them>]`. Writes one file per `--job` (and `reminder_outcome.json` with `--outcome-team`) to `--out`; caches per series in `pipeline/cache/reminders/` (ignored). |
| `build_match_scenes.mjs` | Where each habit's evidence rounds are in a recording of their match, for the match-prep page. `node pipeline/build_match_scenes.mjs --data <as-of view> --candidates <match folder>/reminder_candidates.json --meta-dir <folder with maps.json, agents.json> --out <match folder>`. Writes `match_scenes.json`: per series its maps (game number, map, number of rounds, `t` of round 1) and per habit id its scenes in the order of the evidence table (series, game, round, `t`), where `t` is the seconds since the barrier drop of round 1 on the series' first map, taken at the very cast that counted as evidence (same ability, slot, area and window), or at the barrier drop for a habit before the round. No absolute times, positions or other players. Refuses any `--out` inside this repository: the seconds come from GRID event times. |
| `build_match_starts.mjs` | Was the habit player alone, or was the team there, for the match-prep page. `node pipeline/build_match_starts.mjs --data <as-of view> --candidates <match folder>/reminder_candidates.json --meta-dir <folder with maps.json, agents.json> --out <match folder>`. Writes `match_starts.json`: per habit id, in the order of the evidence table, one entry per evidence round (series, game, round) with `mates`, where the player's four teammates stood when the barriers dropped (minimap [u, v], 3 decimals, from the `round-ended-freezetime` game state); `near`, how many of them stood nearest a callout with the habit area's letter (null for an area without A, B or C); and for attack habits `spike`, the site of the round's first completed plant (`"?"` without a position, null without a plant). A plant counts until the next round starts, so a plant after the round was already won (the defenders all dead) counts too: 4 of the 74 attack rounds with a plant in the Cloud9 vs NRG match (2843069). A round without all four positions gives no entry; the script prints every gap it counted. Reads only the series named in the evidence, with its own reader (no cache). Refuses any `--out` inside this repository: the positions come from GRID events. |
| `backtest_map_signals.mjs` | Walk-forward check of simple map and veto signals over VCT Americas 2025. `node pipeline/backtest_map_signals.mjs > <file>`. Prints counts and rates as JSON on stdout; writes nothing. |
| `backtest_match_prep.mjs` | Walk-forward check of the app's own map rule (`buildMatchPrep`) over VCT Americas 2025: each team of every series once as "us", with only the series that ended before it. Own picks by class and by page group, opponent ban habits, and how many maps each class gets. `node pipeline/backtest_match_prep.mjs [--out D:/Temp/backtest_match_prep.json]`. Prints counts, rates and 95% Wilson intervals as JSON (also to `--out`, never `web/public/data/`); about 35 seconds. |
| `reminders/backtest_setups.mjs` | Walk-forward check of the reminder candidates: was each repeated setup seen again in the next match? `node pipeline/reminders/backtest_setups.mjs --data <full data folder> --out <dir> --meta-dir <folder with maps.json> [--cache <dir>] [--target <series> --team <team>]`. Writes `setup-counts.json` and `backtest-grid.json` (and, with `--target`, the candidates and the outcome of that match in separate files) to `--out`; caches per series in `--cache`. |

The `.mjs` scripts need Node 24 or newer (built-in zstd and `node:test`) and no packages. Run their tests with `node --test "pipeline/tests/*.test.mjs" "pipeline/reminders/*.test.mjs"` (also part of `npm test` in `web/`). Point `--out` at a folder outside the repository (for example under `D:/Temp`) or at the ignored `pipeline/out/`.

## Notes

- Python 3.14 or newer reads `.zst` files with `compression.zstd`. On older versions use `zstandard`.
- Read the feeds as a stream; do not decompress them to disk (a single match can reach about 1 GB uncompressed).
- The older one-off probe scripts live in [`scripts/`](../scripts).
