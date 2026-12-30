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
