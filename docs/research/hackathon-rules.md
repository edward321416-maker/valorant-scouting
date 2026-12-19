# Sky's The Limit 2026 · Category 1

**Submit by 2027-01-13 at 04:00 KST (2027-01-12 at 11:00 PT).** The
[Devpost rules](https://cloud9.devpost.com/rules) govern eligibility, deadlines and judging.
The [Category 1 brief](https://cloud9.devpost.com/details/submission-specifics) describes what coaches and judges should see.

## What the entry must demonstrate

Show at least one useful tactical finding for Cloud9 that reduces manual video review.
Let a coach see the pattern visually without writing a chat prompt. Show how often it occurred
and the number of eligible rounds or matches behind it. A percentage alone hides the sample size.

The brief offers two optional examples. One covers ability use, starting with placeable utility,
then recon, smokes, stall and flashes. The other covers Operator or Odin purchases, who holds the
weapon, defensive angles over time and transfers between players. Entrants can combine them or
choose another scouting question. Recommended filters include opponent, map, player, agent,
composition, patch, side, weapon and ability. Optional stretch ideas include counter-strategy
suggestions and self-scouting Cloud9's own predictable habits. GRID records the cast, and judges
do not require an exact landing point.

## Submission checklist

Provide the following in English or include English translations.

- A working website link or a build judges can run for free through the end of judging. For a restricted demo, provide access instructions privately to judges.
- A public repository with source, permitted assets, setup instructions and a visible open-source license. This repository uses [MIT](../../LICENSE) for code.
- A public YouTube link showing the product working end to end on the target device. Keep it under three minutes. Judges need not watch past that point.
- A feature description and a short [methodology](../methodology.md) explaining the problem, evidence and approach. Credit external sources and clear third-party rights.
- An explanation of what each JetBrains tool contributed. Use at least one JetBrains IDE, Air or Junie during development. Other editors and AI tools may be used alongside them.

The optional AI workflow award needs a direct link to a write-up or video describing how the team used JetBrains tools.

**Evidence.** Devpost encourages committing shared IDE files. Organizers asked for at least one
genuine `.idea/`, `.junie/` or `.air/` directory to help verify use. Keep personal settings out.
Record actual JetBrains work in the [usage log](../jetbrains-log.md) in the same PR. Never create evidence by hand.
See the [tool resources](https://cloud9.devpost.com/resources) and [build session](https://www.youtube.com/watch?v=Mc59Ek-ZycE).

## Judging

Stage 1 checks theme fit and meaningful JetBrains use on a pass/fail basis. Stage 2 weights
five criteria equally, and Technical implementation breaks ties.

| Criterion | Question for the judges |
|---|---|
| Technical implementation | Does it work, and how skillfully did the team use JetBrains tools? |
| Design | Does the whole product make sense to a coach? |
| Potential impact | Does the demonstration address a specific need for a real audience? |
| Quality of the idea | What is original about the approach? |
| Presentation | Can viewers follow the problem, audience, value and complete demonstration? |

## Calendar

All times use the 24-hour clock. Pacific Time is PST (UTC−8) throughout this period. Korea is 17 hours ahead.

| Milestone | Korea (KST) | Pacific (PT) |
|---|---|---|
| Build session, 30-minute demo and 15-minute Q&A | 2026-12-10 03:00 | 2026-12-09 10:00 |
| Office hours | 2026-12-17 06:00 | 2026-12-16 13:00 |
| Office hours | 2026-12-31 09:00 | 2026-12-30 16:00 |
| Office hours | 2027-01-10 14:00 | 2027-01-09 21:00 |
| **Submission deadline** | **2027-01-13 04:00** | **2027-01-12 11:00** |
| Judging opens | 2027-01-28 08:00 | 2027-01-27 15:00 |
| Judging closes | 2027-02-04 08:00 | 2027-02-03 15:00 |
| Winners announced, approximately | 2027-02-09 05:00 | 2027-02-08 12:00 |

## GRID license and repository limits

Use the [official starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter)
only for this hackathon project during the permitted period. Its separate license governs the data.
Do not redistribute the files or extracts that preserve or reconstruct them, even on a private branch.
Keep them local and out of external services. Enable no-training and no-retention options on AI tools.

The [repository rules](../../AGENTS.md#1-the-data-rule-read-this-first) allow code, charts,
screenshots and small aggregates such as counts, rates and heatmap grids. Keep event records,
roster rows, databases and detailed replay traces out of Git, issues, PRs and public snapshots.

## Riot notices, branding and assets

- Display the full non-endorsement and trademark boilerplate from [Core Policies](https://developer.riotgames.com/policies/general) prominently in the product, with its actual name. The [repository notice](../../README.md#license) gives the wording. For fan work using Riot assets, include the separate notice in [Legal Jibber Jabber §6](https://www.riotgames.com/en/legal).
- Keep **VALORANT** out of the app name. Avoid Riot branding in domains and video search tags. Do not imply sponsorship or use Riot logos as product branding.
- Check each minimap, agent icon and ability graphic against [Riot's general](https://developer.riotgames.com/policies/general) and [game-specific](https://developer.riotgames.com/policies/game-specific) policies. Riot's VALORANT Public Content Catalog provides icons, text and minimaps for free non-commercial use under Riot policy; a community API cannot grant additional rights. Use only cleared footage, music and trademarks in the video. Do not republish a match broadcast or someone else's VOD.
- Keep the demo free and exclude betting, gambling and unofficial skill ratings. [Riot's game policy](https://developer.riotgames.com/docs/valorant#game-policy) requires registration for player-facing products even without an official API. Confirm applicability before public release. It also lists pre-match opponent-stat scouting as unapproved. The hackathon brief covers historical pro matches. Do not extend it to ranked-player lookup or assume Riot has granted an exemption.

## Organizer guidance

These are paraphrases of Cloud9 Discord announcements and general Q&A in 2026. They do not amend the official rules or grant third-party rights.

| Date | Clarification |
|---|---|
| Nov 18–Dec 5 | Judges can use a password-protected demo. Small aggregate snapshots can support a demo without local data uploads. Sending aggregated summaries to an LLM API to write explanations is permitted (keep raw GRID data out of external services). Organizers discussed showing individual actions in a demo; this repository keeps only aggregates. Entrants may submit multiple distinct projects. |
| Nov 18–Dec 5 | Junie is optional; using another AI tool alongside a JetBrains IDE or Air is permitted. Shared IDE files help verify tool use. Minimap and icon use depends on Riot policy. |
| Dec 4 | A finding for Cloud9's 2026 VCT or Game Changers team meets the audience requirement. The supplied [coverage](grid-data.md#coverage) includes only the latter for 2026. Do not publish the supplied GRID files. |
| Dec 7 | No replay files or denser tracking feed are available for the hackathon (a project adopted by Cloud9 may assume richer internal data later). GRID omits `player-used-ability` for some abilities (such as Phoenix's ultimate), leaving round-level state changes only. Organizers accepted game captures and match clips for demos subject to responsible rights clearance. |
| Dec 8 | Category 1 continues with unchanged requirements and judging, judged by Cloud9's VCT team manager (Johnny Pulatie). UI and game-level insights useful beyond a single roster remain valued. |
| Dec 11 | Entrants may use legally obtained external data if they identify the sources at submission. The team chose [GRID only for matches](data-sources.md). |

## Previous edition

[JetBrains' April 16, 2026 recap](https://blog.jetbrains.com/blog/2026/04/16/sky-s-the-limit-hackathon-180-projects-connecting-developers-and-esports/)
reports 2,293 registrations and 180 submissions for the [2025 edition](https://cloud9-25.devpost.com/project-gallery).
The category numbers changed between editions.

| 2025 award | Project |
|---|---|
| 1 · Coaching assistant | [C9 StratOS](https://devpost.com/software/c9-stratos) analyzed team and opponent performance with dashboards and map reports. |
| 2 · Automated scouting | [Spector](https://devpost.com/software/spector-a-valorant-and-league-of-legends-scouting-tool) covered map vetoes, compositions, heatmaps and 2D round playback. |
| 3 · Draft assistant | Cloud9 Draft Assistant |
| 4 · Event game | Junie's Arcade |
| Blog, video and Junie feedback | VLML, Synapse and Ascend, respectively |
