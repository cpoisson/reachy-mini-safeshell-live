# reachy-mini-safeshell-live

Try [SafeShell](https://github.com/cpoisson/reachy-mini-safeshell) on a Reachy Mini, in two ways, from one Hugging Face
Space: **[SafeShell Live](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-live)**.

- **Compare moves**, in the browser: nine recorded moves, as the original or with SafeShell.
- **Drive the head yourself**, with an app on the robot: SafeShell corrects the head live.

What each one does, and its limits: [site/README.md](site/README.md).

![The first screen: the robot, then the two choices](docs/welcome.png)

| Folder | What it is |
|---|---|
| `site/` | The Space: a static page without a build step. Pollen's host shell does the sign-in, the choice of the robot and the connection. The page uploads each move and the robot plays it on its own clock. |
| `app/` | The robot app, `reachy_mini_safeshell_live`. The robot serves its page and runs SafeShell. It shares the 3D robot, the style and the moves of `site/`. |
| `tools/` | The data of the moves, and the deployment. |

## The app on a computer

```sh
uv run --project app python -m reachy_mini_safeshell_live.local
```

The same page, simulated. **Connect robot** changes to a robot: it wakes up and moves gently to the center. SafeShell then
runs on the computer.

## Checks

```sh
uv run ruff check . && uv run pytest         # the data of the moves
node tests/page.cjs [<screenshots dir>]      # the page of the Space
node tests/app.cjs [<screenshots dir>]       # the page of the app, on a computer
node tests/installed.cjs [<screenshots dir>] # the app, installed and started as on a robot
```

The three page tests use a daemon in mock mode; they need playwright-core and Chrome, and the last two a Python with
SafeShell (`PYTHON=...`). No test moves a robot. The connection through Hugging Face is tested by hand, on a robot.

```sh
uv run python tools/export.py                # rebuild the moves, both versions, and the predicted gaps
# tools/export_frames.py rebuilds the poses of the 3D robot: see its header
```

Release: [docs/release.md](docs/release.md).

Code: [Apache-2.0](LICENSE). Robot model: © Pollen Robotics, CC BY-NC-SA ([details](site/data/LICENSE.md)). The moves come from Pollen Robotics' emotions and dances libraries (Apache-2.0). Community
project, not affiliated with or endorsed by Pollen Robotics.
