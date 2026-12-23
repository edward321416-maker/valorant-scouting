# AGENTS.md

Rules for every AI agent that works in this repository (Junie, Claude Code, Codex, and others) and for the people working with them.
Humans: the step-by-step guide in Korean is [CONTRIBUTING.md](CONTRIBUTING.md).

Project: VALORANT scouting tool for coaches, built for the Sky's The Limit 2026 hackathon (Cloud9 x JetBrains, Category 1).

## 1. The data rule (read this first)

**Never commit, copy or push GRID hackathon data to this repository.** The data in `stl-hackathon-2026-grid-starter` is proprietary and licensed only for building this project.
Putting it in git is redistribution, even in a private repo, and even a branch pushed to this public repo counts. Git history keeps every file that was ever committed.

Never add any of these to git:

- the data files themselves: `.zst` feeds and supplements, decompressed `.jsonl`
- anything derived from the data that contains it or lets someone rebuild it: CSV or Parquet extracts, databases (`.sqlite`, `.duckdb`), caches, copies of `meta/` or `series.csv`
- anything inside a folder named `stl-hackathon-2026-grid-starter`

Allowed: code, charts, screenshots, and small aggregate results (counts, rates, heatmap grids). Do not paste raw data rows into issues, pull requests, commit messages or other places that keep them.

Also:

- Do not bypass the hooks with `--no-verify`. The same check runs again on GitHub and blocks the pull request.
- Stage specific paths (`git add path/to/file`). Do not run `git add -A` or `git add .` without looking at `git status`.
- If you find data staged, committed or pushed: **stop, do not push, and tell the user.** Cleaning history needs `git filter-repo` and a force-push, which only the user decides (see [CONTRIBUTING.md](CONTRIBUTING.md), "If data was pushed").
- Do not send data to outside services. Use AI tools only with their "do not train on / do not retain my data" options enabled.

## 2. Loading data

- Load data only through the `STL_DATA_DIR` environment variable. The default is `../stl-hackathon-2026-grid-starter`, the data repo cloned next to this one.
- In Python use `pipeline/config.py`: `from config import data_dir`. Never hard-code an absolute path.
- Only `pipeline/` and `scripts/` read GRID data. `web/` never does: it reads small aggregate snapshots from `web/public/data/` (format: [docs/data-contract.md](docs/data-contract.md)).
- Stream the `.zst` feeds line by line. Do not decompress them to disk inside this repo.
- The data repo has its own `AGENTS.md` with the facts about the event format. Read it in the data folder before analysing the data.
- Reading `.zst` files with `compression.zstd` needs Python 3.14 or newer.

## 3. Workflow

1. **Issue first.** Every change starts from a GitHub issue. If there is none, ask the user to create one (or create it if you were asked to).
2. **Branch from `main`.** Name it `<type>/<issue#>-<slug>`, for example `feat/12-heatmap-grid`, `fix/15-round-timer`, `docs/20-methodology`, `chore/1-team-setup`. Types: `feat`, `fix`, `docs`, `chore`, `refactor`.
3. **Commit** small, focused changes with English messages in the imperative: `Add heatmap grid to the map screen`.
4. **Pull request** with a title in English and `Closes #<issue>` in the description. Fill in the PR template.
5. **Review:** the other member is asked automatically (CODEOWNERS). It is a heads-up only; no approval is needed (see section 4).
6. **Squash merge** is the only merge method. The branch is deleted after the merge. Do not merge unless the user asked you to.
7. Never push directly to `main` and never force-push shared branches.

## 4. Shared ownership

- Both members (`@edward321416-maker`, `@kimjy5111`) may change any file and merge any pull request into `main` once `data-guard` passes. No approval is needed.
- An issue's assignee shows who is working on it now. It does not say who may touch the files.
- Before you start, check open pull requests and issue assignees, so two people do not edit the same files at once. Keep pull requests small and merge often.
- CODEOWNERS lists both members on every path. GitHub asks the other member to look at a pull request; it does not block the merge.
- Every merge to `main` gets a numbered restore point (tag `restore-<n>` and a GitHub Release), made by `.github/workflows/restore-point.yml`. Undo one change with the PR's `Revert` button; go back to a whole earlier state with `node .github/scripts/back-to.mjs <n>` on a branch and a normal PR ([CONTRIBUTING.md](CONTRIBUTING.md), section 9). Never delete, move or edit `restore-` tags or their releases, and never bring back single files from an old point.

## 5. Run the data guard before committing

Turn the hooks on once per clone: `git config core.hooksPath .githooks`. Then every `git commit` and `git push` is checked automatically.

Check by hand:

```bash
git hook run pre-commit                   # staged files (works in any terminal with git >= 2.36)
sh .githooks/data-guard.sh staged         # same check, in Git Bash
sh .githooks/data-guard.sh tree           # every tracked file
git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter'   # must print nothing
sh .githooks/test.sh                      # self-test of the guard itself
```

The guard blocks data file types, any path containing `stl-hackathon-2026-grid-starter`, copies of the data's `meta/` tables and files over 1 MB.
The GitHub Action `data-guard` runs the same check on every pull request.

## 6. Language and documentation

- **Korean** (documents people read and decide from): [docs/research/README.md](docs/research/README.md), [docs/decisions.md](docs/decisions.md), and [CONTRIBUTING.md](CONTRIBUTING.md) (with an English summary). Talking with the team in issues and pull requests may be in Korean.
- **English** (everything else — development and judging docs): `README.md`, `AGENTS.md`, the research docs ([hackathon-rules.md](docs/research/hackathon-rules.md), [coach-needs.md](docs/research/coach-needs.md), [grid-data.md](docs/research/grid-data.md), [data-sources.md](docs/research/data-sources.md)), `docs/data-contract.md`, `docs/methodology.md`, `docs/jetbrains-log.md`, code comments, commit messages, and pull request titles.
- Keep the Riot Games notice in `README.md`.

## 7. JetBrains evidence

The submission must show that JetBrains tools were used.

- When you use a JetBrains tool (PyCharm, WebStorm, Junie, Air), add one line to [docs/jetbrains-log.md](docs/jetbrains-log.md) in the same pull request.
- `.idea/`, `.junie/` and `.air/` files come from the IDEs. Do not write or fake them by hand. Shared IDE settings are committed; personal files (`workspace.xml`, `usage.statistics.xml`, `shelf/`, `dataSources/`) are ignored by `.gitignore`.
- Only record JetBrains work that really happened. An agent running outside a JetBrains IDE does not add a log line.

## 8. Ask first

These decisions belong to the project owners. Stop and ask instead of deciding:

- the license, repository visibility, repository settings, branch protection
- the web framework and major libraries
- publishing or deploying anything (releases, GitHub Pages, demo links). The automatic restore-point releases are the one approved exception; do not create other tags or releases by hand
- deleting or restructuring existing scripts or documentation
