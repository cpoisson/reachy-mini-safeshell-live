"""Plays a sequence on the robot, one target per frame. Stop holds the measured pose; it never cuts the torque."""

from __future__ import annotations

import logging
import threading
import time

import requests

from .moves import RATE, DemoMove, Target, travel

log = logging.getLogger("reachy_mini_safeshell_live")

STALE_S = 0.3  # no head pose from the robot for this long: stop
LATE_S = 0.15  # a loop later than this would make the robot jump: stop
OFFSETS_FADE_S = 0.7  # the daemon eases face tracking and speech wobble out


class RobotError(RuntimeError):
    """A reason not to move, shown to the user."""


class Stopped(Exception):
    """The user pressed Stop."""


class Robot:
    """One connection to the robot, through the reachy_mini SDK. Nothing connects before `__enter__`."""

    def __init__(self, host: str, port: int):
        self.host, self.port, self.mini = host, port, None

    def get(self, path: str, timeout: float = 2.0):
        r = requests.get(f"http://{self.host}:{self.port}/api{path}", timeout=timeout)
        r.raise_for_status()
        return r.json()

    def reachable(self) -> bool:
        try:
            return self.get("/daemon/status", 1.0).get("state") == "running"
        except (requests.RequestException, ValueError):
            return False

    def preflight(self) -> None:
        """Read-only checks. Raises RobotError when the robot is not ready."""
        try:
            if self.get("/daemon/status").get("state") != "running":
                raise RobotError("The robot is not started. Wake it up first.")
            self.check_apps()
            if self.get("/motors/status").get("mode") != "enabled":
                raise RobotError("The motors are off. Wake the robot up first.")
            if self.get("/move/running"):
                raise RobotError("The robot is already moving.")
        except (requests.RequestException, ValueError) as e:
            raise RobotError(f"No answer from the robot at {self.host}.") from e

    def check_apps(self) -> None:
        app = self.get("/apps/current-app-status")
        if app and app.get("state") in ("starting", "running"):
            raise RobotError("An app is running on the robot. Stop it first.")

    def __enter__(self):
        from reachy_mini import ReachyMini

        try:
            # "network" with an explicit host: "auto" could pick another robot than the one checked above.
            self.mini = ReachyMini(host=self.host, port=self.port, connection_mode="network",
                                   media_backend="no_media")
        except (ConnectionError, TimeoutError) as e:
            raise RobotError(f"No answer from the robot at {self.host}.") from e
        return self._watch()

    def _watch(self):
        self._pose, self._seen = None, time.monotonic()
        return self

    def __exit__(self, *exc):
        self.mini.client.disconnect()
        self.mini = None

    def offsets_off(self) -> None:
        """The daemon adds these to the targets after SafeShell, so the gaps would not hold."""
        self.mini.stop_head_tracking()
        self.mini.disable_wobbling()

    def fresh(self) -> bool:
        """The robot sent a head pose less than STALE_S ago (each message is a new object)."""
        now, pose = time.monotonic(), self.mini.client._last_head_pose
        if pose is not self._pose:
            self._pose, self._seen = pose, now
        return now - self._seen < STALE_S

    def measured(self) -> Target:
        joints, antennas = self.mini.get_current_joint_positions()
        return Target(self.mini.get_current_head_pose(), float(joints[0]), tuple(map(float, antennas)))

    def send(self, t: Target) -> None:
        self.mini.set_target(head=t.head, antennas=list(t.antennas), body_yaw=t.body_yaw)


class AppRobot(Robot):
    """The connection the daemon gives to an installed app. It stays open between moves."""

    def __init__(self, mini):
        super().__init__(mini.client.host, mini.client.port)
        self.mini = mini

    def check_apps(self) -> None:
        """The running app is this one."""

    def __enter__(self):
        return self._watch()

    def __exit__(self, *exc):
        pass


class Player:
    """Plays one sequence at a time in a thread. `status` is safe to read from any thread."""

    def __init__(self, robot):
        self.robot = robot
        self._lock, self._stop, self._thread = threading.Lock(), threading.Event(), None
        self.status = {"phase": "idle", "move": None, "version": None, "frame": 0, "message": ""}

    @property
    def busy(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self, move: DemoMove, version: str) -> None:
        with self._lock:
            if self.busy:
                raise RobotError("A move is already playing.")
            self._stop.clear()
            self.status = {"phase": "connecting", "move": move.id, "version": version, "frame": 0, "message": ""}
            self._thread = threading.Thread(target=self._run, args=(move, version), daemon=True)
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def wait(self, timeout: float | None = None) -> None:
        if self._thread is not None:
            self._thread.join(timeout)

    def _set(self, **changes) -> None:
        self.status = {**self.status, **changes}

    def _run(self, move: DemoMove, version: str) -> None:
        message = ""
        try:
            self.robot.preflight()
            self._check_stop()
            with self.robot as robot:
                message = self._session(robot, move, version)
        except Stopped:
            message = "Stopped."
        except RobotError as e:
            message = str(e)
        except Exception as e:  # the page must show why the robot does not move
            log.exception("playback failed")
            message = f"Playback failed: {e}"
        self._set(phase="idle", message=message)

    def _session(self, robot, move: DemoMove, version: str) -> str:
        """Play, or hold the measured pose. Returns the message to show."""
        moving = False
        try:
            robot.offsets_off()
            if self._stop.wait(OFFSETS_FADE_S):
                raise Stopped
            sequence = move.versions[version]
            moving = True
            self._set(phase="starting")
            self._stream(robot, travel(robot.measured(), sequence.targets[0]))
            self._set(phase="playing")
            self._stream(robot, sequence.targets, count=True)
            return ""
        except Exception as e:
            if not isinstance(e, (Stopped, RobotError, ConnectionError)):
                log.exception("playback failed")
            reason = "Stopped." if isinstance(e, Stopped) else str(e)
            if not moving:
                return reason
            self._set(phase="stopping")
            try:
                if not robot.fresh():
                    raise ConnectionError
                robot.send(robot.measured())
                return f"{reason} The robot holds its position."
            except Exception:  # noqa: BLE001
                return f"{reason} Connection lost: the robot keeps its last target."

    def _check_stop(self) -> None:
        if self._stop.is_set():
            raise Stopped

    def _stream(self, robot, targets: list[Target], count: bool = False) -> None:
        """One target per frame at RATE. After a short delay, skip to the current frame: never catch up in a burst."""
        t0, k = time.monotonic(), 0
        while k < len(targets):
            if self._stop.wait(max(0.0, t0 + k / RATE - time.monotonic())):
                raise Stopped
            late = time.monotonic() - t0 - k / RATE
            if late > LATE_S:
                raise RobotError("The connection is too slow.")
            if not robot.fresh():
                raise RobotError("The robot stopped answering.")
            k = min(len(targets) - 1, k + int(late * RATE))
            robot.send(targets[k])
            if count:
                self._set(frame=k)
            k += 1
