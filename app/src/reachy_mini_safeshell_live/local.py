"""The page of SafeShell Live on a computer, without installing the app on a robot.

    uv run python -m reachy_mini_safeshell_live.local    # simulated; "Connect robot" in the page changes to a robot
"""

from __future__ import annotations

import argparse
import webbrowser
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI

from .main import Loop, SimRobot, add_page, connect


def app(loop: Loop, url: str | None = None, robot_port: int = 8000) -> FastAPI:
    """The same page on a computer."""

    @asynccontextmanager
    async def life(_):
        loop.start()
        if url:
            webbrowser.open(url)
        yield

    api = FastAPI(lifespan=life)

    @api.middleware("http")
    async def fresh(request, call_next):  # a reload always gets the current files
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-cache"
        return response

    add_page(api, lambda: loop, robot_port)
    return api


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--robot", metavar="HOST", help="start with this robot (default: simulated)")
    p.add_argument("--robot-port", type=int, default=8000)
    p.add_argument("--port", type=int, default=7870)
    p.add_argument("--no-browser", action="store_true")
    a = p.parse_args()
    if a.robot:
        robot = connect(a.robot, a.robot_port)
    else:
        robot = SimRobot()
    url = f"http://127.0.0.1:{a.port}/"
    print(f"{'ROBOT ' + a.robot if a.robot else 'Simulated'}: {url}", flush=True)
    uvicorn.run(app(Loop(robot, bool(a.robot)), None if a.no_browser else url, a.robot_port), host="127.0.0.1", port=a.port,
                log_level="warning")


if __name__ == "__main__":
    main()
