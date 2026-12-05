"""Scan every VALORANT ability supplement and summarize casts by agent, ability, map, event and quality.

Usage: python -I scan_supplements.py <data_root> <out_json>
Writes aggregate counts only (no raw rows).
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from compression import zstd

root, out_path = sys.argv[1], sys.argv[2]


def rows(name):
    with open(f"{root}/{name}", newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


series = {r["series_id"]: r for r in rows("val/series.csv")}
games = {r["game_id"]: r for r in rows("meta/games.csv") if r["title"] == "val"}
roster = {}
for r in rows("meta/rosters.csv"):
    if r["title"] == "val":
        roster[(r["game_id"], r["player_id"])] = r

agent_ability = defaultdict(Counter)          # agent -> ability|slot -> casts
ability_slot = {}
quality = Counter()
quality_by_group = defaultdict(Counter)       # VCT Americas 2025 vs others
casts_by_map_ability = defaultdict(Counter)   # (group, map) -> ability -> casts
team_casts = defaultdict(Counter)             # team -> ability -> casts
in_grid = Counter()
games_seen = defaultdict(set)                 # group -> game ids
missing_roster = 0
n = 0


def group_of(event):
    if event.startswith("VCT Americas"):
        return "VCT Americas 2025"
    if event.startswith("Game Changers NA") and "2026" in event:
        return "GC NA 2026"
    if event.startswith("Game Changers"):
        return "GC other"
    return event


for sid, s in series.items():
    sup = s.get("ability_supplement")
    if not sup:
        continue
    grp = group_of(s["event"])
    for line in zstd.open(f"{root}/{sup}", "rt", encoding="utf-8"):
        c = json.loads(line)
        n += 1
        ab = c.get("ability") or "?"
        slot = c.get("slot") or "?"
        ability_slot[ab] = slot
        quality[c.get("quality")] += 1
        quality_by_group[grp][c.get("quality")] += 1
        in_grid[c.get("in_grid")] += 1
        g = games.get(c.get("game_id"), {})
        mp = g.get("map", "?")
        games_seen[grp].add(c.get("game_id"))
        r = roster.get((c.get("game_id"), c.get("player_id")))
        if r is None:
            missing_roster += 1
            agent, team = "?", "?"
        else:
            agent, team = r["character_name"], r["team_name"]
        agent_ability[agent][f"{ab}|{slot}"] += 1
        casts_by_map_ability[f"{grp}|{mp}"][ab] += 1
        team_casts[team][ab] += 1

out = {
    "total_casts": n,
    "missing_roster": missing_roster,
    "in_grid": {str(k): v for k, v in in_grid.items()},
    "quality": dict(quality),
    "quality_by_group": {k: dict(v) for k, v in quality_by_group.items()},
    "games_by_group": {k: len(v) for k, v in games_seen.items()},
    "agent_ability": {a: dict(c.most_common()) for a, c in sorted(agent_ability.items())},
    "casts_by_map_ability": {k: dict(v.most_common()) for k, v in casts_by_map_ability.items()},
    "team_casts_cloud9": {t: dict(team_casts[t].most_common(15)) for t in ("Cloud9", "Cloud9 GC")},
}
json.dump(out, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("casts", n, "missing roster", missing_roster)
print("quality", dict(quality))
for k, v in quality_by_group.items():
    print(k, dict(v), "games", len(games_seen[k]))
