"""SafeShell Live: drive Reachy Mini's head by hand; SafeShell keeps it off the shell.

The robot runs it and serves the page. `local.py` serves the same page on a computer.

Each 50 Hz tick sends the request through `SafeShell`. The page shows the request in blue and where the robot is.
SafeShell can be turned off: on a robot the page asks first, and Stop turns it on again. If the page closes, the loop
stops sending and the head holds.
"""

from __future__ import annotations

import asyncio
import json
import math
import threading
import time
from collections import deque
from pathlib import Path

import numpy as np
import reachy_mini
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from reachy_mini import ReachyMiniApp
from reachy_mini.kinematics.analytical_kinematics import AnalyticalKinematics
from reachy_mini_safeshell import Envelope, SafeShell
from reachy_mini_safeshell._core._ext import native
from reachy_mini_safeshell._core.frames import (
    body_to_world,
    pose_from_xyzrpy,
    world_to_body,
    xyzrpy_from_pose,
)
from reachy_mini_safeshell._core.geometry import get_profile

HERE = Path(__file__).parent / "static"
SITE = Path(__file__).parents[3] / "site"  # in the repository, the page shares the Space's files; the deployed app has a copy
FOLDERS = [d for d in (HERE, SITE) if d.is_dir()]
ROOT = Path(reachy_mini.__file__).parent
DT = 1 / 50
WINDOW = 60  # commands the prediction starts from: 1.2 s. With 30, it differs from the full history at times.
# x, y, z in mm, roll, pitch, yaw in degrees, from the body, then the body yaw: the range of the controls, and how fast a request may change.
# About what the motors reach on each axis alone. Height -45: the robot's sleep pose is at -44.
# Body 110: with the head's 60, it stays under 180, where the robot's kinematics turns the body the other way round.
LOW = np.array([-45, -50, -45, -40, -40, -60, -110], float)
HIGH = np.array([45, 50, 24, 40, 40, 60, 110], float)
ROD_RADIUS = 2.5  # mm: a rod's gap is measured from its surface
# 100 mm/s: faster height changes with the head turned made the daemon lose the head's pose.
SPEED = np.array([100, 100, 100, 300, 300, 300, 90], float)
# The six motors' own limits, in radians. Without SafeShell, a request beyond them is not sent.
MOTORS_LOW = np.radians([-48, -80, -48, -80, -70, -80])
MOTORS_HIGH = np.radians([80, 70, 80, 48, 80, 48])
# The way to the center: all axes together, or the head could straighten while still low, inside the shell.
EASE, EASE_CONNECTED = (45.0, 0.6), (12.0, 2.5)  # mm/s or degrees/s on average, and seconds at least
SCALE = np.array([1e-3] * 3 + [math.pi / 180] * 4)
ANTENNAS = [-0.1745, 0.1745]


def data(name: str) -> dict:
    return json.loads(next(p for d in FOLDERS if (p := d / "data" / name).is_file()).read_text())


MOVES = {m["id"]: m["title"] for m in data("moves.json")["moves"]}


def controls(head, yaw) -> np.ndarray:
    """The controls that give this head pose (world frame) and body yaw."""
    return np.array([*xyzrpy_from_pose(world_to_body(head, yaw)), yaw]) / SCALE


class SimRobot:
    """Stands in for ReachyMini: the head is where the tracking model predicts it."""

    def __init__(self):
        self.pose, self.yaw = np.eye(4), 0.0

    def get_current_head_pose(self):
        return self.pose

    def get_current_joint_positions(self):
        return [self.yaw] + [0.0] * 6, ANTENNAS

    def set_target(self, head=None, antennas=None, body_yaw=0.0):
        if head is not None:
            self.pose, self.yaw = np.array(head), body_yaw


