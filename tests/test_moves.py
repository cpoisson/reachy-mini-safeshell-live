import math
from itertools import pairwise

import numpy as np

from reachy_mini_safeshell_live.moves import PEAK_M_S, PEAK_RAD_S, RATE, Target, travel

HITS = {"side_to_side_sway": ["rods"], "boredom2": ["rods"], "dance2": ["head", "rods"],
        "headbanger_combo": ["head", "rods"], "lonely1": ["head"], "fear1": ["head"]}


def test_every_predicted_contact_of_an_original_has_its_warning(moves):
    for m in moves.values():
        assert m.hits("original") == HITS.get(m.id, []), m.id
        warning = m.warning("original")
        assert (warning is not None) == (m.id in HITS)
    assert moves["fear1"].warning("original") == "The head is predicted to hit the shell. Play anyway?"
    assert moves["side_to_side_sway"].warning("original") == "The rods are predicted to hit the shell. Play anyway?"
    assert moves["dance2"].warning("original") == "The head and rods are predicted to hit the shell. Play anyway?"


def test_safeshell_versions_have_no_predicted_contact(moves):
    for m in moves.values():
        assert m.hits("safeshell") == [], m.id


def test_only_waiting_rests(moves):
    assert [m.id for m in moves.values() if m.rests] == ["waiting"]


def test_both_versions_have_the_same_timing_and_antennas(moves):
    for m in moves.values():
        a, b = (v.targets[v.start:v.end] for v in m.versions.values())
        assert len(a) == len(b)
        assert [t.antennas for t in a] == [t.antennas for t in b]


def test_controls_are_unchanged(moves):
    for name in ("simple_nod", "amazed1"):
        a, b = moves[name].versions.values()
        assert all(np.allclose(p.head, q.head, atol=1e-5) for p, q in zip(a.targets, b.targets))


def test_travel_stays_under_the_peak_speeds():
    c, s = math.cos(0.6), math.sin(0.6)
    end = np.array([[c, -s, 0, 0.02], [s, c, 0, -0.01], [0, 0, 1, -0.03], [0, 0, 0, 1.0]])
    path = travel(Target(np.eye(4), 0.0, (0.0, 0.0)), Target(end, 1.0, (1.0, -1.0)))
    assert np.allclose(path[-1].head, end) and path[-1].body_yaw == 1.0
    for p, q in pairwise(path):
        assert np.linalg.norm(q.head[:3, 3] - p.head[:3, 3]) * RATE <= PEAK_M_S * 1.01
        assert abs(q.body_yaw - p.body_yaw) * RATE <= PEAK_RAD_S * 1.01
