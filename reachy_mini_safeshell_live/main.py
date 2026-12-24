"""The installed app: the robot's daemon starts it, and it serves the page on port 8042."""

from __future__ import annotations

import threading

from reachy_mini import ReachyMini, ReachyMiniApp


class ReachyMiniSafeshellLive(ReachyMiniApp):
    custom_app_url = "http://0.0.0.0:8042"
    dont_start_webserver = True  # server.py has its own
    request_media_backend = "no_media"  # the moves play without sound; the camera is not used

    def run(self, reachy_mini: ReachyMini, stop_event: threading.Event) -> None:
        import uvicorn

        from .player import AppRobot, Player
        from .server import create_app, prepare, watch

        player, moves = Player(AppRobot(reachy_mini)), {}
        app = create_app(moves, player, on_robot=True)
        server = uvicorn.Server(uvicorn.Config(app, host="0.0.0.0", port=8042, log_level="warning"))
        for target, args in ((server.run, ()), (prepare, (app, moves)), (watch, (app, player))):
            threading.Thread(target=target, args=args, daemon=True).start()
        try:
            stop_event.wait()
        finally:  # hold before the connection closes
            player.stop()
            player.wait(3)
            server.should_exit = True


if __name__ == "__main__":
    app = ReachyMiniSafeshellLive()
    try:
        app.wrapped_run()
    except KeyboardInterrupt:
        app.stop()
