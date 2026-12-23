# web/

The scouting app that coaches and judges see. Screen design and implementation. IDE: WebStorm with Junie.
Stack: Vite + React + TypeScript, no other runtime libraries ([issue #4](https://github.com/edward321416-maker/valorant-scouting/issues/4)).

## Run it

One app with two pages: the team app (`index.html`) and match prep (`prep.html`). One config, `vite.config.ts`, runs and builds both.

```bash
cd web
npm install
npm run dev            # http://localhost:5173: the team app
npm run dev:prep       # the same server, opens match prep (/prep.html?example=1, the opponents)
npm run build          # type-check and build both pages to dist/
npm test               # unit tests (node --test)
npm run typecheck      # type-check the tests
```

### Match prep data: `PREP_DATA_DIR`

Match prep reads as-of snapshots of matches: for each match `match_prep.json` and five more files, and one list of the
matches, `matches.json`. It is GRID data, so it lives outside the repo. `pipeline/build_opponents.mjs` writes the whole
folder (see [pipeline/README.md](../pipeline/README.md)); point `PREP_DATA_DIR` at it:

```bash
PREP_DATA_DIR=D:/path/to/matches npm run dev        # PowerShell: $env:PREP_DATA_DIR="D:/path/to/matches"; npm run dev
```

```
matches/
├── matches.json             the list, newest first
├── 2843069/                 one folder per match: match_prep.json, reminder_candidates.json, match_outcome.json,
│                            reminder_outcome.json, match_scenes.json, match_starts.json (and own_habits.json, never served)
└── art/<map>.webp           optional map pictures (pipeline/build_map_art.py); without them the page uses valorant-api.com
```

The dev server serves only `/prep-data/matches.json`, `/prep-data/<series>/<one of the six files>` and
`/prep-data/art/<map>.webp`; everything else is 404. A folder of one match (the old layout, `match_prep.json` directly
inside) gets one warning in the log that says what to point it at.

- Without it, `npm run dev` still runs the team app. It shows no match prep card and no "Match prep" link, and the
  match prep page itself says it could not load the match data.
- `npm run build` never copies match data or map pictures into `dist/`: the data server runs only in dev, and
  `web/public/` holds team snapshots only (`tests/buildConfig.test.ts` checks both and the served paths). Map art is
  Riot's, so no picture file is in the repository.
- With the data, the team list gets a "Match prep" card that opens the opponents. Each opponent's page gets a slim card
  that opens its own match (on a map tab, that map when the match has it); Cloud9's page leads to the opponents.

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
- **Match prep**, in three steps (`src/prep/route.ts`):
  1. **Opponents** (`prep.html`): one card per team Cloud9 met in VCT Americas 2025, its latest match, with the game's team art.
     A first match of a stage says when the opponent last played, since its players may have changed.
  2. **Maps** (`?match=<series>`): every map of the pool as a picture, in the order of the plan (pick, practice, ban), with
     the round rates, the vetoes of the stage, "both often ban" and the map to take if the pick is banned: the second
     pick when there are two, else the file's fallback pick, else no line. Each map has one tag, from `src/prep/plan.ts`,
     the same on its card, the strip, its own page, the sheet and After the match: "Pick" ("Pick 1", "Pick 2" with two),
     "Practice 1", "Ban 1", "Cloud9 usually bans", "Not enough data", and "No plan" for every map of an unknown pool.
  3. **One map** (`&map=<map>`): the map plan, the opponent's habits with the rounds on video, a note per player, the
     printable sheet and the after-the-match check, as before; the other maps in a strip on top. The time switch offers
     "Before the round", "First 20 seconds" and any later window the match has (`win=setup|early|20-40|40-60|60-100`).
  After the match (`view=after`, `src/prep/verdicts.ts`) compares Cloud9's veto with the same groups, so a map is in one
  list only, and gives a verdict only when the veto record is complete and something was suggested.
  Each step is one entry for the browser's Back and Forward, which return to where the coach was on that step (a step
  never seen before starts at its top), with the focus on the step's heading. Parameters: `?match=&map=&side=&win=&habit=&player=&view=`.
  Addresses from before the steps (no `match`) open the demo match, Cloud9 vs NRG (2843069), as they did. Only that match
  has example notes (`example=1`); its card opens with them until this browser has notes the coach wrote, and the header
  switches between the two ("Write your own", "See the example"). Notes and recordings are saved per match.
  Recordings: `src/prep/recordings.ts` links the official broadcasts of the 74 matches behind the habits of all nine
  opponents; a coach can add or change one per match.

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