class Skeleton:
    """The rods and motor angles that the 3D view draws, for a head pose in the body frame."""

    def __init__(self):
        d = json.loads((ROOT / "assets/kinematics_data.json").read_text())
        self.kin, self.arm, self.z = AnalyticalKinematics(automatic_body_yaw=False), d["motor_arm_length"], d["head_z_offset"]
        self.motors = [np.linalg.inv(m["T_motor_world"]) for m in d["motors"]]
        self.tops = np.array([[*m["branch_position"], 1] for m in d["motors"]])
        self.q = np.zeros(6)

    def frame(self, pose, yaw, antennas, rod, at):
        q = self.kin.ik(pose, 0.0)[1:]
        if np.isfinite(q).all():
            self.q = q  # else out of the motors' reach: keep the last angles
        low = [(M @ [self.arm * math.cos(a), self.arm * math.sin(a), 0, 1])[:3] for M, a in zip(self.motors, self.q)]
        head = pose.copy()
        head[2, 3] += self.z
        top = (head @ self.tops.T).T[:, :3]
        mm = np.array(pose)
        mm[:3, 3] *= 1e3
        return {"head": mm[:3].ravel().round(3).tolist(), "low": (np.ravel(low) * 1e3).round(1).tolist(),
                "top": (top.ravel() * 1e3).round(1).tolist(), "motors": self.q.round(3).tolist(),
                "ant": [round(float(a), 3) for a in antennas], "yaw": round(float(yaw), 4), "rod": rod, "at": at}


class Stream:
    """The commands of one line, request or sent, and where the motors are predicted to take the head."""

    def __init__(self):
        self.poses, self.skeleton = deque(maxlen=WINDOW), Skeleton()
        self.filter = native.PredictiveFilter(get_profile("pollen-fine").native(), str(ROOT))
        self.envelope, self.shown = Envelope("pollen-fine"), None

    def add(self, head, yaw, antennas, draw: bool) -> dict:
        """Add a command. The prediction takes 4 ms: without `draw`, answer the last one."""
        self.poses.append(world_to_body(head, yaw))
        if self.shown and not draw:
            return self.shown
        poses = [self.poses[0]] * (WINDOW - len(self.poses)) + list(self.poses)
        p = self.filter.predict_move(np.ascontiguousarray(poses))
        pose, rods = np.array(p["poses"][-1], float), self.rods(p["rod_c"][-1], p["rod_poses"][-1])
        if not np.isfinite(pose).all():
            pose = self.poses[-1]
        self.shown = self.view(pose, yaw, antennas, *rods)
        return self.shown

    def at(self, pose, yaw, antennas, joints=None) -> dict:
        """The view of a pose as it is, in the body frame, without a prediction."""
        return self.view(pose, yaw, antennas, *self.rods(self.filter.rod_centres(np.ascontiguousarray(pose), joints), pose))

    def rods(self, lines, pose) -> tuple[float | None, int]:
        """The smallest gap [mm] of the rods to the rim, with their head ends, and the rod that has it.

        `lines`: the distances of the six centre lines. None: the motors cannot take the head there."""
        ends = None if pose is None else self.filter.rod_ends(np.ascontiguousarray(pose))
        if lines is None or ends is None:
            return None, -1
        gaps = np.array([*(np.array(lines, float) - ROD_RADIUS), *ends])
        return (float(gaps.min()), int(gaps.argmin()) % 6) if np.isfinite(gaps).all() else (None, -1)

    def clear(self) -> None:
        self.poses.clear()
        self.shown = None

    def view(self, pose, yaw, antennas, rods_mm, rod) -> dict:
        c = self.envelope.clearance_body(pose)
        at = (np.asarray(c.witness_shell) * 1e3 + [0, 0, self.skeleton.z * 1e3]).round(1).tolist()
        controls = (np.array([*xyzrpy_from_pose(pose), yaw]) / SCALE).round(1).tolist()
        return {"pose": controls, "headMm": round(float(c.signed_mm), 1), "rodsMm": None if rods_mm is None else round(rods_mm, 1),
                **self.skeleton.frame(pose, yaw, antennas, rod, at)}


