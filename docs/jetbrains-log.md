# JetBrains usage log

The hackathon submission needs an explanation of each JetBrains tool we used. This log is where that explanation comes from.
Add **one line per session** whenever you use a JetBrains tool for this project (PyCharm, WebStorm, Junie, Air, JetBrains AI Assistant, ...).
Write in English, and only record what really happened. Include the line in the same pull request as the work.

| Date | Person | JetBrains tool | What was done | Link (issue or PR) |
|---|---|---|---|---|
| 2026-12-22 | 봉성현 | Junie CLI 26.12.1 | Fixed five review findings in the map pick and ban calculation (`pipeline/match_prep.mjs`, `pipeline/build_match_prep.mjs`): the stage is never guessed, games without a score are listed instead of counted, and ban habits use only map vetoes with every ban on record. Three runs, 16 minutes in total, in a separate copy with invented data only (no GRID data). Junie wrote 33 tests. Claude Code started the runs and reviewed each change; Junie fixed the review comments in the last run. Result: one NRG veto whose last ban was stored as a pick no longer counts, so its ban counts rest on 5 vetoes instead of 6. | PR to follow |
<!-- Add new rows above this comment. Example row:
| 2027-01-05 | 봉성현 | PyCharm | Debugged the round-timer aggregation with the debugger and profiler | #12 |
-->

## Notes for the submission

- Tools to explain: for each tool, what we used it for, and how it helped.
- Keep concrete details (feature, file or screen, result). They are easy to turn into the write-up later.
- Shared IDE settings are committed (`.idea/`, `.junie/`); personal files are not (see `.gitignore`).
