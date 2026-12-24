---
title: SafeShell Live
emoji: 🐢
colorFrom: green
colorTo: gray
sdk: static
pinned: false
license: other
hf_oauth: true
hf_oauth_expiration_minutes: 480
short_description: Play Reachy Mini moves with and without SafeShell
tags:
  - reachy_mini
reachy_mini_makers:
  - hf: cpoisson
    discord: "1136235482225848387"
    linkedin: https://www.linkedin.com/in/poissoncharles
---

# SafeShell Live

Connect to your Reachy Mini and play nine moves, as the original or with
[SafeShell](https://github.com/cpoisson/reachy-mini-safeshell). See and hear the difference. No robot? See the
[3D demo](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-explained).

Sign in with Hugging Face, choose your robot, then choose a move. Nothing to install.

**Play moves the robot.** Keep it in view. **Stop** (or Escape) holds the head where it is; it does not cut the torque.
The robot plays each move on its own: if the connection drops, Stop cannot reach it and it finishes the move.

| Move | Original | With SafeShell |
|---|---|---|
| Nod, Amazed | Clear | Unchanged |
| Sway, Bored | The rods hit | The rods stay clear |
| Dance, Headbang | The head and rods hit | Both stay clear |
| Lonely, Fear | The head hits | The head stays clear |
| Waiting | The head rests slowly on the shell | It still rests there |

These are predictions, made with a model of one robot. On that robot, Sway and Dance still touched slightly with
SafeShell. The app asks for a confirmation before each original with a predicted contact: such a move can hit the
shell hard. The moves play without their sounds, so that you can hear a contact.

Source: [GitHub](https://github.com/cpoisson/reachy-mini-safeshell-live), Apache-2.0. The moves come from Pollen
Robotics' emotions library (Apache-2.0) and dances library. Robot model © Pollen Robotics, CC BY-NC-SA
([details](data/LICENSE.md)). Community project, not affiliated with or endorsed by Pollen
Robotics.
