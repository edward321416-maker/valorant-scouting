"""Draw one series' Haven player positions and spike plants on the official minimap,
to check the world-to-minimap transform by eye.

Usage: python -I plot_positions.py <data_root> <series_id> <minimap_png> <out_png>
The minimap comes from Riot's VALORANT Public Content Catalog (Maps/<map id>.png).
"""
import json
import sys
from compression import zstd
from PIL import Image, ImageDraw

HAVEN = {"xMultiplier": 7.5e-05, "yMultiplier": -7.5e-05, "xScalarToAdd": 1.09345, "yScalarToAdd": 0.642728}


def to_px(x, y, size, m=HAVEN):
    u = y * m["xMultiplier"] + m["xScalarToAdd"]
    v = x * m["yMultiplier"] + m["yScalarToAdd"]
    return u * size[0], v * size[1]


root, sid, minimap, out = sys.argv[1:5]
img = Image.open(minimap).convert("RGBA")
dots = Image.new("RGBA", img.size, (0, 0, 0, 0))
draw = ImageDraw.Draw(dots)
colors = {"attacker": (255, 80, 80, 90), "defender": (80, 170, 255, 90)}
plants = []
for line in zstd.open(f"{root}/val/events_{sid}_grid.jsonl.zst", "rt", encoding="utf-8"):
    for e in json.loads(line)["events"]:
        games = [g for g in (e.get("seriesState") or {}).get("games", [])
                 if (g.get("map") or {}).get("name") == "haven" and not g.get("finished")]
        for g in games:
            for t in g.get("teams", []):
                for p in t.get("players", []):
                    pos = p.get("position")
                    if pos:
                        px, py = to_px(pos["x"], pos["y"], img.size)
                        draw.ellipse([px - 2, py - 2, px + 2, py + 2], fill=colors.get(t.get("side"), (200, 200, 200, 90)))
        if e["type"] == "player-completed-plantBomb" and games:
            pos = ((e.get("actor") or {}).get("state") or {}).get("game", {}).get("position")
            if pos:
                plants.append(to_px(pos["x"], pos["y"], img.size))
for px, py in plants:
    draw.ellipse([px - 7, py - 7, px + 7, py + 7], outline=(255, 230, 0, 255), width=3)
Image.alpha_composite(img, dots).convert("RGB").save(out)
print("plants", len(plants))
