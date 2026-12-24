import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from reachy_mini_safeshell_live import player as player_module
from reachy_mini_safeshell_live.moves import Target
from reachy_mini_safeshell_live.player import Player, RobotError
from reachy_mini_safeshell_live.server import create_app

HEADERS = {"x-safeshell-live": "1"}


class FakeRobot:
    def __init__(self):
        self.sent, self.refuse, self.stale_after, self.slow_at = [], None, None, None
        self.at = Target(np.eye(4), 0.0, (0.0, 0.0))

    def reachable(self):
        return True

    def preflight(self):
        if self.refuse:
            raise RobotError(self.refuse)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def offsets_off(self):
        pass

    def fresh(self):
        return self.stale_after is None or len(self.sent) < self.stale_after

    def measured(self):
        return self.at

    def send(self, t):
        if self.slow_at == len(self.sent):
            time.sleep(0.3)
        self.sent.append(t)


@pytest.fixture
def setup(moves, monkeypatch):
    monkeypatch.setattr(player_module, "OFFSETS_FADE_S", 0.01)
    robot = FakeRobot()
    player = Player(robot)
    yield robot, player, TestClient(create_app(moves, player), base_url="http://127.0.0.1")
    player.stop()
    player.wait(3)


def until(condition, timeout=5):
    end = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < end, "timed out"
        time.sleep(0.005)


def test_an_original_that_hits_needs_a_confirmation_each_time(setup, moves):
    robot, player, client = setup
    for m in moves.values():
        if m.warning("original"):
            for confirmed in (False, None):
                body = {"move": m.id, "version": "original"} | ({} if confirmed is None else {"confirmed": confirmed})
                r = client.post("/api/play", json=body, headers=HEADERS)
                assert (r.status_code, r.json()["detail"]) == (409, m.warning("original"))
    assert robot.sent == [] and not player.busy
    body = {"move": "fear1", "version": "original", "confirmed": True}
    assert client.post("/api/play", json=body, headers=HEADERS).status_code == 200
    client.post("/api/stop", headers=HEADERS)
    player.wait(3)
    del body["confirmed"]
    assert client.post("/api/play", json=body, headers=HEADERS).status_code == 409


def test_another_website_cannot_move_the_robot(setup):
    robot, player, client = setup
    body = {"move": "simple_nod"}
    assert client.post("/api/play", json=body).status_code == 403
    assert client.post("/api/play", json=body, headers=HEADERS | {"host": "evil.example"}).status_code == 400
    assert robot.sent == [] and not player.busy


def test_plays_every_frame_from_the_measured_pose_to_neutral(setup, moves):
    robot, player, _ = setup
    s = moves["amazed1"].versions["safeshell"]
    player.start(moves["amazed1"], "safeshell")
    with pytest.raises(RobotError):
        player.start(moves["amazed1"], "safeshell")
    player.wait(15)
    assert player.status["phase"] == "idle" and player.status["message"] == ""
    assert np.allclose(robot.sent[0].head, robot.at.head)
    assert np.allclose(robot.sent[-1].head, np.eye(4)) and robot.sent[-1].body_yaw == 0
    assert len(robot.sent) >= len(s.targets) * 0.95


@pytest.mark.parametrize("phase", ["starting", "playing"])
def test_stop_holds_the_measured_pose(setup, moves, phase):
    robot, player, client = setup
    player.start(moves["lonely1"], "original")
    until(lambda: player.status["phase"] == phase and robot.sent)
    robot.at = Target(np.eye(4), 0.123, (0.0, 0.0))
    t = time.monotonic()
    client.post("/api/stop", headers=HEADERS)
    player.wait(2)
    assert time.monotonic() - t < 0.2
    assert robot.sent[-1] is robot.at
    assert player.status["message"] == "Stopped. The robot holds its position."


def test_stop_before_motion_sends_nothing(setup, moves, monkeypatch):
    robot, player, _ = setup
    monkeypatch.setattr(player_module, "OFFSETS_FADE_S", 2)
    player.start(moves["simple_nod"], "safeshell")
    player.stop()
    player.wait(2)
    assert robot.sent == [] and player.status["message"] == "Stopped."


def test_refuses_when_the_robot_is_not_ready(setup, moves):
    robot, player, _ = setup
    robot.refuse = "The motors are off. Wake the robot up first."
    player.start(moves["simple_nod"], "safeshell")
    player.wait(2)
    assert robot.sent == [] and player.status["message"] == robot.refuse


def test_silent_robot_and_slow_connection_stop_the_move(setup, moves):
    robot, player, _ = setup
    robot.stale_after = 20
    player.start(moves["simple_nod"], "safeshell")
    player.wait(3)
    assert len(robot.sent) == 20
    assert "stopped answering" in player.status["message"] and "keeps its last target" in player.status["message"]
    robot.sent, robot.stale_after, robot.slow_at = [], None, 20
    player.start(moves["simple_nod"], "safeshell")
    player.wait(3)
    assert "too slow" in player.status["message"] and robot.sent[-1] is robot.at
