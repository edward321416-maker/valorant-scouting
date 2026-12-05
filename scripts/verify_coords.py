"""Check that GRID world coordinates line up with Haven's minimap callouts.

Uses the valorant-api.com transform (axes swapped):
    u = world.y * xMultiplier + xScalarToAdd   (0..1 across the image)
    v = world.x * yMultiplier + yScalarToAdd   (0..1 down the image)
and reports, for one series, where round-start positions and spike plants land.

Usage: python -I verify_coords.py <data_root> <series_id>
"""
import json
import math
import sys
from collections import Counter
from compression import zstd

HAVEN = {"xMultiplier": 7.5e-05, "yMultiplier": -7.5e-05, "xScalarToAdd": 1.09345, "yScalarToAdd": 0.642728}
HAVEN_CALLOUTS = [  # (super region, region, x, y) from valorant-api.com/v1/maps
    ("A", "Garden", 3100.261, -4683.6016), ("A", "Link", 4244.4214, -10715.68),
    ("A", "Lobby", 3438.537, -6260.409), ("A", "Long", 6209.695, -6901.142),
    ("A", "Sewer", 3452.8735, -7915.7246), ("A", "Site", 6309.3076, -9225.703),
    ("A", "Tower", 6721.4043, -10472.5205), ("Attacker Side", "Spawn", 1741.7622, -2642.7925),
    ("B", "Back", 1966.1608, -10664.775), ("B", "Site", 1884.706, -9231.335),
    ("C", "Link", -87.761444, -10004.415), ("C", "Lobby", -1642.189, -5720.345),
    ("C", "Long", -3356.814, -5990.872), ("C", "Garage", 180.07678, -7999.5845),
    ("C", "Window", -10.126678, -8993.241), ("C", "Site", -2378.1328, -9010.557),
    ("C", "Cubby", -2119.7693, -6561.603), ("Defender Side", "Spawn", 2946.3042, -12714.707),
    ("Mid", "Doors", 151.11594, -6262.9155), ("Mid", "Courtyard", 1822.1299, -6712.6875),
    ("Mid", "Window", 1950.2218, -5567.912),
]


def to_minimap(x, y, m=HAVEN):
    return y * m["xMultiplier"] + m["xScalarToAdd"], x * m["yMultiplier"] + m["yScalarToAdd"]


def nearest(x, y):
    best = min(HAVEN_CALLOUTS, key=lambda c: math.hypot(c[2] - x, c[3] - y))
    return f"{best[0]} {best[1]}", math.hypot(best[2] - x, best[3] - y)


root, sid = sys.argv[1], sys.argv[2]
start_pos = Counter()
plants = Counter()
plant_dist = []
us, vs = [], []
for line in zstd.open(f"{root}/val/events_{sid}_grid.jsonl.zst", "rt", encoding="utf-8"):
    for e in json.loads(line)["events"]:
        games = (e.get("seriesState") or {}).get("games", [])
        # only the game being played now: full states also carry finished maps
        haven = [g for g in games if (g.get("map") or {}).get("name") == "haven" and not g.get("finished")]
        if e["type"] == "round-ended-freezetime" and haven:
            for t in haven[-1].get("teams", []):
                for p in t.get("players", []):
                    pos = p.get("position")
                    if pos:
                        u, v = to_minimap(pos["x"], pos["y"])
                        us.append(u); vs.append(v)
                        start_pos[(t.get("side"), nearest(pos["x"], pos["y"])[0])] += 1
        if e["type"] == "player-completed-plantBomb":
            pos = ((e.get("actor") or {}).get("state") or {}).get("game", {}).get("position")
            if pos and haven:
                name, d = nearest(pos["x"], pos["y"])
                plants[name] += 1
                plant_dist.append(d)

print("minimap u range", round(min(us), 3), round(max(us), 3), "v range", round(min(vs), 3), round(max(vs), 3))
print("positions at end of freeze time (side, nearest callout):")
for k, n in start_pos.most_common(8):
    print("  ", k, n)
print("spike plants by nearest callout:", dict(plants))
if plant_dist:
    print("plant distance to nearest callout (m): median", round(sorted(plant_dist)[len(plant_dist) // 2] / 100, 1))
