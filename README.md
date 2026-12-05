# VALORANT Scouting

A tactical scouting tool for VALORANT, built for the **Sky's The Limit 2026 – Cloud9 x JetBrains Hackathon** (Category 1: VALORANT).

> Work in progress.

## Data

This project uses the official hackathon data from GRID, provided in
[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter).
The data is licensed only for the hackathon and is **not** included in this repository.

Clone the data repository next to this one:

```
cloud9/
├── stl-hackathon-2026-grid-starter/   ← data (never committed)
└── valorant-scouting/                 ← this repository
```

Scripts take the data folder as an argument, for example:

```bash
python -I scripts/probe_series.py ../stl-hackathon-2026-grid-starter <series_id>
python -I scripts/scan_supplements.py ../stl-hackathon-2026-grid-starter out/supplement_summary.json
```

The scripts read `.zst` files with `compression.zstd`, so they need Python 3.14 or later.

Before pushing, this should print nothing:

```bash
git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter'
```

## Scripts

| Script | What it does |
|---|---|
| `scripts/probe_series.py` | Lists the event types in one VALORANT series feed, with an example of each |
| `scripts/scan_supplements.py` | Counts ability casts by agent, ability, map and event across all ability supplements (aggregate counts only) |
| `scripts/meta_overview.py` | Counts valid games per map and team, Cloud9 records and sentinel picks per map from the CSV tables |

## License

Code: [MIT](LICENSE). The GRID data belongs to GRID eSports GmbH, Riot Games, Inc. and Cloud9 Esports, Inc. under its own license.
VALORANT is a trademark of Riot Games, Inc. This project is not endorsed by Riot Games.
