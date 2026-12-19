# Junie guidelines

Follow [AGENTS.md](../AGENTS.md) in the repository root. It holds the rules for every AI agent here (workflow, folder ownership, data guard, language).
Read it before you change anything.

## The data rule (repeated here because it matters most)

- **Never commit, copy or push GRID hackathon data** to this repository. That includes `.zst` files, decompressed `.jsonl`, CSV or Parquet extracts, databases, caches, copies of `meta/`, and anything inside a folder named `stl-hackathon-2026-grid-starter`. The data is licensed for this project only; pushing it, even to a branch, is redistribution.
- Load data only through the `STL_DATA_DIR` environment variable (default `../stl-hackathon-2026-grid-starter`, next to this repo). The web app never reads GRID data; it reads small aggregate JSON snapshots from `web/public/data/` ([data contract](../docs/data-contract.md)).
- Code, charts, screenshots and small aggregate results are fine to commit.
- Do not bypass the git hooks with `--no-verify`. If you see data staged or committed, stop and tell the user.

## Quick reminders

- Work from a GitHub issue, on a branch named `<type>/<issue#>-<slug>` created from `main`. Open a pull request with `Closes #<issue>`.
- `web/` and `design/` belong to 김준영. Do not choose a new framework or major library without asking.
- Korean for `docs/research/README.md`, `docs/decisions.md` and `CONTRIBUTING.md`; English for everything else (README, `AGENTS.md`, other docs, code comments, commit messages, PR titles); issue and PR discussion may be in Korean (see `AGENTS.md` section 6).
- Add a line to `docs/jetbrains-log.md` when Junie or a JetBrains IDE was used for the change.
