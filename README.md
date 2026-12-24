---
title: SafeShell Live
emoji: 🐢
colorFrom: green
colorTo: gray
sdk: static
pinned: false
license: apache-2.0
short_description: Play Reachy Mini moves with and without SafeShell
tags:
  - reachy_mini
  - reachy_mini_python_app
reachy_mini_makers:
  - hf: cpoisson
    discord: "1136235482225848387"
    linkedin: https://www.linkedin.com/in/poissoncharles
---

# SafeShell Live

Play nine moves on your Reachy Mini, as the original or with
[SafeShell](https://github.com/cpoisson/reachy-mini-safeshell), and see and hear the difference. No robot? See the
[3D demo](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-explained).

![The page during the original Sway: the rods go below the shell line, the SafeShell version stays above it](site/screen.png)

## Use

Install **SafeShell Live** from the robot's dashboard, start it, then open its page (`http://reachy-mini.local:8042`).
The first start downloads Pollen's moves and prepares them.

**Play moves the robot.** Keep it in view. **Stop** (or Escape) holds the head where it is; it does not cut the torque.

## Moves

| Move | Original | With SafeShell |
|---|---|---|
| Nod, Amazed | Clear | Unchanged |
| Sway, Bored | The rods hit | The rods stay clear |
| Dance, Headbang | The head and rods hit | Both stay clear |
| Lonely, Fear | The head hits | The head stays clear |
| Waiting | The head rests slowly on the shell | It still rests there |

These are predictions, made with a model of one robot. On that robot, Sway and Dance still touched slightly with
SafeShell. The app asks for a confirmation before each original with a predicted contact: such a move can hit the
shell hard.

The moves play without their sounds, so that you can hear a contact.

## Develop

[GitHub](https://github.com/cpoisson/reachy-mini-safeshell-live) is the source. The
[Space](https://huggingface.co/spaces/cpoisson/reachy_mini_safeshell_live) distributes the app.

```sh
uv run safeshell-live --host <robot-ip>   # from a computer, without installing on the robot
uv run pytest                             # a mock robot and the daemon's mock mode; no robot moves
uv run ruff check .
scripts/deploy.sh                         # upload the pushed commit to the Space
```

Community project, not affiliated with or endorsed by Pollen Robotics. Code: [Apache-2.0](LICENSE). The moves come from
Pollen's libraries and are not included.
