"""Map pictures for the match-prep page: 960x540 webp copies of the game's loading-screen art (optional step).

The art is Riot's, so it never goes into this repository: the copies go to <matches folder>/art/<map>.webp, which the
dev server serves at /prep-data/art/<map>.webp. Without them the page uses the full picture from valorant-api.com.

    python pipeline/build_map_art.py --meta-dir <folder with maps.json> --out <matches folder> [--from <folder of <map>.png>]

Takes the maps named in <matches folder>/matches.json (every map with a picture when there is no list). Without
--from it downloads each `splash` named in maps.json (valorant-api.com). Needs Pillow.
"""

import argparse
import io
import json
import sys
import urllib.request
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
SIZE = (960, 540)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--meta-dir", required=True, help="folder with valorant-api.com's maps.json")
    ap.add_argument("--out", required=True, help="the matches folder (PREP_DATA_DIR); pictures go to its art/")
    ap.add_argument("--from", dest="src", help="folder of <map>.png to use instead of downloading")
    a = ap.parse_args()

    out = Path(a.out).resolve()
    if out == REPO_ROOT or REPO_ROOT in out.parents:
        sys.exit(f"Refusing to write inside the repository: {out}")
    maps = json.loads((Path(a.meta_dir) / "maps.json").read_text(encoding="utf-8"))
    splash = {m["displayName"].lower(): m.get("splash") for m in maps.get("data", maps) if m.get("splash")}
    listed = out / "matches.json"
    wanted = sorted({n for m in json.loads(listed.read_text(encoding="utf-8")) for n in m["maps"]}) if listed.exists() else sorted(splash)

    (out / "art").mkdir(parents=True, exist_ok=True)
    total = 0
    for name in wanted:
        if a.src:
            path = Path(a.src) / f"{name}.png"
            if not path.exists():
                print(f"{name}: no {path.name} in --from, skipped")
                continue
            im = Image.open(path)
        elif name in splash:
            with urllib.request.urlopen(splash[name], timeout=60) as r:
                im = Image.open(io.BytesIO(r.read()))
        else:
            print(f"{name}: no picture in maps.json, skipped")
            continue
        target = out / "art" / f"{name}.webp"
        im.convert("RGB").resize(SIZE, Image.LANCZOS).save(target, "WEBP", quality=78, method=6)
        total += target.stat().st_size
        print(f"{name}: {target.stat().st_size // 1024} KB")
    print(f"{out / 'art'}: {total // 1024} KB in all")
    return 0


if __name__ == "__main__":
    sys.exit(main())
