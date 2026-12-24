"""The local web page. `safeshell-live --host <robot>` serves it on this computer only."""

from __future__ import annotations

import argparse
import logging
import threading
import time
import webbrowser
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .moves import MOVES, RATE, VERSIONS, DemoMove, load_all
from .player import Player, Robot, RobotError

STATIC = Path(__file__).parent / "static"


class PlayRequest(BaseModel):
    move: str
    version: str = "safeshell"
    confirmed: bool = False


def describe(m: DemoMove) -> dict:
    def version(s):
        return {"head": s.head_mm.round(2).tolist(), "rods": s.rods_mm.round(2).tolist(), "start": s.start, "end": s.end,
                "headMin": round(s.head_min, 1), "rodsMin": round(s.rods_min, 1)}

    return {"id": m.id, "title": m.title, "label": m.label, "rests": m.rests,
            "note": "The head rests on the shell." if m.rests else None,
            "versions": {v: {**version(m.versions[v]), "warning": m.warning(v)} for v in VERSIONS}}


def create_app(moves: dict[str, DemoMove], player: Player, on_robot: bool = False) -> FastAPI:
    """`moves` may still be filling (`prepare`). `on_robot`: the page is open to the local network, like the daemon's."""
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    if on_robot:
        from reachy_mini.daemon.app.middleware import LocalNetworkGuardMiddleware

        app.add_middleware(LocalNetworkGuardMiddleware)
    else:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.middleware("http")
    async def same_page(request: Request, call_next):
        # Another website cannot set this header here, so it cannot move the robot.
        if request.method == "POST" and request.headers.get("x-safeshell-live") != "1":
            return JSONResponse({"detail": "Use the SafeShell Live page."}, 403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"  # other apps use the same address
        return response

    @app.get("/api/moves")
    def get_moves():
        ready = list(moves.values())
        done = len(ready) == len(MOVES)
        return {"rate": RATE, "total": len(MOVES), "ready": len(ready), "error": app.state.error,
                "moves": [describe(m) for m in ready] if done else []}

    @app.get("/api/status")
    def get_status():
        return {**player.status, "connected": app.state.connected}

    @app.post("/api/play")
    def play(r: PlayRequest):
        if r.move not in moves or r.version not in VERSIONS:
            raise HTTPException(404, "Unknown move.")
        warning = moves[r.move].warning(r.version)
        if warning and r.confirmed is not True:
            raise HTTPException(409, warning)
        try:
            player.start(moves[r.move], r.version)
        except RobotError as e:
            raise HTTPException(423, str(e)) from e
        return player.status

    @app.post("/api/stop")
    async def stop():  # async: never waits behind another request
        player.stop()
        return {}

    app.state.connected, app.state.error = False, None
    app.mount("/", StaticFiles(directory=STATIC, html=True))
    return app


def prepare(app: FastAPI, moves: dict[str, DemoMove]) -> None:
    """Load the moves behind the page."""
    try:
        load_all(moves)
    except Exception as e:
        logging.getLogger("safeshell_live").exception("the moves could not be prepared")
        app.state.error = f"The moves could not be prepared: {e}"


def watch(app: FastAPI, player: Player) -> None:
    """Keep the connection state current with a read-only request, between moves."""
    while True:
        if not player.busy:
            app.state.connected = player.robot.reachable()
        time.sleep(2)


def main() -> None:
    import uvicorn

    p = argparse.ArgumentParser(description="Play Reachy Mini moves with and without SafeShell.")
    p.add_argument("--host", default="reachy-mini.local", help="the robot (default: %(default)s)")
    p.add_argument("--port", type=int, default=8000, help="the robot's port (default: %(default)s)")
    p.add_argument("--page-port", type=int, default=7861, help="port of the page on this computer (default: %(default)s)")
    p.add_argument("--no-browser", action="store_true", help="do not open the page")
    a = p.parse_args()
    logging.basicConfig(level=logging.WARNING)
    player = Player(Robot(a.host, a.port))
    moves: dict[str, DemoMove] = {}
    app = create_app(moves, player)
    threading.Thread(target=prepare, args=(app, moves), daemon=True).start()
    threading.Thread(target=watch, args=(app, player), daemon=True).start()
    url = f"http://127.0.0.1:{a.page_port}"
    print(f"SafeShell Live: {url}  (robot: {a.host}:{a.port})", flush=True)
    if not a.no_browser:
        threading.Timer(1, webbrowser.open, [url]).start()
    try:
        uvicorn.run(app, host="127.0.0.1", port=a.page_port, log_level="warning")
    finally:  # Ctrl-C during a move: hold before leaving
        player.stop()
        player.wait(3)


if __name__ == "__main__":
    main()
