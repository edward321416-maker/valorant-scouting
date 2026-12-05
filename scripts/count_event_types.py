"""Count GRID event types across every VALORANT series feed (aggregate counts only).

Usage: python -I count_event_types.py <data_root> <out_json>
"""
import csv
import json
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from compression import zstd


def count(path):
    c = Counter()
    with zstd.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            for e in json.loads(line)["events"]:
                c[e["type"]] += 1
    return c


if __name__ == "__main__":
    root, out_path = sys.argv[1], sys.argv[2]
    with open(f"{root}/val/series.csv", newline="", encoding="utf-8") as f:
        paths = [f"{root}/{r['file']}" for r in csv.DictReader(f)]
    total, files_with = Counter(), Counter()
    with ProcessPoolExecutor() as pool:
        for c in pool.map(count, paths, chunksize=8):
            total.update(c)
            files_with.update(c.keys())
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"series": len(paths),
                   "types": {t: {"events": n, "series": files_with[t]} for t, n in total.most_common()}},
                  f, indent=1)
    print("series", len(paths), "event types", len(total), "events", sum(total.values()))