class Gate:
    """Between SafeShell and the robot. SafeShell 0.1.0a4 could send a pose turned by up to
    170 degrees for one tick (reachy-mini-safeshell#88, fixed since): refuse a jump, and stop if it lasts."""

    JUMP_MM, JUMP_DEG, LASTS = 15.0, 25.0, 5

    def __init__(self, robot):
        self.robot, self.last, self.refused = robot, None, 0
        self.get_current_head_pose = robot.get_current_head_pose
        self.get_current_joint_positions = robot.get_current_joint_positions

    def set_target(self, head=None, antennas=None, body_yaw=None):
        if head is not None and self.last is not None:
            move, turn = head[:3, 3] - self.last[0][:3, 3], self.last[0][:3, :3].T @ head[:3, :3]
            angle = math.degrees(math.acos(np.clip((np.trace(turn) - 1) / 2, -1, 1)))
            body = abs(math.degrees(body_yaw - self.last[1]))
            if np.linalg.norm(move) * 1e3 > self.JUMP_MM or max(angle, body) > self.JUMP_DEG:
                self.refused += 1
                if self.refused > self.LASTS:
                    raise RuntimeError("SafeShell asked for a jump: stopped")
                return
        self.refused = 0
        if head is not None:
            self.last = np.array(head), body_yaw
        self.robot.set_target(head=head, antennas=antennas, body_yaw=body_yaw)


def load(robot) -> SafeShell:
    safe = SafeShell(Gate(robot))
    if not safe.active:
        raise SystemExit("SafeShell could not load: nothing is sent.")
    return safe


def connect(host: str, port: int):
    from reachy_mini import ReachyMini

    robot = ReachyMini(host=host, port=port, connection_mode="network", media_backend="no_media")
    quiet(robot)
    return robot


def quiet(robot) -> None:
    robot.stop_head_tracking()  # the daemon adds these two after SafeShell
    robot.disable_wobbling()


def wake(robot, safe: SafeShell) -> None:
    """Wake the robot up if its motors are off, with Pollen's own move."""
    mode = getattr(robot.client.get_status().backend_status, "motor_control_mode", None)
    if getattr(mode, "value", mode) == "enabled":
        return
    pose, _ = safe._measured()
    if pose is None or safe._wrong:  # the daemon starts its move from the pose it reports
        raise RuntimeError("the robot does not know where its head is. Restart its daemon.")
    robot.enable_motors()
    robot.wake_up()


