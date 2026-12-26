# JetBrains usage log

The hackathon submission needs an explanation of each JetBrains tool we used. This log is where that explanation comes from.
Add **one line per session** whenever you use a JetBrains tool for this project (PyCharm, WebStorm, Junie, Air, JetBrains AI Assistant, ...).
Write in English, and only record what really happened. Include the line in the same pull request as the work.

| Date | Person | JetBrains tool | What was done | Link (issue or PR) |
|---|---|---|---|---|
| 2026-12-22 | 봉성현 | Junie CLI 26.12.1 | Fixed five review findings in the map pick and ban calculation (`pipeline/match_prep.mjs`, `pipeline/build_match_prep.mjs`): the stage is never guessed, games without a score are listed instead of counted, and ban habits use only map vetoes with every ban on record. Three runs, 16 minutes in total, in a separate copy with invented data only (no GRID data). Junie wrote 33 tests. Claude Code started the runs and reviewed each change; Junie fixed the review comments in the last run. Result: one NRG veto whose last ban was stored as a pick no longer counts, so its ban counts rest on 5 vetoes instead of 6. | #15 |
| 2026-12-26 | 봉성현 | Junie CLI 26.12.1 | Wrote the rules of the new maps screen as pure functions (`web/src/path/shelf.ts`, `web/src/path/names.ts`): the sentence on top ("Pick Ascent. Practice Pearl and Split."), which maps stand where, and the order of "Next map". Two runs, 6 minutes in total, in a separate copy with invented map plans only (no GRID data). Junie wrote 21 tests first, then the code. Claude Code started the runs and reviewed them: same results as a second version of the rules over 20,000 random plans, and the tests noticed all 21 rules that were broken on purpose. In the second run Junie fixed the review comments (typings, comments). | #31 |
| 2026-12-26 | 봉성현 | Junie CLI 26.12.1 | Wrote every sentence of the new habit screen as pure functions (`web/src/path/habitWords.ts`): when a player does it, what, how often, how often other players of the agent do it, and where the other four are ("The other four are usually elsewhere."). Two runs, 6 minutes in total, in a separate copy with invented habits only (no GRID data). Junie wrote 18 tests first, then the code. Claude Code started the runs and reviewed them: same sentences as a second version of the rules over 100,000 random habits. The tests of the first run noticed 55 of 59 rules that were broken on purpose; after the review comments and the second run they notice all 59. One line (the plural of an agent's name) was put back by hand to the version of the first run. | #33 |
<!-- Add new rows above this comment. Example row:
| 2027-01-05 | 봉성현 | PyCharm | Debugged the round-timer aggregation with the debugger and profiler | #12 |
-->

## Notes for the submission

- Tools to explain: for each tool, what we used it for, and how it helped.
- Keep concrete details (feature, file or screen, result). They are easy to turn into the write-up later.
- Shared IDE settings are committed (`.idea/`, `.junie/`); personal files are not (see `.gitignore`).
