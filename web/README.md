# web/

The scouting app that coaches and judges see. Screen design and implementation. IDE: WebStorm with Junie.
Stack: Vite + React + TypeScript, no other runtime libraries ([issue #4](https://github.com/edward321416-maker/valorant-scouting/issues/4)).

## Run it

One app with two pages: the team app (`index.html`) and match prep (`prep.html`). One config, `vite.config.ts`, runs and builds both.

```bash
cd web
npm install
npm run dev            # http://localhost:5173: the team app
npm run dev:prep       # the same server, opens match prep (/prep.html?example=1)
npm run build          # type-check and build both pages to dist/
npm test               # unit tests (node --test)
npm run typecheck      # type-check the tests
```

### Match prep data: `PREP_DATA_DIR`

Match prep reads an as-of snapshot of one match (`match_prep.json` and five more files, written by `pipeline/reminders/`).
It is GRID data, so it lives outside the repo. Point `PREP_DATA_DIR` at its folder and the dev server serves it at
`/prep-data/<file>.json` (only the six known file names):

```bash
PREP_DATA_DIR=D:/path/to/2843069 npm run dev        # PowerShell: $env:PREP_DATA_DIR="D:/path/to/2843069"; npm run dev
```

- Without it, `npm run dev` still runs the team app. It shows no match prep card and no "Match prep" link, and the
  match prep page itself says it could not load the match data.
- `npm run build` never copies match data into `dist/`: the data server runs only in dev, and `web/public/` holds
  team snapshots only (`tests/buildConfig.test.ts` checks both).
- With the data, the team list gets a "Match prep" card, and the two teams of the match get a slim card on their own
  page. On a map tab it opens match prep on that map when the match's pool has it.

The data files come from the pipeline (run from the repository root, needs the GRID data and Node 24+):

```bash
node pipeline/build_web_snapshots.mjs
```

## Screens

Every coach screen has the same bar on top: Opponent Scout, `Teams`, `Match prep` (in the team app only when there is
match data). A player's page, their link page and the printed sheet have no bar.

- **Teams:** every team in the dataset, grouped by the league it plays most (VCT Americas, Masters Toronto,
  Game Changers NA / Brazil / LATAM / EMEA / Asia-Pacific / Championship), with search and a minimum-games filter.
- **Overview:** the opponent's map pool (games, map wins, attack/defense round wins, pistols, most played comp)
  and the strongest repeated habits across all maps.
- **Map:** stat tiles, expected compositions, where and when they plant, repeated patterns, and a utility panel
  (caster-position heatmap on the minimap plus a round-time histogram, filtered by side, player and ability).
- **Match prep:** map plan, the opponent's habits with the rounds on video, a note per player, the printable sheet and
  the after-the-match check. Its own URL parameters: `?map=&side=&win=&habit=&player=&view=`, `example=1` for example notes.
  The app opens it with the example until this browser has notes the coach wrote; the header switches between the two
  ("Write your own", "See the example").

The selected team and map live in the URL hash (`#team=<id>&map=<name>`), so a view can be bookmarked.

## Data

The team app never reads GRID data. It shows small aggregate snapshots (JSON) that the pipeline writes to `web/public/data/`.
Match prep reads its match from outside the repo (`PREP_DATA_DIR`, above).
The format of each file is agreed in [docs/data-contract.md](../docs/data-contract.md).

- `pipeline/build_web_snapshots.mjs` writes them: `index.json` and one `teams/<team_id>.json` per team.
- If a file has `"is_example": true`, the app shows an "Example data" badge.
- Minimap images and agent icons are loaded at runtime from valorant-api.com (static game metadata). Without network
  the app still works, with names instead of images.
- Snapshots are small aggregates only: counts, rates, heatmap grids. No raw events, no per-event dumps.
- Anything derived from the data that lets someone rebuild it must stay out of git (see the [data rule in AGENTS.md](../AGENTS.md)).

## Rules

- Build output (`dist/`) and `node_modules/` are ignored by git.
- Each pull request that changes the UI includes screenshots.
- Add a line to [docs/jetbrains-log.md](../docs/jetbrains-log.md) when you use WebStorm or Junie.