class Loop(threading.Thread):
    """The control loop. The page sets `goal` or `move`; `state` is what it draws."""

    def __init__(self, robot, real: bool, on_robot: bool = False):
        super().__init__(daemon=True)
        self.on_robot, self.rest, self.closed = on_robot, False, threading.Event()  # `rest`: Stop was pressed
        self.robot, self.real, self.lock, self.safe = robot, real, threading.Lock(), load(robot)
        self.connecting = threading.Lock()
        self.link = {"real": real, "busy": False, "error": None, "onRobot": on_robot}
        self.request, self.sent = Stream(), Stream()
        self.goal, self.x = np.zeros(7), np.zeros(7)
        self.antennas = np.array(ANTENNAS)  # eased back after a move
        self.moves = {m: data(f"{m}.json")["original"]["set_target_data"] for m in MOVES}
        self.move, self.k, self.clients, self.on, self.state, self.error = None, 0, 0, not real, None, None
        self.last, self.even = (np.eye(4), 0.0), False
        self.gentle = False  # on the way to the center after a connection: it is not cut short
        self.ease = None  # on the way to the center: where the head was, the tick, the ticks in all
        self.filter = True  # False: requests go to the robot as they are

    def connect(self, host: str | None, port: int = 8000) -> None:
        """Change to the robot at `host`, or to the simulated one. A robot wakes up and goes gently to the center."""
        if not self.connecting.acquire(blocking=False):
            return
        try:
            with self.lock:
                self.halt()
            self.link = {"real": self.real, "busy": True, "error": None, "onRobot": False}
            try:
                robot = connect(host, port) if host else SimRobot()
                safe = load(robot)
                if host:
                    wake(robot, safe)
            except (Exception, SystemExit) as e:  # noqa: BLE001 (no robot there, a wrong name...)
                self.link = {"real": self.real, "busy": False, "error": f"Could not connect to {host}: {e}", "onRobot": False}
                return
            with self.lock:
                old, self.robot, self.safe, self.real = self.robot, robot, safe, bool(host)
                self.request.clear(), self.sent.clear()
                self.goal, self.x, self.antennas = np.zeros(7), np.zeros(7), np.array(ANTENNAS)
                self.last, self.on, self.state, self.error = (np.eye(4), 0.0), not host, None, None
                self.filter, self.ease = True, None
                self.link = {"real": self.real, "busy": False, "error": None, "onRobot": False}
                if host:
                    self.begin()
            if hasattr(old, "client"):
                old.client.disconnect()
        finally:
            self.connecting.release()

    def command(self, m: dict) -> None:
        with self.lock:
            if m["type"] == "start":
                self.rest = False
                self.begin()
            elif m["type"] == "stop":
                self.rest = True
                self.halt()
            elif m["type"] == "filter" and (self.on or m["on"]):
                if m["on"] and not self.filter:
                    self.safe._ok = -math.inf  # restart from the measured pose, not from before it was off
                self.filter = bool(m["on"])
            elif self.on and m["type"] == "goal":
                goal = np.array(m["goal"], float)
                if goal.shape == (7,) and np.isfinite(goal).all():
                    self.goal, self.move, self.ease = np.clip(goal, LOW, HIGH), None, self.ease if self.gentle else None
            elif self.on and m["type"] == "center":
                self.move = None
                if not self.gentle:
                    self.center(*EASE)
            elif self.on and m["type"] == "move" and m["id"] in self.moves:
                self.move, self.k = m["id"], 0
                if not self.gentle:
                    self.center(*EASE)

    def open(self) -> None:
        """A page opens. In the app, the first one starts the robot, unless Stop was pressed."""
        with self.lock:
            self.clients += 1
        if self.on_robot and not self.on and not self.rest and self.connecting.acquire(blocking=False):
            self.link = {**self.link, "busy": True}
            try:
                wake(self.robot, self.safe)
                with self.lock:
                    self.begin()
            except Exception as e:  # noqa: BLE001 (motors that do not answer, a wrong pose...)
                self.error = str(e)
            finally:
                self.link = {**self.link, "busy": False}
                self.connecting.release()

    def leave(self) -> None:
        """A page closes. Without a page, the head holds."""
        with self.lock:
            self.clients -= 1
            if not self.clients:
                self.halt()

    def close(self) -> None:
        """The app stops: leave the head at the center, not against the shell."""
        with self.lock:
            if self.on:
                self.move, self.clients = None, max(1, self.clients)
                self.center(*EASE)
        end = time.monotonic() + 2
        while self.on and self.ease and time.monotonic() < end:
            time.sleep(DT)
        self.closed.set()

    def begin(self) -> None:
        """From where the head is, gently to the center: never a jump."""
        if self.on:
            return
        head, yaw = self.safe._measured()  # checked against the motors: the daemon can report a wrong pose
        if head is None:
            self.error = "The robot does not know where its head is. Restart its daemon."
            return
        self.last = (np.array(head, float), float(yaw))
        self.x = controls(*self.last)
        self.gentle = True
        self.center(*EASE_CONNECTED)
        self.antennas = np.array(self.robot.get_current_joint_positions()[1], float)
        self.goal, self.on, self.error = np.zeros(7), True, None
        self.safe.robot.last, self.safe.robot.refused, self.safe._ok = self.last, 0, -math.inf
        self.request.clear(), self.sent.clear()

    def center(self, speed: float, seconds: float) -> None:
        self.x = controls(*self.last)  # from the pose sent: the request can be deep in the shell
        far = np.abs(self.x).max()
        self.goal = np.zeros(7)
        self.ease = (self.x.copy(), 0, int(max(seconds, far / speed) / DT)) if far > 0.5 or seconds > 1 else None

    def halt(self) -> None:
        """Hold the pose sent last. A robot then needs Resume."""
        self.move, self.ease, self.gentle = None, None, False
        if self.real and not self.filter:
            self.filter, self.safe._ok = True, -math.inf
        self.x = controls(*self.last)
        self.goal, self.on = self.x.copy(), not self.real

    def target(self):
        """The next request: a frame of the move, once the head is at neutral, or a step to the goal."""
        if self.move and not self.ease and (self.k or max(np.abs(self.x).max(), np.degrees(np.abs(self.antennas - ANTENNAS)).max()) < 0.5):
            f = self.moves[self.move][self.k]
            self.k += 1
            head = np.array(f["head"], float)
            self.x, self.antennas = controls(head, f["body_yaw"]), np.array(f["antennas"], float)
            if self.k == len(self.moves[self.move]):
                self.move = None
                self.center(*EASE)
            return head, f["antennas"], f["body_yaw"]
        if self.ease:
            first, k, n = self.ease
            t = (k + 1) / n
            self.x = first * (1 - t**3 * (10 - 15 * t + 6 * t * t))  # starts and ends at rest
            self.ease = (first, k + 1, n) if k + 1 < n else None
            self.gentle = self.gentle and self.ease is not None
        else:
            self.x = self.x + np.clip((self.goal - self.x) * 0.35, -SPEED * DT, SPEED * DT)
        self.antennas = self.antennas + np.clip((ANTENNAS - self.antennas) * 0.35, -DT, DT)  # at most 1 rad/s
        *head, yaw = self.x * SCALE
        return body_to_world(pose_from_xyzrpy(*head), yaw), self.antennas.tolist(), float(yaw)

    def tick(self) -> None:
        head, antennas, yaw = self.target()
        if self.filter:
            out = self.safe.set_target(head, antennas, yaw)
            if self.safe.robot.refused:
                out = self.last
        elif self.reachable(world_to_body(head, yaw)):
            self.robot.set_target(head=head, antennas=antennas, body_yaw=yaw)
            out = self.safe.robot.last = head, yaw
        else:  # beyond the motors' reach
            out = None
        if out is not None:
            self.last = (np.array(out[0]), float(out[1]))
        self.even = not self.even  # one prediction per tick, or the loop could miss its 20 ms
        if self.real:  # what is asked as it is, and what the robot measures: no prediction
            request, sent = self.request.at(world_to_body(head, yaw), yaw, antennas), self.measured()
        else:
            request = self.request.add(head, yaw, antennas, self.even)
            sent = self.sent.add(*self.last, antennas, not self.even)
        a, b = controls(head, yaw), controls(*self.last)
        changed = float(np.abs(a - b).max())  # mm or degrees
        self.state = {"original": request, "safeshell": sent, "changed": changed > 0.3, "held": out is None,
                      "rests": self.filter and "allowed" in self.safe._f.last.get("flags", ()),
                      "easing": self.gentle,
                      "why": getattr(self.safe, "status", "ok") if self.filter else "ok",
                      "asked": a.round(1).tolist(), "sentPose": b.round(1).tolist(), "move": self.move, "on": self.on,
                      "filter": self.filter, "error": None}

    def reachable(self, pose) -> bool:
        q = np.asarray(self.sent.skeleton.kin.ik(pose, 0.0), float)[1:]
        return bool(np.isfinite(q).all() and (q >= MOTORS_LOW).all() and (q <= MOTORS_HIGH).all())

    def measured(self) -> dict:
        joints, ant = self.robot.get_current_joint_positions()
        head = np.array(self.robot.get_current_head_pose(), float)
        return self.sent.at(world_to_body(head, joints[0]), joints[0], ant, [float(q) for q in joints[1:]])

    def watch(self) -> None:
        """Show a robot that gets no targets."""
        view = self.measured()
        at = controls(np.array(self.robot.get_current_head_pose(), float), view["yaw"]).round(1).tolist()
        self.state = {"original": view, "safeshell": view, "changed": False, "held": False, "rests": False, "asked": at, "sentPose": at,
                      "move": None, "on": False, "filter": self.filter, "error": self.error}

    def run(self) -> None:
        due = time.monotonic()
        while not self.closed.is_set():
            with self.lock:
                if self.clients and (self.on or self.real):
                    try:
                        self.tick() if self.on else self.watch()
                    except Exception as e:  # noqa: BLE001 (a lost robot, a prediction out of reach)
                        self.halt()
                        self.error = f"{type(e).__name__}: {e}"
                now = {"on": self.on, "move": self.move, "filter": self.filter, "error": self.error}
                if self.state and any(self.state[k] != v for k, v in now.items()):
                    self.state = {**self.state, **now}
            due = max(due + DT, time.monotonic() - DT)
            time.sleep(max(0.0, due - time.monotonic()))


