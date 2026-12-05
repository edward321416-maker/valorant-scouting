"""Probe the structure of one GRID VALORANT series feed: event types and example shapes.

Usage: python -I probe_series.py <data_root> <series_id>
"""
import json
import sys
from collections import Counter
from compression import zstd

root, sid = sys.argv[1], sys.argv[2]
path = f"{root}/val/events_{sid}_grid.jsonl.zst"

KEY_TYPES = [
    "player-used-ability", "player-killed-player", "player-damaged-player",
    "game-started-round", "game-ended-round", "round-started-freezetime", "round-ended-freezetime",
    "player-purchased-item", "player-pickedUp-item", "player-dropped-item",
    "player-completed-plantBomb", "team-won-round",
]


def shape(o, depth=0, max_depth=3):
    """Compact structural description: dict keys with child shapes, list length and first item."""
    if depth >= max_depth:
        return type(o).__name__
    if isinstance(o, dict):
        return {k: shape(v, depth + 1, max_depth) for k, v in list(o.items())[:40]}
    if isinstance(o, list):
        return [len(o), shape(o[0], depth + 1, max_depth)] if o else [0]
    if isinstance(o, str):
        return o[:40]
    return o


counts = Counter()
examples = {}
full_state_example = None
n_env = 0
for line in zstd.open(path, "rt", encoding="utf-8"):
    env = json.loads(line)
    n_env += 1
    for e in env["events"]:
        t = e["type"]
        counts[t] += 1
        if t in KEY_TYPES and t not in examples:
            ex = {k: v for k, v in e.items() if k not in ("seriesState",)}
            ex["seriesState_keys"] = list((e.get("seriesState") or {}).keys())
            examples[t] = ex
        if full_state_example is None and e.get("includesFullState") and t == "round-ended-freezetime":
            full_state_example = e["seriesState"]

print("envelopes:", n_env)
print("event types:")
for t, c in counts.most_common():
    print(f"  {c:7d}  {t}")

for t in KEY_TYPES:
    if t in examples:
        print(f"\n=== {t}")
        print(json.dumps(shape(examples[t], max_depth=5), ensure_ascii=False)[:3500])

if full_state_example:
    print("\n=== full seriesState at round-ended-freezetime (shape)")
    g = full_state_example["games"][-1]
    print("game keys:", list(g.keys()))
    print("map:", json.dumps(g.get("map"), ensure_ascii=False)[:600])
    t0 = g["teams"][0]
    print("team keys:", list(t0.keys()))
    p0 = t0["players"][0]
    print("player keys:", list(p0.keys()))
    print("player example:", json.dumps(shape(p0, max_depth=4), ensure_ascii=False)[:3000])
    segs = g.get("segments") or []
    if segs:
        print("segment keys:", list(segs[-1].keys()))
        print("segment example:", json.dumps(shape(segs[-1], max_depth=4), ensure_ascii=False)[:1500])
