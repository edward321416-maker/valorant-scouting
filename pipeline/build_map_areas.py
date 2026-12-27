"""Areas of the maps: which named area every place of a minimap belongs to (web/public/models/areas.json).

Riot's list of areas gives one point per area. On some maps that point is a corner of the area, not its middle, so the
nearest point often names the room next door. This script cuts the floor of the minimap into rooms instead: every
area grows from its middle over the floor, the widest places first, and stops at the doorways, where the floor is
narrow. Middles, and borders where two areas have no doorway between them, are placed by hand in pipeline/map_areas.json.

    python pipeline/build_map_areas.py --meta-dir <folder with maps.json> [--from <folder of <map>.png>] [--check <folder>]

Without --from it downloads each minimap (`displayIcon`) named in maps.json (valorant-api.com). Every name must be in
Riot's list; names of the list that are left out are printed. --check writes one picture per map with the areas drawn
over the minimap: look at them after a change. Minimaps and check pictures are Riot's art and never go into this
repository. No GRID data is used. Needs Pillow, NumPy and SciPy.
"""

import argparse
import colorsys
import heapq
import io
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(__file__).resolve().parent / "map_areas.json"
TARGET = REPO_ROOT / "web" / "public" / "models" / "areas.json"
MAP = 1024  # the pixels of a minimap; map_areas.json counts in them
WORK = 512  # the rooms are cut on this grid
SIZE = 256  # and stored on this one: a cell is about half a metre
WALL = 232  # floor is darker than this grey, walls are nearly white


