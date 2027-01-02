# web/

The scouting app that coaches and judges see. Screen design and implementation. IDE: WebStorm with Junie.
Stack: Vite + React + TypeScript, no other runtime libraries ([issue #4](https://github.com/edward321416-maker/valorant-scouting/issues/4)).

## Run it

One app with three pages: the team app (`index.html`), match prep (`prep.html`) and the new path screens (`path.html`). One config, `vite.config.ts`, runs and builds all three.

```bash
cd web
npm install
npm run dev            # http://localhost:5173: the team app
npm run dev:prep       # the same server, opens match prep (/prep.html?example=1, the opponents)
npm run build          # type-check and build all three pages to dist/
npm test               # unit tests (node --test)
npm run typecheck      # type-check the tests
```

### Match prep data: `PREP_DATA_DIR`

Match prep reads as-of snapshots of matches: for each match `match_prep.json` and up to seven more files, and one list of
the matches, `matches.json`. It is GRID data, so it lives outside the repo. `pipeline/build_opponents.mjs` writes the whole
folder (see [pipeline/README.md](../pipeline/README.md)); point `PREP_DATA_DIR` at it. The dev server also serves
`paths/<team id>.json` (written by `pipeline/build_team_paths.mjs`: one team's lineup, per-map fives, habits, teammate crowds and video scenes across all matches; no file is written for Cloud9 or Cloud9 GC):

```bash
PREP_DATA_DIR=D:/path/to/matches npm run dev        # PowerShell: $env:PREP_DATA_DIR="D:/path/to/matches"; npm run dev
```

```
matches/
├── matches.json             the list, newest first
├── 2843069/                 one folder per match: match_prep.json, reminder_candidates.json, match_outcome.json,
│                            reminder_outcome.json, match_scenes.json, match_starts.json, match_path.json
│                            (and own_habits.json, never served); optional and written by hand: example_lines.json,
│                            lines for the players that the path screens show until a coach writes the first one
├── paths/<team id>.json     per-team path data across all matches, written by pipeline/build_team_paths.mjs (none for Cloud9 or Cloud9 GC)
└── art/<map>.webp           optional map pictures (pipeline/build_map_art.py); without them the page uses valorant-api.com
```

The dev server serves only `/prep-data/matches.json`, `/prep-data/<series>/<one of the eight files>`,
`/prep-data/paths/<team id>.json` and `/prep-data/art/<map>.webp`; everything else is 404. A folder of one match (the
old layout, `match_prep.json` directly inside) gets one warning in the log that says what to point it at.

- Without it, `npm run dev` still runs the team app. It shows no match prep card and no "Match prep" link, and the
  match prep page itself says it could not load the match data.
- `npm run build` never copies match data or map pictures into `dist/`: the data server runs only in dev, and
  `web/public/` holds the team snapshots and the models (`tests/buildConfig.test.ts` checks both and the served paths).
  The only pictures in the repository are our own models of the maps in `web/public/models/`. Riot's own pictures
  (map pictures, minimaps, agents, player cards) are never committed; the app loads them from valorant-api.com.
- With the data, an opponent's team page has a button to its match, and its map page a slim card that opens its own
  match (on that map when the match has it); Cloud9's pages lead to the opponents.

The data files come from the pipeline (run from the repository root, needs the GRID data and Node 24+):

```bash
node pipeline/build_web_snapshots.mjs
```

## Screens

Every coach screen has the same bar on top: Opponent Scout, `Teams`, `Match prep` (in the team app only when there is
match data), and in the team app the search. A player's page, their link page and the printed sheet have no bar.

- **Teams, the board** (`src/teams/Board.tsx`): who is strong on which map? One league's teams (rows) against its maps
  (columns, most played first), each square the share of rounds the team won on that map. Our team first (Cloud9 79,
  Cloud9 GC 3429), then by share of maps won, then by more maps. Leagues are buttons (`#league=<category>`, VCT
  Americas without one). A team's name opens its page, a square that team's map; names take up to two lines. "Show more" adds
  the teams with fewer than 10 maps at the end, in the same order, and moves the focus to the first of them. At 1023 px
  and below a list with each team's best and weakest map takes the table's place, in two columns from 700 px; on a
  phone the league row scrolls by itself to the chosen league.
- **A team's page** (`src/teams/TeamPage.tsx`): how does this team play? One sentence, the comparison with its league
  (maps won, attack, defense, pistols), its maps strongest first, its last lineup with their agents, and the utility
  habits of those five players. On an opponent of match prep a button opens its match ("Prepare Cloud9 vs NRG"); on
  Cloud9's own page "Choose an opponent".
- **Search** in the top bar, on every team screen: teams of all leagues while typing, case and accents ignored, the
  league next to each hit; Enter opens the first, Escape clears.
- **Map** (`#team=<id>&map=<map>`, unchanged): stat tiles, expected compositions, where and when they plant, repeated patterns, and a utility panel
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

The screen lives in the URL hash (`#league=<category>`, `#team=<id>`, `#team=<id>&map=<name>`; `src/teams/route.ts`),
so a view can be bookmarked. An unknown league opens VCT Americas, an unknown team the board, an unknown map the team's
page. Opening a league, a team or a map is one entry of the browser's history (`src/prep/nav.ts`, the same as match
prep): Back shows the board as it was left (league, "Show more", scroll position); a team or map page starts at its
top; the map tabs replace the address.

### What the Teams screens claim, and when

The thresholds are in `src/teams/rules.ts` and `src/teams/habits.ts` (tests in `tests/teams.test.ts`):

| Rule | Value |
|---|---|
| A map with fewer games is "too few to judge": a dot on the board, a grey card, never named strong, weak, best or weakest | 3 games (`FEW_GAMES`) |
| A team with fewer maps is behind "Show more" on the board and is not ranked against its league | 10 maps (`MIN_TEAM_MAPS`) |
| Square colour: six steps by the number on the square, light from 50 up (49 is always dark) | 40, 45, 50, 55, 60 |
| Best and weakest map (team page and phone list): from two maps of 3 or more games on | |
| Sentence: a strong map wins 55% or more of its rounds, a weak one 45% or less, at most two of each; with fewer than two maps of 3 games "too few" | `STRONG`, `WEAK` |
| Sentence: better on defense (attack) when the team's defense minus attack rate is 3 points above (below) the league's; the league is its teams with 10 or more maps, or every such team when it has fewer than 5; no side sentence with nobody to compare with or no rounds | `SIDE_GAP`, `MIN_PEERS` |
| Comparison: the league's teams with 10 or more maps; ties share a rank; a team below that is shown without a rank; with nobody to compare with, the four numbers without the strips | |
| Players: the five of the last valid map (`index.json` `lineup`), with their names in that map, agents and counts for this team only; habits are found under any of a player's names and show the current one | |
| What they repeat: utility habits of these players, 8 or more rounds, seen in 3 or more games, best rate first, five rows | `HABIT_*` |

`tests/browser/teams-screens.check.js` opens every league and all 160 teams at 1440x900, 1024x768 and 390x844 (about
75 seconds): console errors, "undefined" or "NaN", sideways scrolling, pictures that did not load, cut text, and that
every link of the board opens a map that exists, and that no team or map name is cut at 1024 and 1440 px. It also
checks a failed team file (message only, one "All teams", "Try again" loads only the team), the bar's links and Enter
during a search, "Overview" and Back from a map, "Show more" and the chosen league on a phone. Run it with and without
`PREP_DATA_DIR`.

### The new path screens (`path.html`)

Built beside `index.html` and `prep.html` without changing them: one sentence, one picture and one next step per screen (opponents, a match's map plan, the five agents on a map, one screen per player to watch with its numbers, video and tell-a-player form, the printable sheet for our players, each player's own page, after the match which habits came back and what became of the maps we advised, and the table of all 160 teams with each team's maps, fives and habits).

- **Addresses** (`src/path/route.ts`): `?` (opponents, or the table of all teams when there is no match data), `?teams=<league>` (one league of the table; `?teams=` opens VCT Americas), `?teams=<league>&show=why` (round-win percentages and game counts for that league), `?team=<id>` (one team's maps from strongest to weakest), `?team=<id>&show=why` (round-win percentages per map and over all maps), `?team=<id>&map=<map>` (the five agents), `&show=why` (recent games and "Also seen here"), `?team=<id>&map=<map>&habit=<player>` (one player's habit, with `&show=map`, `&show=why` and `&show=clip[&clip=<series>-<game>-<round>]`, without a tell-a-player form), `?match=<series>` (maps), `?match=<series>&show=why` (round rates), `?match=<series>&map=<map>` (the five agents), `?match=<series>&map=<map>&show=why` (recent games and "Also seen here"), `?match=<series>&map=<map>&habit=<player>` (one player's close-up), `&show=map` (the whole map of that habit), `&show=why` (game-by-game rounds), `&show=clip` or `&show=clip&clip=<series>-<game>-<round>` (the video), `&show=tell` or `&show=tell&clip=<series>-<game>-<round>` (write or change a line for one of our players), `?match=<series>&view=sheet` (the printable sheet for all five players), `?match=<series>&view=sheet&player=<name>` (the coach's preview of one player's page), `?match=<series>&view=after` (which habits came back), `?match=<series>&view=after&show=why` (habit-by-habit counts before and on the day), `?match=<series>&view=after-maps` (what became of the maps we advised), `?match=<series>&view=after-maps&show=why` (our full map list next to what happened), and `#p=1.<payload>` (a player's own bare page opened from a link). Unknown matches, leagues, teams, maps, players or clips, `show=clip` without clips, `show=tell` or `view=sheet` on a team, or an after-match view that has nothing to say settle to the closest valid screen and update the URL; `?team=<id>` for an opponent of match prep opens its match, and `?team=79` or `?team=3429` opens that team's league in the table.
- **Files**: `path.html`, `public/models/`, `public/data/index.json`, and `src/path/` (`main.tsx`, `Frame.tsx`, `parts.tsx`, `PrepSteps.tsx`, `MatchHeader.tsx`, `Opponents.tsx`, `AllTeams.tsx`, `FindTeam.tsx`, `TeamMaps.tsx`, `Maps.tsx`, `WhyMaps.tsx`, `Five.tsx`, `Habit.tsx`, `CloseUp.tsx`, `MapPicture.tsx`, `useMapSize.ts`, `Cut.tsx`, `HabitWhy.tsx`, `Clip.tsx`, `Tell.tsx`, `Sheet.tsx`, `Todo.tsx`, `LinkPage.tsx`, `After.tsx`, `AfterMaps.tsx`, `State.tsx`, `Veto.tsx`, `MapVeto.tsx`, `VetoAgents.tsx`, `CoachPrep.tsx`, `CoachCards.tsx`, `CoachStats.tsx`, `MapAgents.tsx`, `load.ts`, `useLines.ts`, `useCoachDraft.ts`, `path.css`, `fonts/`, `models.json`, and pure modules `names.ts`, `shelf.ts`, `matchPath.ts`, `teamPath.ts`, `table.ts`, `walk.ts`, `route.ts`, `five.ts`, `habits.ts`, `habitWords.ts`, `abilities.ts`, `marks.ts`, `models.ts`, `close.ts`, `closeFiles.ts`, `cut.ts`, `lines.ts`, `lineWords.ts`, `after.ts`, `coachPlan.ts`, `coachSheet.ts`, `coachSheetDraft.ts`, `coachSheetView.ts`, `coachDraft.ts`, `agentsRow.ts`). Shared fetch, loading, announced-pool, notes, link and video helpers live in `src/prep/files.ts`, `src/prep/announced.ts`, `src/prep/useLoad.ts`, `src/prep/notes.ts`, `src/prep/noteSync.ts`, `src/prep/store.ts`, `src/prep/link.ts`, `src/prep/scenes.ts`, `src/prep/recordings.ts`, `src/prep/YouTube.tsx`, and `src/reminders/approval.ts`.
- **The table of all teams**: Counts every game in the committed `data/index.json` across each league's maps, showing one league at a time with "Find a team" across all leagues. A map is strong from 55% of rounds won and weak up to 45%, judged by the rounded percentage shown in the numbers; fewer than three games on a map are not judged, and teams with fewer than ten games in all stand apart under "Few games". Cloud9 (79) and Cloud9 GC (3429) stand first in their leagues in blue and have no page of their own; any opponent with a match in `matches.json` opens that match instead of a team page.
- **Without match data**: When `matches.json` is missing (404 or an HTML fallback page), `path.html` opens directly on the table of all teams with no "Opponents" crumb, and each team's maps screen still shows its map grades and round numbers from `data/index.json` while its map cards are not links (noting that the maps cannot be opened without the match data).
- **Match prep** starts on Scout. On desktop (`> 1000 px`), a shared process bar (`PrepSteps.tsx`) spans Opponents, Scout (including map records, agents, "Why we say this" and "Did it come true?" for maps), Map veto, Set prep and Brief, with one back button and one next button; when the next step is not ready its button is disabled with the reason beside it ("Map pool unknown", "Needs a seven-map pool", or "Still open: …"). Map stats show both teams’ official map and side win rates with sample sizes, plus a link to your own scrim record on that map. When no complete stage veto exists before the cutoff, `pipeline/match_prep.mjs` can fall back to an announced seven-map pool (`pool.announced`), shown as "Announced pool" (with " · No vetoes yet this stage" when no opponent veto has been counted) and attributed in "Data and notices".
- **Map veto** (`&coach=veto`, `MapVeto.tsx`) is an answer sheet for Bo3 (default), Bo5 and upper-bracket Bo5 across all eight turn orders (either team as Team A or upper bracket). Each opponent turn before our last turn has a column of their still-available maps sorted by observed veto share; pressing a map card records our answer at once and moves to the next open row, with a one-press fill button for the remaining open rows of that column. Changing Team A, format or upper team keeps every order’s answers; changing an earlier answer keeps downstream answers intact and marks conflicts as taken until the map is free again. "If this happens" lists the active line’s sets, starting-side choices with round win rates, and the opponent’s last ban or pick when nothing of ours follows. Undo steps back one press at a time per plan (kept across pages in this tab, up to 100 steps); Reset clears that plan’s answers, sides and notes while keeping format and team settings. Opponent names longer than 13 characters after `shortTeam` read as "they" in column heads and "If this happens", full in the title, and truncated with a tooltip in the process bar and team selects. Hovering or focusing a map card shows every agent the opponent used on that map with win rate and games (`83% · 6 G`; from the public summary’s `agents`; omitted when the summary has none), and Stats opens the map record in place of the sheet. On the agents page, a tie between most-used fives still says so and lists the same agents below it.
- **Set prep and brief** (`&coach=prep`, `&coach=brief`) read the active line of the sheet and save Plans A and B under `coach-sheets:v1:<fixture>` in this browser (500,000-character limit, cross-tab lock and compare-and-set; legacy `coach-plan:v1:` drafts v1 and v2 are read automatically when no sheet entry exists and are never written or deleted). Set prep counts each agent role and fills the opponent’s five only for a unique most-used lineup. Load practice on request. Only games with the same map and five agents count. Example fives are marked until edited. The brief shows each map, starting side, lineups and calls.
- **Our scrims** (`src/path/scrims/`): Personal scrim log for coaches, reachable from "Our scrims" in the top bar without needing any match data. On desktop, a single back button (`ScrimBack.tsx`) sits where the process bar’s back button stands and returns to the originating page in this tab (preserved across reload). A map’s scrim page (`?scrims=map&map=<map>`) shows independent attack and defense round win rates and missing-half counts in its summary line (also in view-only links). Addresses: `?scrims=` (all maps with win rates, records, the five we want and its record, or the empty-start map picker), `?scrims=map&map=<map>` (one map's wanted five and scrims), `?scrims=all` (all scrims by date, newest 200 with "Show all"), `?scrims=add[&map=<map>]` (add a scrim), `?scrims=edit&id=<id>` (edit or delete a scrim, with Undo), and `?scrims=five&map=<map>` (choose or clear the five we want). Each game can include a memo and video link. Main and Sub fives can each have a status and player names. The form and lineup editor count roles. The example can be reopened without changing your results. Everything stays in this browser's `localStorage` with one key per record (`c9path.our-scrims:*`), watches other tabs for live updates and edit conflicts, and shows a read-only fictional example on first visit until the coach saves a scrim, imports a file or presses "Start with your own." Backup JSON files (`Save a copy to a file` / `Load a file`) carry scrims, deletions and wanted fives; on load, the later timestamp wins for each record. If you closed the page while loading a large file, load the file again to finish importing the remaining records. Browser check: `tests/browser/scrims.check.js` (run with `PATH_BASE` pointed at the dev server; optional `SCRIM_SHOTS` saves screenshots).
- **View-only scrim links** include the day sent, every result and five, optional memos and video URLs, and Main and Sub lineups with status and player assignments. Anyone with the link can read these details. The snapshot stays in the URL fragment and opens without accessing the reader's own scrims. Video links show the host and open only on request. Send a new link after changes.
- To fit a 1,900-character message, the app keeps results and lineups first. It tries each memo and video pair from newest to oldest, skipping pairs that do not fit. Both people see the number skipped. If results and lineups alone exceed the budget, the coach gets a length warning. Oversized or invalid snapshots fail closed. Earlier links still open.
- **Browser checks** use a synthetic match and isolated Chromium storage. From `web/`, set `PUBLIC_OUT` to an empty scratch folder, run `npm run build:public -- --base /scout/`, then `node tests/browser/run-coach.mjs <public-output> <capture-folder> [suite]`. Suites: `sheet`, `bar`, `joint`, `toolbar`, `white`, `black`, `history`, `edge`, `agents`, `scrim-extras`, `scrim-share` (omit `suite` to run all; unknown names fail). Supply Playwright Core externally via `PLAYWRIGHT_MODULE` (absolute path to its `index.mjs`) and optionally `CHROME_PATH` (browser executable). The runner uses the existing game art hosts or an `ART_CACHE` of files named by URL with `encodeURIComponent`.
- **Lines, example, and player links**: A coach's lines are kept in the same browser `localStorage` entries as match prep (`prep.html`), so lines written or changed on either page show up on the other. An optional `example_lines.json` file for a match lets the sheet and habit screens show read-only example lines until the coach writes their first own line or starts with an empty sheet. Copying a player's link packs only that one player's current lines into the `#p=1.` URL hash; opening that link loads no match data and never reads or writes saved lines.
- **After the match**: A check means the habit was seen in at least a quarter of the rounds in which it could have been seen, with at least eight eligible rounds. "No chance" means the map was not played, the player played another agent or did not play, or there were fewer than eight eligible rounds to tell. The preparation screens never see how the match went: they only learn whether an after-match screen exists so the maps screen and sheet can link to it.
- **Habit spot**: The face marks the cast position with the most evidence-round positions within 2 m. Each round contributes its first qualifying cast with a minimap position. The numbers screen reports how many of those rounds are near the pin. Notes, player links and the sheet carry the pin coordinates.
- **Map models (retired from the site)**: since plan 2026-12-28 every map is drawn from the flat minimap; `modelOf` is always null, `hasModel` always false and `readClose` ignores `camera`. The files in `public/models/` and `models.ts`'s maths stay in the repository, unused and tested (`tests/model-fixture.ts`); nothing was deleted. What follows describes the kept files: for maps with a model in `public/models/`, `models.ts` reads the map's camera and 128 x 128 visible-floor height grid from `models.json` and projects each minimap coordinate `(u, v)` onto the picture, snapping any hidden or off-floor spot to the nearest visible floor cell. `marks.ts` then places the player mark, teammate pieces and site letters so nothing overlaps and every piece stands on visible floor, while `cut.ts` frames the close and wide map thumbnails on the sheet and player pages. A map without a model falls back to `FLAT` and stays on the grey top-down minimap from valorant-api.com. Where a map is chosen (the shelves of maps and the column headers of the all-teams table) stands Riot's own picture of it instead (`src/components/MapArt.tsx`: `/prep-data/art/<map>.webp`, else valorant-api.com).
  A habit's close-up uses the room names and areas from `public/models/areas.json` and the floor and camera from `public/models/close/<map>.json`. It frames roughly 30 metres around the pin and draws one dot per recorded round position. Where available, the regular map model shows while `public/models/close/<map>.webp` loads. Press **Whole map** to see the names and teammate pieces across the map. **Close up** and Escape return to the habit. Maps without a close-up model use the minimap on a dark ground, and missing close-up data falls back to the original habit map. The plan next to the tell-a-player form stays in place without a link.
- **Data files**: reads `data/index.json` (committed, for the table and team map screens), `matches.json`, per match `match_prep.json` (required) plus `match_path.json`, `reminder_candidates.json`, `match_scenes.json`, `example_lines.json`, `match_outcome.json`, and `reminder_outcome.json` (all optional), and per team `paths/<team id>.json` (optional, for a team's fives, habits and clips). Each clip's start second is computed by `prep/scenes.ts` from the broadcast offset and corrections in `prep/recordings.ts` (plus any browser-saved recordings for matches) and the round's time in `match_scenes.json` or `paths/<team id>.json`, starting 5 seconds before a cast or 3 seconds before the round.
- **Trying it with invented matches** (no GRID data needed):
  ```bash
  node web/tests/browser/made-up.mjs D:/Temp/path-made-up
  PREP_DATA_DIR=D:/Temp/path-made-up npm run dev    # open http://localhost:5173/path.html
  ```
- **Browser check**: `tests/browser/path-screens.check.js` visits every screen of every match (including habit close-ups, whole maps, rounds, videos, tell-a-player forms, sheets, player previews, and the four after-the-match screens), every league of the all-teams table and its numbers, and up to twelve teams (with and without `paths/<id>.json`, plus their fives, games, habits, rounds and videos; using `tests/browser/made-up-teams.mjs` for made-up matches) across seven viewport sizes. It checks layout, text bounds, sticky table chrome, mark overlaps (including multi-player marks, 24 px minimum faces, 11 px minimum names, and `--k` scale on after-match maps), model presence (no map drawn flat when a model exists), Riot's own picture wherever a map is chosen (map shelves, team map cards and table column headers), island framing inside its box, visible-floor placement for the player and every teammate piece, left-column stability, form map stability against the habit screen, close-up dot counts and label bounds, whole-map mark and button clearance, keyboard and Back navigation between the two map views, 404 fallback for either model JSON file, word/number budgets (including 0 numbers and at most 40 non-name words on the table, and at most 66 words and 10 numbers on a team's maps), table row order, "Few games" split, square grades, numbers cells, 390 px strongest/weakest maps, team map groups and watched-player counts, after-match checks/crosses, counts, row counts, and Cloud9 scores directly against the JSON files, keyboard navigation (matches, writing a line, after-match screens to Next opponent, and All 160 teams -> league -> team -> map -> All teams with Back restoring table scroll), "Find a team" (cap of 8 hits, ArrowDown/ArrowUp, blur/focus, Escape, unknown name, mouse click with `mousedown` prevented, and Enter on our own team), Back/Forward, clicking a habit row from the after-match numbers, video controls and Escape (with a local stand-in; nothing is opened on YouTube), blocked YouTube, wrong addresses (including team, league, opponent, own-team, unplayed-map, `show=tell`, `view=sheet` and after-match fallbacks), missing optional files, without match data (both 404 and 200 HTML for `/prep-data/`), outcome isolation, failed loads (including 500 on `matches.json` and `data/index.json` with "Try again"), no links to or `paths/` requests for teams 79 and 3429, 390 px last-league auto-scroll and tapping "Strongest" to open a team, offline pictures, example replacement and restore, form validation (including the three-lines-per-map limit), clip selection from video, take-off word retention, Escape with and without edits, copied player links in a fresh context (no `/prep-data/` requests, no saved entries), stale-link status, blocked clipboard fallback, full-storage notices, two-way sync with `prep.html`, and single-active video playback on player cards. Point `PATH_BASE` at a running dev server with `PREP_DATA_DIR` set and run the exported Playwright function against a page.
- **Font**: Geist (`src/path/fonts/geist-latin-*.woff2`), licensed under the SIL Open Font License 1.1 (`src/path/fonts/geist-LICENSE.txt`).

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
