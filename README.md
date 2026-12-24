# reachy-mini-safeshell-live

A web app that connects to a Reachy Mini and plays nine moves, as the original or with
[SafeShell](https://github.com/cpoisson/reachy-mini-safeshell).
**[Open it](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-live)**; what it does and its limits are in
[site/README.md](site/README.md).

![The page during the original Sway: the rods go below the shell line, the SafeShell version stays above it](docs/screen.png)

`site/` is the Hugging Face Space, a static page without a build step. Pollen's host shell does the sign-in, the choice
of the robot and the connection. The page uploads each move and the robot plays it on its own clock.

```sh
uv run python tools/export.py                # rebuild site/data/ (the moves, both versions, the predicted gaps)
uv run ruff check . && uv run pytest         # the data
node tests/page.cjs [<screenshots dir>]      # the page, with the daemon in mock mode; needs playwright-core and Chrome
tools/deploy.sh                              # upload the pushed site/ to the Space
```

No test moves a robot. The connection through Hugging Face is tested by hand, on a robot.

Code: [Apache-2.0](LICENSE). The moves come from Pollen Robotics' emotions and dances libraries (Apache-2.0). Community
project, not affiliated with or endorsed by Pollen Robotics.
