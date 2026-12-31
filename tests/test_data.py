"""The published data: every warning is there, and both versions differ only where SafeShell acts."""

import json
from pathlib import Path

import numpy as np
import pytest
from moves import MOVES, _filter, load

DATA = Path(__file__).parents[1] / "site" / "data"
MOVE_LIST = {m["id"]: m for m in json.loads((DATA / "moves.json").read_text())["moves"]}
ORIGINAL_HITS = {
    "side_to_side_sway": "The rods are", "boredom2": "The rods are", "dance2": "The head and rods are",
    "headbanger_combo": "The head and rods are", "lonely1": "The head is", "fear1": "The head is"}


def test_warnings():
    assert list(MOVE_LIST) == list(MOVES)
    for name, m in MOVE_LIST.items():
        who = ORIGINAL_HITS.get(name)
        expected = f"{who} predicted to hit the shell. Play anyway?" if who else None
        assert m["versions"]["original"]["warning"] == expected, name
        assert m["versions"]["safeshell"]["warning"] is None, name
        for v in m["versions"].values():  # the warning matches the published curves
            assert (v["warning"] is not None) == (v["rodsMin"] < 0 or (v["headMin"] < 0 and not m["rests"])), name


@pytest.mark.parametrize("name", MOVES)
def test_sequences(name):
    data = json.loads((DATA / f"{name}.json").read_text())
    fresh, moving = load(name), {}
    for version, motion in data.items():
        summary, targets = MOVE_LIST[name]["versions"][version], motion["set_target_data"]
        head = np.array([t["head"] for t in targets])
        assert len(motion["time"]) == len(targets) == len(summary["head"]) == len(summary["rods"])
        assert np.allclose(np.diff(motion["time"]), 0.02)
        assert np.allclose(head[[0, -1]], np.eye(4)) and targets[0]["body_yaw"] == targets[-1]["body_yaw"] == 0
        assert np.allclose(head, [t.head for t in fresh.versions[version].targets], atol=2e-6), "run tools/export.py"
        moving[version] = targets[summary["start"]:fresh.versions[version].end]
    a, b = moving.values()
    assert [t["antennas"] for t in a] == [t["antennas"] for t in b]
    # The page says that SafeShell does not change the moves without a contact.
    unchanged = MOVE_LIST[name]["label"] == "Clear"
    assert unchanged == (name in ("yeah_nod", "amazed1")) == np.allclose([t["head"] for t in a], [t["head"] for t in b], atol=1e-5)


def test_ruler():
    """At rest, the rods' figure is their distance: SafeShell's margins are not in it, so 0 is a contact."""
    p = _filter().predict_move(np.ascontiguousarray([np.eye(4)] * 50))
    assert np.allclose(p["rod_slack"], np.min(p["rod_c"], axis=1))
