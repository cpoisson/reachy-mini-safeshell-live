---
title: SafeShell Live
emoji: 🛡️
colorFrom: green
colorTo: gray
sdk: static
pinned: false
license: other
hf_oauth: true
hf_oauth_expiration_minutes: 480
short_description: Try SafeShell on your Reachy Mini
tags:
  - reachy_mini
  - reachy_mini_python_app
reachy_mini_makers:
  - hf: cpoisson
    discord: "1136235482225848387"
    linkedin: https://www.linkedin.com/in/poissoncharles
---

# SafeShell Live

Reachy Mini can hit its own shell when it moves. [SafeShell](https://github.com/cpoisson/reachy-mini-safeshell) prevents
most of these hits. Try it on your robot, in two ways:

| | Compare moves | Drive the head yourself |
|---|---|---|
| Where | In your browser | With the app, on your Reachy Mini |
| What | Nine recorded moves, with and without SafeShell | You move the head, SafeShell corrects it live |
| Correction | Computed before the move | 50 times a second, on the robot |
| To install | Nothing | The app |

No robot? See [SafeShell in a nutshell](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-explained).

## Compare moves

Sign in with Hugging Face, choose your robot, then choose a move.

**Play moves the robot.** Keep it in view. **Stop** (or Escape) holds the head where it is; it does not cut the torque.
The robot plays each move on its own: if the connection drops, Stop cannot reach it and it finishes the move.

| Move | Original | With SafeShell |
|---|---|---|
| Nod | Clear | Changed a little (1.2 mm and 1.6° at most), for more room at the front |
| Amazed | Clear | Unchanged |
| Sway, Bored | The rods hit | The rods stay clear |
| Dance, Headbang | The head and rods hit | Both stay clear |
| Lonely, Fear | The head hits | The head stays clear |
| Waiting | The head rests slowly on the shell | It still rests there |

These are predictions, made with a model of one robot. On that robot, Sway and Dance still touched slightly with an
earlier SafeShell, which kept smaller margins. A light touch can remain. The page asks for a confirmation before each
original with a predicted contact: such a move can hit the shell hard. The moves play without their sounds, so that you
can hear a contact.

## Drive the head yourself

1. In Reachy Mini Control, open the list of apps, find **SafeShell Live**, install it and start it.
2. Its page opens. The robot wakes up and moves gently to the center: leave it some room.
3. Drag the pad and the sliders, or play a move. Blue is what you ask for; the solid robot is where the robot is.

**Stop** (or Escape) holds the head. If you close the page, the head holds too. **Off** sends your requests without
SafeShell: the page asks first, because the head can then hit the shell. A light touch can remain with SafeShell, at the
front of the shell.

Source: [GitHub](https://github.com/cpoisson/reachy-mini-safeshell-live), Apache-2.0. The moves come from Pollen
Robotics' emotions library (Apache-2.0) and dances library. Robot model © Pollen Robotics, CC BY-NC-SA
([details](data/LICENSE.md)). Community project, not affiliated with or endorsed by Pollen
Robotics.
