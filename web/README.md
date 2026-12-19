# web/

The scouting app that coaches and judges see. Owner: 김준영 (screen design and implementation). IDE: WebStorm with Junie.

This folder only has this README for now. 김준영 creates the app here (Vite + React + TypeScript) in WebStorm with Junie,
as [issue #4](https://github.com/edward321416-maker/valorant-scouting/issues/4). If the scaffold tool says the folder is
not empty, keep `README.md` and continue.

## Data

The app never reads GRID data. It shows small aggregate snapshots (JSON) that the pipeline writes to `web/public/data/`.
The format of each file is agreed in [docs/data-contract.md](../docs/data-contract.md).

- Snapshots are small aggregates only: counts, rates, heatmap grids. No raw events, no per-event dumps.
- Anything derived from the data that lets someone rebuild it must stay out of git (see the [data rule in AGENTS.md](../AGENTS.md)).
- Until real snapshots exist, build screens from example JSON that follows the data contract.

## Rules

- Build output (`dist/`) and `node_modules/` are ignored by git.
- Each pull request that changes the UI includes screenshots.
- Add a line to [docs/jetbrains-log.md](../docs/jetbrains-log.md) when you use WebStorm or Junie.
