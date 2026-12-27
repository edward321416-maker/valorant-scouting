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
| `build_web_snapshots.mjs` | Builds the app's snapshots (`web/public/data/`) for every team: map pool, side and pistol rounds, comps, plant sites and times, utility heatmaps and timing, repeated patterns. Node 24+ (`node pipeline/build_web_snapshots.mjs`, about 2 minutes on 14 workers). Caches per-series results in `pipeline/cache/series/` (ignored); `--fresh` re-reads every feed. `--meta-dir <folder with maps.json, agents.json>` (or `VALORANT_API_DIR`) reads saved valorant-api.com data instead of fetching it. Names places by the nearest callout point. Also writes the utility set up before the round (`setup_utility`) and the games behind each pattern; the counting is in `snapshot_patterns.mjs` (tests in `tests/snapshot_patterns.test.mjs`). Written in Node because Python 3.14 was not installed on the web machine; port it to Python if that suits the pipeline better. |
| `build_team_index.mjs` | Writes `web/public/data/index.json` (schema 4) from the committed team files and `meta/games.csv`, `meta/rosters.csv` and `val/series.csv` of the GRID data, without reading the feeds: `node pipeline/build_team_index.mjs` (STL_DATA_DIR as above). Never writes the team files. The rules (map totals, the last lineup, league maps and per-team `current_maps`, the order) are in `team_index.mjs`, which `build_web_snapshots.mjs` uses too; tests in `tests/team_index.test.mjs`, one of which checks the committed index against every committed team file. |
| `build_opponents.mjs` | Everything match prep needs, in one command: the team's latest match against every opponent of a league and season, each built from the data known before it, then the list. `node pipeline/build_opponents.mjs --us 79 --league "VCT Americas" --season 2025 --data <full data folder> --meta-dir <folder with maps.json, agents.json> --out <matches folder> --views <as-of views folder> [--only <series>,<series>] [--jobs 3]`. Per match it runs `match_cutoff.mjs`, `build_match_prep.mjs`, `build_reminder_candidates.mjs` (the opponent with the outcome, and Cloud9 as `own_habits.json`), `build_match_scenes.mjs`, `build_match_starts.mjs` and `build_match_path.mjs`, a few matches at a time, into `<out>/<series>.building`, moved to `<out>/<series>` when every step worked. One line per match with its time; each match's output in `<views>/<series>.log`. If a match fails the exit code is 1 and `matches.json` stays as it was. Refuses `--out` or `--views` inside this repository or the data folder. All nine Cloud9 opponents of VCT Americas 2025 take about 70 seconds with a warm cache. |
| `build_match_list.mjs` | Writes `matches.json` from the match folders (also the last step of `build_opponents.mjs`): newest first, only what the app uses (series, both teams with id, name and maps before the match, cutoff, league, season, stage, the match's maps, number of habits) and, with `--views`, when and in which stage the opponent last played before the match. `node pipeline/build_match_list.mjs --dir <matches folder> [--views <as-of views folder>]`. |
| `build_map_art.py` | Optional: 960x540 webp copies of the game's map pictures for the match-prep cards, into `<matches folder>/art/` (Riot's art, never in the repository). `python pipeline/build_map_art.py --meta-dir <folder with maps.json> --out <matches folder> [--from <folder of <map>.png>]`; without `--from` it downloads each `splash` named in maps.json from valorant-api.com. Needs Pillow. |
| `build_map_areas.py` | Cuts the floor of Riot's minimaps into the named areas of each map and writes `web/public/models/areas.json`, from which the habit scripts take the name of a place. `python pipeline/build_map_areas.py --meta-dir <folder with maps.json> [--from <folder of <map>.png>] [--check <folder>]`; without `--from` it downloads each minimap named in maps.json from valorant-api.com. The middles of the areas, and borders where there is no doorway, are placed by hand in `map_areas.json`: after a change look at the pictures `--check` writes (Riot's art, never in the repository). Needs Pillow, NumPy and SciPy. No GRID data. |
| `match_cutoff.mjs` | Builds an as-of view of the data: only the matches of the chosen leagues and season that ended before the target series started, plus `asof.json`. `node pipeline/match_cutoff.mjs --target-series <id> --league "VCT Americas" --season 2025 --out D:/Temp/c9-asof-views/<id>`. Writes the view (hard links and recomputed CSVs) to `--out`, which must be outside this repository. The two teams of the target series always have a `teams.csv` row; a team with no earlier match in scope gets its id and name only, 0 series and no dates. |
| `build_match_prep.mjs` | Runs the map rule (`match_prep.mjs`) on an as-of view. `STL_DATA_DIR=<as-of view> node pipeline/build_match_prep.mjs --us <team> --them <team> --stage "Stage 2" --out <dir>` (or `--full-data <full data folder>` instead of `--them`/`--stage`). Writes `match_prep.json`, and with `--full-data` a separate `match_outcome.json`, to `--out`; refuses `web/public/data/`. |
| `build_reminder_candidates.mjs` | Builds the player reminder candidates from an as-of view (loads series via `reminders/load.mjs`, builds shared history and rows via `reminders/candidates.mjs`). The habit uses the named area of the caster's position. Each evidence round keeps its first qualifying cast position. The pin is the position with the most others within 2 m, including itself. An evidence row of a game the player played for another team (a transfer) names that team (`team: {id, name}`); rows of the scouted team have no such field. `node pipeline/build_reminder_candidates.mjs --data <as-of view> --out <dir> --meta-dir <folder with maps.json, agents.json> --job <them>=reminder_candidates.json --job <us>=own_habits.json [--outcome-data <full data folder> --outcome-team <them>]`. Writes one file per `--job` (and `reminder_outcome.json` with `--outcome-team`) to `--out`; caches per series in `pipeline/cache/reminders/` (ignored). |
| `build_match_scenes.mjs` | Where each habit's evidence rounds are in a recording of their match, for the match-prep page. Timed scenes use the first qualifying cast in the habit's named area. `node pipeline/build_match_scenes.mjs --data <as-of view> --candidates <match folder>/reminder_candidates.json --meta-dir <folder with maps.json, agents.json> --out <match folder>`. Writes `match_scenes.json`: per series its maps (game number, map, number of rounds, `t` of round 1) and per habit id its scenes in the order of the evidence table (series, game, round, `t`), where `t` is the seconds since the barrier drop of round 1 on the series' first map, taken at the very cast that counted as evidence (same ability, slot, area and window), or at the barrier drop for a habit before the round. No absolute times, positions or other players. Refuses any `--out` inside this repository: the seconds come from GRID event times. |
| `build_match_starts.mjs` | Was the habit player alone, or was the team there, for the match-prep page. `node pipeline/build_match_starts.mjs --data <as-of view> --candidates <match folder>/reminder_candidates.json --meta-dir <folder with maps.json, agents.json> --out <match folder>`. Writes `match_starts.json`: per habit id, in the order of the evidence table, one entry per evidence round (series, game, round) with `mates`, where the player's four teammates stood when the barriers dropped (minimap [u, v], 3 decimals, from the `round-ended-freezetime` game state); `near`, how many of them stood in an area with the habit area's letter (null for an area without A, B or C); and for attack habits `spike`, the site of the round's first completed plant (`"?"` without a position, null without a plant). A plant counts until the next round starts, so a plant after the round was already won (the defenders all dead) counts too. A round without all four positions gives no entry; the script prints every gap it counted. Reads only the series named in the evidence, with its own reader (no cache). Refuses any `--out` inside this repository: the positions come from GRID events. |
| `build_match_path.mjs` | Per map, the five agents the opponent played last, the habits worth showing and their order, and where the other four stood (`path/five.mjs`, `path/habits.mjs`, `path/crowd.mjs`, `path/match_path.mjs`). `node pipeline/build_match_path.mjs --full-data <full data folder> --match <match folder> --out <folder>`. Writes only `<out>/match_path.json` and refuses any `--out` inside this repository. Reads `meta/games.csv` and `meta/rosters.csv` from `--full-data` so international events count toward the latest line-up; `five.mjs` drops every game that did not start before the cutoff. |
| `build_team_paths.mjs` | Writes `<out>/paths/<team id>.json` for every team in `index.json` except Cloud9 (79) and Cloud9 GC (3429), over all matches in the data: latest lineup, per-map fives for `current_maps`, usable and chosen habits, teammate crowd summaries by named area and video scene timestamps (`path/team_path.mjs`, `path/feeds.mjs`). `node pipeline/build_team_paths.mjs --data <full data folder> --meta-dir <folder with maps.json, agents.json> --out <matches folder> [--team <id>[,<id>]] [--index <index.json>] [--cache <folder>] [--jobs 6]`. Reads the history once and each needed feed once in worker threads; writes only after everything is computed and removes stale `<digits>.json` files on a full run. Refuses `--out` inside this repository or the data folder. |
| `backtest_map_signals.mjs` | Walk-forward check of simple map and veto signals over VCT Americas 2025. `node pipeline/backtest_map_signals.mjs > <file>`. Prints counts and rates as JSON on stdout; writes nothing. |
| `backtest_match_prep.mjs` | Walk-forward check of the app's own map rule (`buildMatchPrep`) over VCT Americas 2025: each team of every series once as "us", with only the series that ended before it. Own picks by class and by page group, opponent ban habits, and how many maps each class gets. `node pipeline/backtest_match_prep.mjs [--out D:/Temp/backtest_match_prep.json]`. Prints counts, rates and 95% Wilson intervals as JSON (also to `--out`, never `web/public/data/`); about 35 seconds. |
| `reminders/backtest_setups.mjs` | Walk-forward check of the reminder candidates: was each repeated setup seen again in the next match? `node pipeline/reminders/backtest_setups.mjs --data <full data folder> --out <dir> --meta-dir <folder with maps.json, agents.json> [--cache <dir>] [--target <series> --team <team>]`. Writes `setup-counts.json` and `backtest-grid.json` (and, with `--target`, the candidates and the outcome of that match in separate files) to `--out`; uses the named area grid and caches the resulting counts per series in `--cache`. |

The `.mjs` scripts need Node 24 or newer (built-in zstd and `node:test`) and no packages. Run their tests with `node --test "pipeline/tests/*.test.mjs" "pipeline/reminders/*.test.mjs" "pipeline/path/*.test.mjs"` (also part of `npm test` in `web/`). Point `--out` at a folder outside the repository (for example under `D:/Temp`) or at the ignored `pipeline/out/`.

## Notes

- Python 3.14 or newer reads `.zst` files with `compression.zstd`. On older versions use `zstandard`.
- Read the feeds as a stream; do not decompress them to disk (a single match can reach about 1 GB uncompressed).
- The older one-off probe scripts live in [`scripts/`](../scripts).
