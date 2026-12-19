# Data sources and licensing decisions

Summary of match data, game metadata and external sources evaluated for the project.

## Team decision (2026-12-20)

- **Match data:** use the official **GRID hackathon starter dataset only**. See [grid-data.md](grid-data.md) and [decisions.md](../decisions.md).
- **External data:** use static game metadata from **valorant-api.com only** (map minimap transforms, callout coordinates, agent and weapon definitions).
- **Not used:** external match-statistics sources (**VLR.gg**, **THESPIKE** and **Kaggle** datasets scraped from VLR.gg) are excluded because their terms prohibit automated collection or reuse without written permission.

Although organizers confirmed on 2026-12-11 that legally obtained external data may be used if
credited at submission, the starter dataset's 1,983 valid games (including 444 GC NA 2025–2026
games and 265 VCT Americas 2025 games) are sufficient to compute team tendencies and league
baselines without third-party match scrapes.

## Context: Cloud9 VALORANT in late 2026

Public news and official hackathon updates relevant to dataset coverage:

- **2026-10-19:** Cloud9 lost its VCT partnership spot for 2027–2028 ([THESPIKE](https://www.thespike.gg/valorant/news/cloud9-loses-vct-partnership-spot-for-2027-season/9054)).
- **2026-11-19:** Cloud9 released its Game Changers roster ([Strafe](https://www.strafe.com/news/read/cloud9-releases-valorant-game-changers-roster-and-steps-away-for-now/)).
- **2026-12-04:** Cloud9 announced its exit from competitive VALORANT, leaving the door open for a future return ([Strafe](https://www.strafe.com/news/read/cloud9-exit-competitive-valorant-citing-financial-challenges/), [Insider Gaming](https://insider-gaming.com/cloud9-leaves-valorant-six-weeks-after-claiming-itd-stay/)).
- **2026-12-08 (Discord announcement):** organizers confirmed Category 1 proceeds on schedule with unchanged requirements and judging, judged by Cloud9 VCT team manager Johnny Pulatie, and noted that UI and game-level insights useful beyond a single roster remain valued.

## Official hackathon dataset (used)

- **GRID starter repository** (`cloud9esports/stl-hackathon-2026-grid-starter`, last commit 2026-11-21): 1,983 valid VALORANT games across VCT Americas 2025 (265; Cloud9 VCT 45), Masters Toronto 2025 (57), GC NA 2025 (268), GC NA 2026 (176; Cloud9 GC 21 in Stage 2) and other regional GC events (1,217).
- **Patch metadata:** `meta/games.csv` records the tournament patch for every map (`10.00`–`13.05`). Tournament matches stay on fixed patches, so this column is more accurate than public patch release dates.
- **2026 VCT gap:** VCT 2026 main-league matches are not in the starter dataset.
- **License:** hackathon use only; never commit, copy or redistribute the files or raw extracts (see [AGENTS.md](../../AGENTS.md#1-the-data-rule-read-this-first)).

## Game metadata

| Source | Status | Contents | Conditions and limits |
|---|---|---|---|
| **[valorant-api.com](https://valorant-api.com/v1/maps)** | **Used** | Checked at patch `13.11` (2026-12-12): map minimap icons, coordinate transform constants and named callout coordinates (e.g., Haven 21, Lotus 28, Summit 24); 30 agents (role, icons, 4 abilities — no credit costs or charge counts); 21 weapons (credit price, category, fire rate, magazine size, damage falloff) | Free, no API key required. Unofficial community API; Riot assets remain subject to [Riot policies](https://developer.riotgames.com/policies/general). |
| **Riot Public Content Catalog** | Evaluated | Official Riot archive (release `08.09`, May 2024, ~510 MB): 1024×1024 minimap PNGs, identical coordinate transform parameters, agent/ability/weapon assets | Free for non-commercial use under Riot policy, but stops at patch `8.09` and lacks newer maps and agents (such as Corrode). |
| **Riot Patch Notes** | Reference only | Public patch release dates (`12.10` on 2026-05-27 through `13.11` on 2026-12-01) and balance changes | Public reference; GRID `games.csv` already carries the exact patch per game. |
| **VCT / GC 2026 rulebooks** | Reference only | Map veto order, timeout rules and coach communication windows | Summarized in [coach-needs.md](coach-needs.md). |
| **[Riot Official VALORANT API](https://developer.riotgames.com/docs/valorant)** | **Not usable** | Content, ranked match, leaderboard and status endpoints only — **no esports or pro-match endpoints** | Personal keys are not issued for VALORANT; match data requires a production key and player RSO consent; Riot's Dec 2026 developer notice cited application queues over 12 months. |

Note on Riot's game policy ([developer.riotgames.com/docs/valorant#game-policy](https://developer.riotgames.com/docs/valorant#game-policy)):
the policy lists pre-match opponent-stat scouting as unapproved for Riot API apps targeting
ranked matchmaking, and forbids betting or unofficial MMR/ELO calculators. This project uses
the hackathon's historical pro dataset from GRID and does not pull ranked player data.

## External match-statistics sources (not used)

| Source | What it offers | Why not used |
|---|---|---|
| **VLR.gg** ([terms](https://www.vlr.gg/terms), updated 2025-09-16) | Match pages, vetoes, economy tabs, round logs, player stats, VOD links | Terms limit use to personal, non-commercial browsing and prohibit automated access, scraping or systematic database collection without written permission. Manual human browsing only; no data imported. |
| **vlrggapi** (unofficial GitHub project) | Programmatic wrapper over VLR.gg pages | Code is MIT, but running it performs automated scraping prohibited by VLR.gg's terms. |
| **Kaggle "Valorant Champion Tour 2021–2026 Data"** | 1.56 GB (136 files) of VCT stats scraped from VLR.gg | Marked MIT on Kaggle, but derived from automated VLR.gg scraping, conflicting with VLR.gg terms and the hackathon's legally-obtained-data requirement. |
| **[THESPIKE](https://www.thespike.gg/valorant-stats)** | Pro-only map, agent, composition, team and player stat tables | Terms prohibit crawling, scraping and derivative works. |
| **Liquipedia** | Roster history, tournament results, vetoes and VOD links | Content is CC-BY-SA 3.0 (with attribution), but automated HTML scraping is prohibited and LiquipediaDB API requires approval. |
| **rib.gg** | Formerly offered pro 2D replays and match stats | Current operating status unclear (shutdown notices and 2026 pages coexist). |
| **bo3.gg** | Match statistics | Returned HTTP 403 during evaluation; not inspected. |
| **IEEE DataPort 2024 VCT dataset** | 1,301 rounds from 2024 Pacific/EMEA | Outdated season and too small. |

## Broadcast video (demo reference only)

- **Official GC NA 2026 broadcasts:** VALORANT Americas (YouTube and Twitch), with Raidiant carrying overflow observer streams on concurrent match days ([Riot announcement](https://valorantesports.com/news/verizon-valorant-game-changers-na-2026-stage-2-main-event-lan-finals-information)).
- **Hackathon guidance (2026-12-07):** organizers stated that short match clips and self-recorded gameplay are acceptable in the 3-minute submission video if copyrighted material is used responsibly. Riot's [Legal Jibber Jabber](https://www.riotgames.com/en/legal) prohibits republishing full broadcasts or others' VODs.

## Unavailable data

- **Replay files and high-frequency tracking feeds:** confirmed unavailable by organizers on 2026-12-07; VALORANT's PC replay system (Patch 11.06) does not export or share pro VCT/GC matches.
- **Projectile landing points, placed-utility coordinates and lineup aim points:** not recorded in GRID.
- **Map collision geometry and line-of-sight meshes:** extracting game-client files risks violating Riot policy.
- **Voice communications, scrims and internal team documents:** private to teams.
- **VALORANT Data Portal:** restricted to VCT partner teams (not accessible for this hackathon).
