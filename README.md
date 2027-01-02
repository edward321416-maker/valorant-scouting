# VALORANT Scouting

A tactical scouting tool for VALORANT: it turns pro match data into opponent reports that coaches can act on. Built for the **Sky's The Limit 2026 – Cloud9 x JetBrains Hackathon** (Category 1: VALORANT).

In **Opponent Scout**, compare official map wins and attack and defense round win rates, then plan a Bo3, Bo5 or upper-bracket Bo5 veto on an answer sheet with one response for every opponent ban or pick. Move through Scout, Map veto, Set prep and Brief via the desktop process bar, and save two plans per match in this browser. Each set shows both agent lineups, counts by role in set prep, and attack and defense calls in the brief.

Try the fictional example scrims or log your own results with optional memos and video links. Track Main and Sub lineups, status and player assignments. A view-only link shares a snapshot with anyone who has it. [What gets shared and how to run the app](web/README.md#the-new-path-screens-pathhtml).

## Repository layout

```
valorant-scouting/
├── pipeline/        Python: GRID data → small aggregate JSON (PyCharm)
├── web/             web app (WebStorm + Junie)
│   └── public/data/ aggregate snapshots the app reads (small results only)
├── design/          design comps and mockups
├── docs/            data contract, methodology, JetBrains usage log
├── scripts/         one-off data probe scripts (see below)
├── .githooks/       data guard: git hooks that keep the GRID data out of git
├── .github/         CI (data guard), PR and issue templates, CODEOWNERS
├── AGENTS.md        rules for AI agents (Junie, Claude Code, Codex) and people
└── CONTRIBUTING.md  how to work together (Korean)
```

## Data

This project uses the official hackathon data from GRID, provided in
[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter).
**The GRID data is not included in this repository.** It is licensed only for the hackathon and is loaded from the official starter repository under its license.
Do not commit it or anything derived from it.

Clone the data repository next to this one:

```
cloud9/
├── stl-hackathon-2026-grid-starter/   ← data (never committed)
└── valorant-scouting/                 ← this repository
```

## Development setup

1. **Clone both repositories side by side** (see the layout above).
2. **Data path.** Code reads the data folder from the `STL_DATA_DIR` environment variable. If it is not set, the default is `../stl-hackathon-2026-grid-starter`. Set it only if your layout is different:

   ```bash
   export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter       # macOS, Linux, Git Bash
   ```

   ```powershell
   [Environment]::SetEnvironmentVariable("STL_DATA_DIR", "D:\path\to\stl-hackathon-2026-grid-starter", "User")   # Windows
   ```

   `python pipeline/config.py` prints the folder it found.
3. **Turn on the data guard** (once per clone). The git hooks in `.githooks/` block data files, paths inside `stl-hackathon-2026-grid-starter`, and files over 1 MB, both on commit and on push:

   ```bash
   git config core.hooksPath .githooks
   ```

   The GitHub Action `data-guard` runs the same check on every pull request.
4. **Python 3.14 or newer** is needed for `pipeline/` and `scripts/` (they read `.zst` files with `compression.zstd`). The web app needs Node.js; see [`web/`](web/README.md).

Scripts take the data folder as an argument, for example:

```bash
python -I scripts/probe_series.py ../stl-hackathon-2026-grid-starter <series_id>
python -I scripts/scan_supplements.py ../stl-hackathon-2026-grid-starter out/supplement_summary.json
```

Before pushing, this should print nothing (the hooks and CI also run it, and more):

```bash
git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter'
```

How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md) (Korean). Rules for AI agents: [AGENTS.md](AGENTS.md).

## Scripts

| Script | What it does |
|---|---|
| `scripts/probe_series.py` | Lists the event types in one VALORANT series feed, with an example of each |
| `scripts/scan_supplements.py` | Counts ability casts by agent, ability, map and event across all ability supplements (aggregate counts only) |
| `scripts/meta_overview.py` | Counts valid games per map and team, Cloud9 records and sentinel picks per map from the CSV tables |

## License

Code: [MIT](LICENSE). The map models in `web/public/models/` are not under the MIT licence; see the note there. The GRID data belongs to GRID eSports GmbH, Riot Games, Inc. and Cloud9 Esports, Inc. under its own license.

valorant-scouting isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
