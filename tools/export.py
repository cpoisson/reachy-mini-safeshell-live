"""Write site/data/: the list of moves with their predicted gaps, and one file per move with both versions.

    uv run python tools/export.py

Each version is the whole sequence the robot plays: neutral, the move, neutral. The format of `play` is the one the
robot's daemon reads (`RecordedMove`).
"""

import json
from importlib.metadata import version
from pathlib import Path

from moves import MOVES, RATE, VERSIONS, load

OUT = Path(__file__).parents[1] / "site" / "data"


def play(s) -> dict:
    return {"time": [round(k / RATE, 3) for k in range(len(s.targets))],
            "set_target_data": [{"head": t.head.round(6).tolist(), "antennas": [round(a, 5) for a in t.antennas],
                                 "body_yaw": round(t.body_yaw, 6)} for t in s.targets]}


def summary(m) -> dict:
    return {"id": m.id, "title": m.title, "label": m.label, "rests": m.rests, "changed": m.changed,
            "note": "The head rests on the shell." if m.rests else None,
            "versions": {v: {"head": s.head_mm.round(1).tolist(), "rods": s.rods_mm.round(1).tolist(), "start": s.start,
                             "headMin": round(s.head_min, 1), "rodsMin": round(s.rods_min, 1), "warning": m.warning(v)}
                         for v, s in ((v, m.versions[v]) for v in VERSIONS)}}


def write(path: Path, data) -> None:
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    moves = [load(name) for name in MOVES]
    for m in moves:
        write(OUT / f"{m.id}.json", {v: play(m.versions[v]) for v in VERSIONS})
        print(m.id, m.label)
    write(OUT / "moves.json", {"rate": RATE, "safeshell": version("reachy-mini-safeshell"),
                               "moves": [summary(m) for m in moves]})


if __name__ == "__main__":
    main()
