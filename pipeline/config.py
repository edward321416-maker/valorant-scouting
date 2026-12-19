"""Where the GRID hackathon data lives.

The data is licensed and must never be copied into this repository. Code in pipeline/ finds it
through ``data_dir()`` instead of hard-coding a path.

Resolution order:
1. the ``STL_DATA_DIR`` environment variable, if it is set;
2. otherwise ``../stl-hackathon-2026-grid-starter`` (the data repo cloned next to this one).

A relative path is resolved against the repository root, not the current working directory,
so the result is the same wherever a script is started from.

Check your setup:  python pipeline/config.py
"""

import os
from pathlib import Path

DEFAULT_DATA_DIR = "../stl-hackathon-2026-grid-starter"
REPO_ROOT = Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    """Return the folder that holds val/, lol/, meta/ and val-ability-supplements/."""
    raw = os.environ.get("STL_DATA_DIR") or DEFAULT_DATA_DIR
    path = Path(raw).expanduser()
    if not path.is_absolute():
        path = REPO_ROOT / path
    path = path.resolve()
    if not path.is_dir():
        raise FileNotFoundError(
            f"GRID data folder not found: {path}\n"
            "Clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter next to this repository,\n"
            "or point the STL_DATA_DIR environment variable at your copy. See CONTRIBUTING.md."
        )
    return path


if __name__ == "__main__":
    print(data_dir())
