"""Describe the shape of one VALORANT series feed: envelope/event keys, the full seriesState tree
(keys and value types only, no values), and which event types carry player positions.

Usage: python -I schema_probe.py <data_root> <series_id> <out_txt>
"""
import json
import sys
from collections import Counter, defaultdict
from compression import zstd

root, sid, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
path = f"{root}/val/events_{sid}_grid.jsonl.zst"


def kind(v):
    if isinstance(v, dict):
        return "object"
    if isinstance(v, list):
        return "list"
    if isinstance(v, bool):
        return "bool"
    if isinstance(v, (int, float)):
        return "number"
    if v is None:
        return "null"
    return "string"


def tree(o, prefix, out, seen):
    """Record every key path with the value types seen there. Lists are merged into `[]`."""
    if isinstance(o, dict):
        for k, v in o.items():
            p = f"{prefix}.{k}" if prefix else k
            seen[p].add(kind(v))
            tree(v, p, out, seen)
    elif isinstance(o, list):
        for item in o[:50]:
            tree(item, prefix + "[]", out, seen)


env_keys, event_keys = Counter(), Counter()
state_paths = defaultdict(set)
actor_paths = defaultdict(lambda: defaultdict(set))
pos_in_actor = Counter()
pos_in_state = Counter()
type_counts = Counter()
full_types = Counter()
first_full = None

for line in zstd.open(path, "rt", encoding="utf-8"):
    env = json.loads(line)
    env_keys.update(env.keys())
    for e in env["events"]:
        t = e["type"]
        type_counts[t] += 1
        event_keys.update(e.keys())
        if e.get("includesFullState") and e.get("seriesState"):
            full_types[t] += 1
            tree(e["seriesState"], "", None, state_paths)
            if first_full is None:
                first_full = t
        if len(actor_paths[t]) < 400:
            tree({"actor": e.get("actor"), "target": e.get("target")}, "", None, actor_paths[t])
        a = (e.get("actor") or {}).get("state") or {}
        if "position" in a or "position" in ((e.get("actor") or {}).get("stateDelta") or {}):
            pos_in_actor[t] += 1
        for g in (e.get("seriesState") or {}).get("games", []):
            for tm in g.get("teams", []):
                if any("position" in p for p in tm.get("players", [])):
                    pos_in_state[t] += 1
                    break

with open(out_path, "w", encoding="utf-8") as f:
    f.write(f"envelope keys: {dict(env_keys)}\nevent keys: {dict(event_keys)}\n\n")
    f.write("event types (count / full-state count / actor has position / seriesState has player position):\n")
    for t, c in type_counts.most_common():
        f.write(f"  {t}: {c} / {full_types[t]} / {pos_in_actor[t]} / {pos_in_state[t]}\n")
    f.write("\nfull seriesState paths:\n")
    for p in sorted(state_paths):
        f.write(f"  {p}: {'|'.join(sorted(state_paths[p]))}\n")
    for t in ("player-used-ability", "player-killed-player", "player-damaged-player", "player-completed-plantBomb", "team-won-round"):
        f.write(f"\nactor/target paths for {t}:\n")
        for p in sorted(actor_paths[t]):
            if p.count(".") <= 4:
                f.write(f"  {p}: {'|'.join(sorted(actor_paths[t][p]))}\n")
print("done", sum(type_counts.values()))