def add_page(api: FastAPI, loop_of, robot_port: int = 8000) -> None:
    """The page and its socket. `loop_of()`: the loop, or None while the app connects to the robot."""

    @api.websocket("/ws")
    async def ws(sock: WebSocket):
        # Only this server's own page may move the robot, not another site open in the browser.
        if sock.headers.get("origin") != f"http://{sock.headers.get('host')}":
            return await sock.close(1008)
        await sock.accept()
        while (loop := loop_of()) is None:
            await asyncio.sleep(0.1)
        threading.Thread(target=loop.open, daemon=True).start()  # waking up takes seconds

        async def send():
            seen = link = None
            while True:
                if loop.link is not link:
                    link = loop.link
                    await sock.send_json({"hello": True, **link, "moves": MOVES, "low": LOW.tolist(), "high": HIGH.tolist()})
                state = loop.state
                if state is not seen and state:
                    await sock.send_text(json.dumps(state))
                seen = state
                await asyncio.sleep(DT)

        sender = asyncio.create_task(send())
        try:
            while True:
                m = await sock.receive_json()
                if m["type"] != "connect":
                    loop.command(m)
                elif not loop.on_robot:  # takes seconds: in a thread, so that Stop still works
                    threading.Thread(target=loop.connect, args=(m["host"], robot_port), daemon=True).start()
        except WebSocketDisconnect:
            pass
        finally:
            sender.cancel()
            loop.leave()

    files = StaticFiles(directory=FOLDERS[0], html=True)
    files.all_directories = FOLDERS
    api.mount("/", files)


class SafeShellLive(ReachyMiniApp):
    """The app on the robot. The page starts the robot, not the app: nobody may be watching yet."""

    custom_app_url = "http://0.0.0.0:8042"
    request_media_backend = "no_media"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.loop = None
        self.settings_app.router.routes = [r for r in self.settings_app.router.routes if getattr(r, "path", "") not in ("/", "/static")]
        add_page(self.settings_app, lambda: self.loop)

    def run(self, reachy_mini, stop_event) -> None:
        quiet(reachy_mini)
        loop = Loop(reachy_mini, real=True, on_robot=True)
        loop.start()
        self.loop = loop
        try:
            stop_event.wait()  # the robot stops the app with a KeyboardInterrupt
        finally:
            loop.close()


if __name__ == "__main__":  # how the robot starts it
    live = SafeShellLive()
    try:
        live.wrapped_run()
    except KeyboardInterrupt:
        live.stop()
