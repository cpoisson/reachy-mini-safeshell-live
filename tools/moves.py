"""The demo's moves, in both versions, with the predicted gaps of the head and the rods.

A `Sequence` is everything the robot does after neutral: neutral to the first frame, the move, back to neutral.
The prediction covers the whole sequence and includes the motors' lag and overshoot. `safeshell.check()` is not
enough for the warning: it reads commanded head poses only, so it misses the rods and the overshoot.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
import reachy_mini
import reachy_mini_safeshell as safeshell
from reachy_mini.reachy_mini import INIT_ANTENNAS_JOINT_POSITIONS
from reachy_mini.utils.interpolation import linear_pose_interpolation
from reachy_mini_safeshell._core._ext import native
from reachy_mini_safeshell._core.frames import world_to_body
from reachy_mini_safeshell._core.geometry import get_profile

RATE = 50.0
# Peak speeds between neutral and a move. The head may come within 6 mm of the shell at up to 20 mm/s.
PEAK_M_S, PEAK_RAD_S = 0.018, math.radians(30)
MIN_TRAVEL_S = 1.0
ROD_RADIUS = 2.5  # mm: a gap is measured from the surface of a rod

MOVES = {
    "yeah_nod": ("dance:yeah_nod", "Nod"),
    "amazed1": ("emo:amazed1", "Amazed"),
    "side_to_side_sway": ("dance:side_to_side_sway", "Sway"),
    "boredom2": ("emo:boredom2", "Bored"),
    "dance2": ("emo:dance2", "Dance"),
    "headbanger_combo": ("dance:headbanger_combo", "Headbang"),
    "lonely1": ("emo:lonely1", "Lonely"),
    "fear1": ("emo:fear1", "Fear"),
    "waiting": ("emo:waiting", "Waiting"),
}
VERSIONS = ("safeshell", "original")


@dataclass
class Target:
    head: np.ndarray  # 4x4, world frame
    body_yaw: float
    antennas: tuple[float, float]


NEUTRAL = Target(np.eye(4), 0.0, tuple(map(float, INIT_ANTENNAS_JOINT_POSITIONS)))


@dataclass
class Sequence:
    targets: list[Target]
    start: int  # first frame of the move
    end: int  # one past its last frame
    head_mm: np.ndarray  # predicted gap between the head and the shell
    rods_mm: np.ndarray  # predicted gap between the nearest rod and the rim, with the rods' head ends; negative: contact
    rod: np.ndarray  # the nearest rod, 0 to 5
    at_end: np.ndarray  # whether its head end is the nearest part
    poses: np.ndarray  # predicted head poses, in the frame that turns with the body

    @property
    def head_min(self) -> float:
        return float(self.head_mm.min())

    @property
    def rods_min(self) -> float:
        return float(self.rods_mm.min())


@dataclass
class DemoMove:
    id: str
    title: str
    rests: bool  # a slow contact, which SafeShell keeps
    versions: dict[str, Sequence]

    def hits(self, version: str) -> list[str]:
        s = self.versions[version]
        return (["head"] if s.head_min < 0 and not self.rests else []) + (["rods"] if s.rods_min < 0 else [])

    def warning(self, version: str) -> str | None:
        hits = self.hits(version)
        return f"The {' and '.join(hits)} are predicted to hit the shell. Play anyway?".replace(
            "The head are", "The head is") if hits else None

    @property
    def label(self) -> str:
        if self.rests:
            return "Rests"
        return {"": "Clear", "head": "Head", "rods": "Rods", "head+rods": "Head + rods"}["+".join(self.hits("original"))]


def travel(a: Target, b: Target) -> list[Target]:
    """Minimum-jerk path from a to b at RATE, both ends included, under the peak speeds."""
    distance = float(np.linalg.norm(b.head[:3, 3] - a.head[:3, 3]))
    cosine = (np.trace(a.head[:3, :3].T @ b.head[:3, :3]) - 1) / 2
    angle = max(math.acos(float(np.clip(cosine, -1, 1))), abs(b.body_yaw - a.body_yaw))
    # A minimum-jerk path peaks at 1.875 times its mean speed.
    seconds = max(MIN_TRAVEL_S, 1.875 * distance / PEAK_M_S, 1.875 * angle / PEAK_RAD_S)
    out = []
    for x in np.linspace(0, 1, math.ceil(seconds * RATE) + 1):
        s = float(x**3 * (10 - 15 * x + 6 * x * x))
        out.append(Target(linear_pose_interpolation(a.head, b.head, s), a.body_yaw + s * (b.body_yaw - a.body_yaw),
                          tuple(p + s * (q - p) for p, q in zip(a.antennas, b.antennas))))
    return out


def frames(tr) -> list[Target]:
    """The trajectory at RATE. A missing frame repeats the last one."""
    if len(tr.t) > 1 and not np.allclose(np.diff(tr.t), 1 / RATE, atol=1e-4):
        raise ValueError(f"{tr.name} is not sampled at {RATE:g} Hz")
    out, antennas = [], NEUTRAL.antennas
    for k in range(len(tr)):
        if tr.missing is not None and tr.missing[k]:
            if out:
                out.append(out[-1])
            continue
        if tr.antennas[k] is not None:
            antennas = tuple(map(float, tr.antennas[k]))
        out.append(Target(np.array(tr.head[k], float), float(tr.body_yaw[k]), antennas))
    return out


@lru_cache(1)
def _filter():
    return native.PredictiveFilter(get_profile("pollen-fine").native(), str(Path(reachy_mini.__file__).parent))


def rod_gaps(p) -> np.ndarray:
    """Per frame of a prediction, the gaps to the rim of the six shafts, then of the six head ends [mm].

    Not `rod_slack`: SafeShell's margins and its allowance for speed are in it, so 0 would not be a contact.
    """
    ends = [_filter().rod_ends(np.ascontiguousarray(pose)) for pose in p["rod_poses"]]
    return np.hstack([np.asarray(p["rod_c"], float) - ROD_RADIUS, np.array(ends, float)])


def sequence(tr) -> Sequence:
    move = frames(tr)
    lead, back = travel(NEUTRAL, move[0])[:-1], travel(move[-1], NEUTRAL)[1:]
    targets = lead + move + back
    p = _filter().predict_move(np.ascontiguousarray([world_to_body(t.head, t.body_yaw) for t in targets]))
    head, parts = np.asarray(p["head"], float), rod_gaps(p)
    rods, nearest = parts.min(1), parts.argmin(1)
    if not (len(head) == len(rods) == len(targets) and np.isfinite(head).all() and np.isfinite(rods).all()):
        raise ValueError(f"{tr.name}: the prediction is incomplete")
    return Sequence(targets, len(lead), len(lead) + len(move), head, rods, nearest % 6, nearest > 5,
                    np.array(p["poses"], float))


def load(move_id: str) -> DemoMove:
    source, title = MOVES[move_id]
    tr = safeshell.load(source)
    rests = not safeshell.check(tr).ok and safeshell.check(tr, allow_retract=True).ok
    return DemoMove(move_id, title, rests, {"original": sequence(tr), "safeshell": sequence(safeshell.adjust(tr))})
