"""Summarize the VALORANT metadata: games per map and team, Cloud9 records and sentinel picks.

Usage: python -I meta_overview.py <data_root> <out_json>
Reads only the CSV tables (val/series.csv, meta/*.csv) and writes aggregate counts.
"""
import csv
import json
import sys
from collections import Counter, defaultdict

root, out_path = sys.argv[1], sys.argv[2]

SENTINELS = {"cypher", "killjoy", "chamber", "deadlock", "vyse", "sage", "veto"}  # rosters use lowercase names


def rows(name):
    with open(f"{root}/{name}", newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def group_of(event):
    if event.startswith("VCT Americas"):
        return "VCT Americas 2025"
    if event.startswith("VALORANT Masters"):
        return "Masters Toronto 2025"
    if event.startswith("Game Changers NA") and "2026" in event:
        return "GC NA 2026"
    if event.startswith("Game Changers NA"):
        return "GC NA 2025"
    if event.startswith("Game Changers"):
        return "GC other"
    return event


series = {r["series_id"]: r for r in rows("val/series.csv")}
games = [
    g for g in rows("meta/games.csv")
    if g["title"] == "val" and g["finished"] == "True" and g["session_valid"] == "True"
    and g["series_id"] in series
]
game_ids = {g["game_id"] for g in games}
group_by_game = {g["game_id"]: group_of(series[g["series_id"]]["event"]) for g in games}

maps = defaultdict(Counter)            # group -> map -> games
team_games = defaultdict(Counter)      # group -> team -> games
team_maps = defaultdict(Counter)       # team -> map -> games
team_record = defaultdict(lambda: [0, 0])
for g in games:
    grp = group_by_game[g["game_id"]]
    maps[grp][g["map"]] += 1
    maps["ALL"][g["map"]] += 1
    for side in ("team1", "team2"):
        name = g[f"{side}_name"]
        team_games[grp][name] += 1
        team_maps[name][g["map"]] += 1
        team_record[name][0 if g["winner_team_id"] == g[f"{side}_id"] else 1] += 1

map_of = {g["game_id"]: g["map"] for g in games}
sentinels = defaultdict(Counter)       # map -> sentinel agent -> picks
agent_picks = Counter()
for r in rows("meta/rosters.csv"):
    if r["title"] != "val" or r["game_id"] not in game_ids:
        continue
    agent_picks[r["character_name"]] += 1
    if r["character_name"] in SENTINELS:
        sentinels[map_of[r["game_id"]]][r["character_name"]] += 1

out = {
    "valid_games": len(games),
    "games_by_group": {k: sum(v.values()) for k, v in maps.items() if k != "ALL"},
    "maps_by_group": {k: dict(v.most_common()) for k, v in maps.items()},
    "top_teams_by_group": {k: dict(v.most_common(12)) for k, v in team_games.items()},
    "cloud9": {
        t: {"record_w_l": team_record[t], "maps": dict(team_maps[t].most_common())}
        for t in ("Cloud9", "Cloud9 GC") if t in team_record
    },
    "agent_picks": dict(agent_picks.most_common()),
    "sentinel_picks_by_map": {m: dict(c.most_common()) for m, c in sorted(sentinels.items())},
}
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("valid games", len(games))
for k, v in out["games_by_group"].items():
    print(f"  {k}: {v}")