def floor_of(im: Image.Image, not_floor: list) -> np.ndarray:
    a = np.asarray(im.convert("RGBA").resize((MAP, MAP))).astype(float)
    solid = (a[..., 3] > 128) & (a[..., :3].mean(-1) < WALL)
    k = MAP // WORK
    floor = solid.reshape(WORK, k, WORK, k).all((1, 3))
    for x0, y0, x1, y1 in not_floor:
        floor[y0 // k : y1 // k, x0 // k : x1 // k] = False
    return floor


def drawn(borders: list) -> np.ndarray:
    im = Image.new("1", (WORK, WORK), 0)
    d = ImageDraw.Draw(im)
    for line in borders:
        d.line([(line[i] * WORK / MAP, line[i + 1] * WORK / MAP) for i in range(0, len(line), 2)], fill=1, width=2)
    return np.asarray(im)


def clearance(free: np.ndarray) -> np.ndarray:
    """How far every free cell is from the nearest cell that is not free."""
    return distance_transform_edt(np.pad(free, 1))[1:-1, 1:-1]


def cut(floor: np.ndarray, middles: dict, borders: list) -> np.ndarray:
    """The index of the area of every cell of the working grid (also off the floor: the area of the nearest floor)."""
    free = floor & ~drawn(borders)
    wide = clearance(free)
    area = np.full(free.shape, -1)
    ys, xs = np.nonzero(free)
    queue, n = [], 0
    for i, places in enumerate(middles.values()):
        for px, py in places:
            k = np.argmin((xs - px * WORK / MAP) ** 2 + (ys - py * WORK / MAP) ** 2)
            y, x = ys[k], xs[k]
            for _ in range(14):  # a middle written beside a wall steps to the widest place nearby
                near = [(wide[b, a], b, a) for b in range(max(y - 1, 0), min(y + 2, WORK)) for a in range(max(x - 1, 0), min(x + 2, WORK)) if free[b, a]]
                best = max(near)
                if best[0] <= wide[y, x]:
                    break
                _, y, x = best
            if area[y, x] not in (-1, i):
                sys.exit(f"two areas start at the same place: {list(middles)[i]} and {list(middles)[area[y, x]]}")
            area[y, x] = i
            heapq.heappush(queue, (-1e9, n, y, x))
            n += 1
    while queue:
        _, _, y, x = heapq.heappop(queue)
        for b, a in ((y, x + 1), (y + 1, x), (y, x - 1), (y - 1, x)):
            if 0 <= b < WORK and 0 <= a < WORK and free[b, a] and area[b, a] < 0:
                area[b, a] = area[y, x]
                heapq.heappush(queue, (-wide[b, a], n, b, a))
                n += 1
    by, bx = distance_transform_edt(area < 0, return_distances=False, return_indices=True)
    return area[by, bx]


def label_place(mask: np.ndarray) -> list:
    """Where the name of an area is written: a wide place of it, near its middle, as minimap ratios."""
    wide = clearance(mask)
    ys, xs = np.nonzero(wide >= 0.8 * wide.max())
    ay, ax = np.nonzero(mask)
    k = np.argmin((xs - ax.mean()) ** 2 + (ys - ay.mean()) ** 2)
    return [round((xs[k] + 0.5) / WORK, 3), round((ys[k] + 0.5) / WORK, 3)]


def riot_names(meta: dict) -> set:
    """The names of a map's areas in Riot's list, written as the pipeline writes them (reminders/meta.mjs)."""
    names = {f"{c['superRegionName']} {c['regionName']}" for c in meta["callouts"] or []}
    return {n.replace("Attacker Side", "Attacker").replace("Defender Side", "Defender") for n in names}


def runs(grid: np.ndarray) -> list:
    """Row after row as pairs: the index of an area, how many cells it goes on."""
    flat = grid.ravel()
    starts = np.flatnonzero(np.r_[True, flat[1:] != flat[:-1]])
    lengths = np.diff(np.r_[starts, flat.size])
    return [int(v) for pair in zip(flat[starts], lengths) for v in pair]


def picture(im: Image.Image, floor: np.ndarray, area: np.ndarray, names: list, at: list) -> Image.Image:
    colours = np.array([[int(255 * c) for c in colorsys.hsv_to_rgb(i * 0.61803 % 1, 0.45, 0.92)] for i in range(len(names))] + [[34, 38, 46]], np.uint8)
    base = Image.fromarray(colours[np.where(floor, area, len(names))]).resize((MAP, MAP), Image.NEAREST)
    mini = np.asarray(im.convert("RGBA").resize((MAP, MAP))).astype(float)
    out = np.asarray(base).astype(float)
    line = (mini[..., 3] > 128) & (mini[..., :3].mean(-1) > 180)
    out[line] = 40
    big = np.asarray(Image.fromarray(area.astype(np.uint8)).resize((MAP, MAP), Image.NEAREST)).astype(int)
    on = np.asarray(Image.fromarray(floor).resize((MAP, MAP), Image.NEAREST))
    edge = np.zeros((MAP, MAP), bool)
    edge[1:] |= (big[1:] != big[:-1]) & on[1:] & on[:-1]
    edge[:, 1:] |= (big[:, 1:] != big[:, :-1]) & on[:, 1:] & on[:, :-1]
    out[edge] = (210, 0, 110)
    base = Image.fromarray(out.astype(np.uint8))
    d = ImageDraw.Draw(base)
    for name, (u, v) in zip(names, at):
        d.text((u * MAP, v * MAP), name, fill=(0, 0, 0), stroke_width=2, stroke_fill=(255, 255, 255), anchor="mm")
    return base


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--meta-dir", required=True, help="folder with valorant-api.com's maps.json")
    ap.add_argument("--from", dest="src", help="folder of <map>.png minimaps to use instead of downloading")
    ap.add_argument("--check", help="folder (outside the repository) for one picture per map to look at")
    a = ap.parse_args()

    check = Path(a.check).resolve() if a.check else None
    if check and (check == REPO_ROOT or REPO_ROOT in check.parents):
        sys.exit(f"Refusing to write pictures inside the repository: {check}")
    meta = json.loads((Path(a.meta_dir) / "maps.json").read_text(encoding="utf-8"))
    riot = {m["displayName"].lower(): m for m in meta.get("data", meta)}
    maps = {}
    for name, source in json.loads(SOURCE.read_text(encoding="utf-8"))["maps"].items():
        if a.src:
            im = Image.open(Path(a.src) / f"{name}.png")
        else:
            with urllib.request.urlopen(riot[name]["displayIcon"], timeout=60) as r:
                im = Image.open(io.BytesIO(r.read()))
        middles, known = source["middles"], riot_names(riot[name])
        if set(middles) - known:
            sys.exit(f"{name}: not in Riot's list of areas: {sorted(set(middles) - known)}")
        floor = floor_of(im, source.get("not_floor", []))
        area = cut(floor, middles, source.get("borders", []))
        names = list(middles)
        at = [label_place(floor & (area == i)) for i in range(len(names))]
        k = WORK // SIZE
        metres = round(1 / (100 * abs(riot[name]["xMultiplier"])), 2)  # a game unit is a centimetre
        maps[name] = {"metres": metres, "names": names, "at": at, "runs": runs(area[k // 2 :: k, k // 2 :: k])}
        if check:
            check.mkdir(parents=True, exist_ok=True)
            picture(im, floor, area, names, at).save(check / f"{name}.png")
        left_out = sorted(known - set(middles))
        print(f"{name}: {len(names)} areas" + (f", left out: {', '.join(left_out)}" if left_out else ""))
    rows = ",\n".join(f"{json.dumps(name)}:{json.dumps(m, separators=(',', ':'))}" for name, m in sorted(maps.items()))
    TARGET.write_text(f'{{"schema_version":1,"size":{SIZE},"maps":{{\n{rows}\n}}}}\n', encoding="utf-8", newline="\n")
    print(f"{TARGET.relative_to(REPO_ROOT)}: {TARGET.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
