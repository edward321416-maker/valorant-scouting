# pipeline/

Python code that turns the GRID hackathon data into small aggregate results for the app.
Owner: 봉성현 (data analysis and insights). IDE: PyCharm.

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

## Notes

- Python 3.14 or newer reads `.zst` files with `compression.zstd`. On older versions use `zstandard`.
- Read the feeds as a stream; do not decompress them to disk (a single match can reach about 1 GB uncompressed).
- The older one-off probe scripts live in [`scripts/`](../scripts).
