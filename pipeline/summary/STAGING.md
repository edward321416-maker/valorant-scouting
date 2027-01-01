# Local public staging

This command never publishes. Use a reviewed checkout with its web dependencies already installed, Node 24, Git and npm. Use absolute paths on a private disk. Keep the workspace outside the repository, the inputs and any publish folder. Never point a hosting tool at the workspace, candidate or private directory.

1. Choose a **new, absent** workspace in an existing private parent. Use the approved board directory containing only `index.json` and `teams/<id>.json`. The files must match Git HEAD byte for byte. Use the operator's headers-only Vercel configuration. Leave the checkout and all inputs unchanged throughout staging.
   On Windows, export the board with `git -c core.autocrlf=false archive --output="<NEW_PRIVATE_TAR>" HEAD web/public/data` and use the extracted `web/public/data` directory to preserve the original line endings.

   ```sh
   node pipeline/summary/stage_public.mjs prepare --work "<WORK>" --board "<BOARD>" --headers "<VERCEL_JSON>"
   ```

   This runs `npm run build:public` offline, checks the four entry pages and the summary bundle, and adds only the verified board, tracked model assets and headers. The build alone is incomplete. Stop on any nonzero exit.

2. Check that `<WORK>/candidate/prep-data` is absent. Use the existing approved local adapter with **two positional arguments**. Its output log stays private. Do not copy the adapter, configuration secrets or any other directory into the candidate. Do not run the old index injection step.

   ```sh
   node "<PUBLISH>/public-data-all.mjs" "<MATCHES>" "<WORK>/candidate/prep-data" > "<UNUSED_PRIVATE_LOG_OUTSIDE_WORK>" 2>&1
   ```

   Keep this log **outside** the workspace as well as the site.

3. On success only, use the **same** matches folder and the corresponding view root with one subfolder per series. Supply a trusted read-only copy of the previously approved public prep-data directory, without the new summaries. Keep it separate from the workspace. No default data paths are used.

   ```sh
   node pipeline/summary/stage_public.mjs finalize --work "<WORK>" --matches "<MATCHES>" --views "<VIEWS>" --legacy-prep-dir "<LEGACY_PREP_DATA>"
   ```

   Finalization checks the adapter output against the source list, six files per fixture, approved reductions and optional map art. Every legacy file must match the reference path and bytes exactly. The staged list must be an array with series IDs readable by both apps. Nothing is reserialized. The existing producer consumes the staged prep bytes. The release check requires the exact file set, prep and summary hashes, all reconciliations and `verifyStagedRelease`. Only then is the candidate renamed to `site`. The manifest, reconciliation and file inventory remain in the sibling `private` directory.

On failure keep the attempt private, correct the inputs and start with a new workspace. Never overlay a partial build. A verified site is still subject to independent review and separate publication approval.

## Summary contents

Each `match_record_summary.json` is `{ schema_version: 1, kind, us: { maps }, them: { maps } }`. A map cell is `{ games, rate }`, optionally followed by `rounds: { attack: { played, won }, defense: { played, won } }` and, for `them` only, `composition` and `agents`. `rounds` counts exactly the games behind `games` and `rate` (same team, same map, before the same cutoff), read from the same series feeds in the views with the round definition of the team files (`side_rounds.mjs`; overtime rounds count on the side played). A map without games never has `rounds`. A game has side information only when its rounds pass the checks listed in `side_rounds.mjs`: round numbers run from 1 to the highest; an unfinished attempt counts only as a replay on the same side under the next complete round, also across several unfinished attempts in a row; the counted final attempts have one winner each and the team listed once as `attacker` or `defender`; complete rounds equal the score; the first 12 rounds are on one side and rounds 13 to 24 on the other, then overtime pairs of one attack and one defense round; and, replaying the counted rounds in order, the game is over (13 or more won with a lead of two or more) for the first time exactly at its last round. A game is left out for late events (a start or winner for an earlier round after a later round began), a settled round that was reset, a game not over at its last round, a side change inside a replay, or any other failed check. The release check and the site reader also refuse more than 500 games in a cell and side totals that no set of finished games can give. When any counted game on a map has no complete side information, that map has no `rounds` and the private reconciliation counts it in `rounds_missing_maps`. The release check (`validatePublicSummary`) and the site reader (`web/src/path/summary.ts`) refuse any other field, won greater than played, negative or fractional counts, and rounds on a map without games. A summary without `rounds` is still valid.

For `them` only, `agents` is `{ "<agent slug>": { "played": <games>, "won": <games won> }, ... }` (same slugs as `composition`, keys in alphabetical order): in how many of exactly the games behind `games` and `rate` each agent was used on that map, and how many of those games the opponent won (the same source as `rate`). With W = the games won on the map (the whole number that gives `rate`): all values are whole numbers, `1 <= played <= games`, `0 <= won <= played`, `won <= W`, `played - won <= games - W`, all `played` add up to 5 x `games` and all `won` to 5 x W (so an agent used in every game has `won` = W), there are at least five agents (six for a `tie`), and every agent of a `composition` list is in it. The earlier form (`"omen": 3`) is refused. A map without games never has `agents`, and neither does `us`. When any counted game on a map has no clear five (not exactly five different catalog agents, or duplicate rows that disagree), that map has no `agents` at all, never a partial count, and the private reconciliation counts it in `agents_missing_maps` and `agents_missing_games`. No player names or IDs, dates, scores or game rows are published. The release check (`validatePublicSummary`, which also requires the alphabetical key order) and the site reader (`web/src/path/summary.ts`) refuse any impossible value; a summary without `agents` is still valid.

Release order: code and summaries go out together, because an older site refuses the new `agents` field and shows no records. A tab that was open before the release needs one reload.
