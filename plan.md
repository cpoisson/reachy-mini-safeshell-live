# SafeShell Live: plan

Status: built, tested without a robot. The first run on a real robot is still to do.

## Goal

Play a move on a real Reachy Mini, as the original or with SafeShell, and see the difference. This is the robot
companion to the browser demo, SafeShell Explained.

## Moves

Gaps are predicted with SafeShell 0.1.0a4 and `reachy_mini` 1.16.0. The prediction includes motor lag and overshoot.
**Head** is the smallest gap to the shell. **Rods** is the smallest slack of the rod rule. A negative value is a
predicted contact.

| Move | Shows | Head, original → SafeShell (mm) | Rods, original → SafeShell (mm) | Frames changed | Seen on the robot, original |
|---|---|---|---|---|---|
| `simple_nod` | SafeShell changes nothing | 8.1 → 8.1 | 4.8 → 4.8 | 0 % | No contact |
| `amazed1` | SafeShell changes nothing | 9.4 → 9.4 | 11.3 → 11.3 | 0 % | No contact |
| `side_to_side_sway` | **Rods only**: rods 2, 3 and 5 | 16.8 → 14.7 | **-7.3** → 0.5 | 89 % | The rods hit both sides |
| `boredom2` | **Rods only**: rods 3 and 4, small correction | 8.3 → 8.3 | **-7.9** → 0.2 | 15 % | Not labelled |
| `dance2` | **Head and rods**: rods 3 and 4 | **-11.5** → 2.2 | **-7.7** → 0.5 | 56 % | Shell and rod contact |
| `headbanger_combo` | Back of the head, fast | **-0.7** → 6.8 | **-1.3** → 2.1 | 99 % | Hard hit |
| `lonely1` | Right cheek | **-12.5** → 2.9 | 10.4 → 8.2 | 43 % | Contact |
| `fear1` | The command is safe, the overshoot hits | **-2.5** → 4.8 | 3.3 → 2.8 | 41 % | Hard hit at the back |
| `waiting` | Slow rest on the shell, kept by design | -6.2 → -5.9 | 9.7 → 9.8 | 14 % | Slow touch, acceptable |

With SafeShell, the operator still saw slight rod touches on `side_to_side_sway` and `dance2` (development versions,
one robot). The demo must not promise zero contact.

Left out: `dying1` (heavy hit, and its correction loses expression) and `helpful1` (still touched after correction).

## Screen

- The list of moves, each with a **Head**, **Rods**, **Head + rods** or **Clear** label.
- Connection state of the robot.
- **Play with SafeShell** (default), **Play original**, **Stop** (also Escape).
- During a move: the predicted head gap and rod slack, for the original and for SafeShell.

## Warning

Shown before **Play original**, each time, when a contact is predicted:

| Case | Text |
|---|---|
| Head | The head is predicted to hit the shell. Play anyway? |
| Rods | The rods are predicted to hit the shell. Play anyway? |
| Both | The head and rods are predicted to hit the shell. Play anyway? |

`waiting` gets a note, not a warning: "The head rests on the shell."

The warning must not use `check()`. `check()` tests commanded head poses only: it returns OK for
`side_to_side_sway`, `boredom2` and `fear1`. Use the predicted head gap and rod slack.

## Technical approach

- An installable Reachy Mini app: it runs on the robot and serves its page on port 8042. GitHub is the source, a Hugging
  Face Space distributes it. From a computer, `safeshell-live` serves the same page on localhost. Both use the
  `reachy_mini` SDK.
- Corrected moves: `safeshell.adjust(move)`. Both versions use the same start pose, timing, antennas and speed (1x).
- One playback loop for both versions. `safeshell.play()` has no stop, so the app needs its own loop at 50 Hz.
- Stop ends the stream, then holds the measured pose. It does not cut the torque.
- Before a move: go to neutral, then to the first frame. After it: return to neutral. Face tracking and speech wobble
  must be off, because the daemon adds them after SafeShell.
- The predictions come from `PredictiveFilter.predict_move`, which is internal and can change: SafeShell is
  pinned to 0.1.0a4. The app computes the predictions at each start.

## Existing work

`reachy_mini_collisions_study/demo/live_ui.py` already plays original and filtered moves on the robot. It is an
operator tool, tied to the study's code, and its default page has no warning. This app has its own small player, on the
`reachy_mini` SDK, with the same steps: neutral, first frame, move, neutral, and hold on Stop.

The study says "Never replay a known hit unfiltered". This app makes a deliberate exception, after the warning.
The study's rule does not change.

## Tests

- Mock robot: same timing for both versions, warning on every predicted contact (rods included), no motion without
  the confirmation, Stop during entry, playback and return.
- Real robot: Charles only. Order: `simple_nod`, then each move with SafeShell, then the originals.

## To decide after the first run

1. `boredom2` has no robot label. Keep it if the original shows a visible or audible rod contact.
2. Sounds: the emotions have a sound file, the dances do not. The app plays no sound, so that a contact can be heard.
