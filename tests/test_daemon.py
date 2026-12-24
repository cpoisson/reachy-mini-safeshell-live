"""The real reachy_mini daemon in its mock mode, on this computer: no robot."""

import subprocess
import sys
import threading
import time

import numpy as np
import pytest
import requests

from reachy_mini_safeshell_live.main import ReachyMiniSafeshellLive
from reachy_mini_safeshell_live.player import Player, Robot

PORT = 18765


@pytest.fixture(scope="module")
def daemon(tmp_path_factory):
    log = open(tmp_path_factory.mktemp("daemon") / "log.txt", "w+")  # noqa: SIM115
    p = subprocess.Popen([sys.executable, "-m", "reachy_mini.daemon.app.main", "--mockup-sim", "--no-media",
                          "--no-wake-up-on-start", "--no-goto-sleep-on-stop", "--no-preload-datasets",
                          "--fastapi-host", "127.0.0.1", "--fastapi-port", str(PORT)], stdout=log, stderr=log)
    robot = Robot("127.0.0.1", PORT)
    end = time.monotonic() + 60
    while not robot.reachable():
        if p.poll() is not None or time.monotonic() > end:
            p.kill()
            log.seek(0)
            pytest.fail("the mock daemon did not start:\n" + log.read()[-3000:])
        time.sleep(0.3)
    assert robot.get("/daemon/status")["mockup_sim_enabled"] is True
    yield robot
    p.terminate()
    p.wait(15)


def head(robot):
    return np.array(robot.get("/state/full?use_pose_matrix=true")["head_pose"]["m"], float).reshape(4, 4)


def test_plays_then_stops_and_holds(daemon, moves):
    player = Player(daemon)
    player.start(moves["amazed1"], "safeshell")
    player.wait(40)
    assert player.status["message"] == ""
    assert np.allclose(head(daemon), np.eye(4), atol=0.01)

    player.start(moves["side_to_side_sway"], "original")
    s = moves["side_to_side_sway"].versions["original"]
    end = time.monotonic() + 20
    while player.status["frame"] < s.start + 100:
        assert time.monotonic() < end, player.status
        time.sleep(0.01)
    player.stop()
    player.wait(3)
    assert player.status["message"] == "Stopped. The robot holds its position."
    time.sleep(0.2)
    a = head(daemon)
    time.sleep(0.5)
    assert np.allclose(a, head(daemon), atol=1e-3)


def test_refuses_with_the_motors_off(daemon, moves):
    url = f"http://127.0.0.1:{PORT}/api/motors/set_mode/"
    requests.post(url + "disabled", timeout=2).raise_for_status()
    player = Player(daemon)
    player.start(moves["simple_nod"], "safeshell")
    player.wait(5)
    requests.post(url + "enabled", timeout=2).raise_for_status()
    assert player.status["message"] == "The motors are off. Wake the robot up first."


def test_the_installed_app_plays_and_holds_when_it_closes(daemon):
    """As the robot's daemon starts it: ready page, a move, then the app is closed during the move."""
    app = ReachyMiniSafeshellLive()
    t = threading.Thread(target=app.wrapped_run, kwargs={"host": "127.0.0.1", "port": PORT}, daemon=True)
    t.start()
    url, headers = "http://127.0.0.1:8042/api/", {"x-safeshell-live": "1"}

    def until(condition, timeout):
        end = time.monotonic() + timeout
        while True:
            try:
                if condition():
                    return
            except requests.ConnectionError:
                pass
            assert time.monotonic() < end, "timed out"
            time.sleep(0.05)

    def status():
        return requests.get(url + "status", timeout=2).json()

    until(lambda: requests.get(url + "moves", timeout=2).json()["moves"], 90)
    until(lambda: status()["connected"], 10)
    for _ in range(2):  # the connection stays open between moves
        r = requests.post(url + "play", json={"move": "simple_nod"}, headers=headers, timeout=2)
        assert r.status_code == 200
        until(lambda: status()["phase"] == "playing" and status()["frame"] > 20, 15)
        requests.post(url + "stop", headers=headers, timeout=2)
        until(lambda: status()["phase"] == "idle", 3)
        assert status()["message"] == "Stopped. The robot holds its position."
    evil = {**headers, "origin": "https://evil.example"}
    assert requests.post(url + "play", json={"move": "simple_nod"}, headers=evil, timeout=2).status_code == 403
    requests.post(url + "play", json={"move": "simple_nod"}, headers=headers, timeout=2)
    until(lambda: status()["phase"] == "playing", 15)
    app.stop()
    t.join(8)
    assert not t.is_alive()
    a = head(daemon)
    time.sleep(0.5)
    assert np.allclose(a, head(daemon), atol=1e-3)
