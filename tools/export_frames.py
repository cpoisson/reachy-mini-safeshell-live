"""Write site/data/<move>.frames.json: the predicted poses that the 3D robot of the page shows.

The rods and the closest points come from the rod model of reachy_mini_collisions_study and the exporter of
reachy-mini-safeshell-explained, both cloned next to this repository:

    PYTHONPATH=../reachy_mini_collisions_study:../reachy-mini-safeshell-explained/tools \
        uv run --with scipy --with coal python tools/export_frames.py

robot.glb and robot.json are copies of the explainer's (tools/export_robot.py there).
"""

import numpy as np
from export import OUT, write
from export_motion import pose_frames, world
from moves import MOVES, VERSIONS, load
from reachy_collision.rod_lip import RodLip

RIM = world(RodLip().band.reshape(-1, 3))
RIM = RIM[np.isfinite(RIM).all(1)]


def frames(s) -> dict:
    rows = np.array([[*t.antennas, t.body_yaw] for t in s.targets])
    head, rods = pose_frames(s.poses, rows, "head"), pose_frames(s.poses, rows, "rods")
    # The rod model has the shafts only. Where a head end is nearer, show that rod, and the point of the rim next to its end.
    for f, rod, at_end in zip(rods, s.rod, s.at_end):
        if at_end:
            top = np.reshape(f["top"], (6, 3))[rod]
            f["rod"], f["at"] = int(rod), RIM[np.linalg.norm(RIM - top, axis=1).argmin()].round(1).tolist()
    # One flat list per quantity: a third smaller than one object per frame.
    out = {k: [f[k] for f in rods] for k in ("head", "low", "top", "motors", "ant", "yaw", "rod")}
    for k, digits in (("head", 3), ("low", 1), ("top", 1), ("motors", 3), ("ant", 3)):
        out[k] = [np.round(v, digits).tolist() for v in out[k]]
    return {**out, "atHead": [f["at"] for f in head], "atRods": [f["at"] for f in rods]}


if __name__ == "__main__":
    for name in MOVES:
        m = load(name)
        write(OUT / f"{name}.frames.json", {v: frames(m.versions[v]) for v in VERSIONS})
        print(name, (OUT / f"{name}.frames.json").stat().st_size // 1000, "kB")
