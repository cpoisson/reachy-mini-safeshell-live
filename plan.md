# SafeShell Live: plan

Status: built, tested without a robot. The first run on a real robot is still to do.

## Goal

Play a move on a real Reachy Mini, as the original or with SafeShell, and see the difference. This is the robot
companion to the browser demo, SafeShell Explained.

## Moves

Gaps are predicted with SafeShell 0.1.0a7 and `reachy_mini` 1.16.0. The prediction includes motor lag and overshoot.
**Head** is the smallest gap to the shell. **Rods** is the smallest gap between a rod, with its end at the head,
and the rim. A negative value is a predicted contact.

| Move | Shows | Head, original → SafeShell (mm) | Rods, original → SafeShell (mm) | Frames changed | Seen on the robot, original |
|---|---|---|---|---|---|
| `yeah_nod` | SafeShell changes nothing | 13.2 → 13.2 | 12.9 → 12.9 | 0 % | Not labelled; smallest measured gap 13.0 mm |
| `amazed1` | SafeShell changes nothing | 9.4 → 9.4 | 8.8 → 8.8 | 0 % | No contact |
| `side_to_side_sway` | **Rods only**: rods 2, 3 and 5 | 16.8 → 14.0 | **-1.8** → 6.6 | 95 % | The rods hit both sides |
| `boredom2` | **Rods only**: rods 3 and 4, short correction | 8.3 → 6.6 | **-2.5** → 2.6 | 16 % | Not labelled |
| `dance2` | **Head and rods**: rods 3 and 4 | **-11.5** → 2.9 | **-2.3** → 1.0 | 63 % | Shell and rod contact |
| `headbanger_combo` | Back of the head, fast | **-0.7** → 10.2 | 2.7 → 7.1 | 100 % | Hard hit |
| `lonely1` | Right cheek | **-12.5** → 3.0 | 7.9 → 5.7 | 44 % | Contact |
| `fear1` | The command is safe, the overshoot hits | **-2.5** → 4.8 | 3.1 → 3.1 | 43 % | Hard hit at the back |
| `waiting` | Slow rest on the shell, kept by design | -6.2 → -5.9 | 5.7 → 5.8 | 14 % | Slow touch, acceptable |

With SafeShell, the operator still saw slight rod touches on `side_to_side_sway` and `dance2` (development versions
with smaller margins, one robot). The demo must not promise zero contact.

Left out: `simple_nod` (clear, but SafeShell changes it a little since 0.1.0a5), `dying1` (heavy hit, and its correction
loses expression) and `helpful1` (still touched after correction).

## Screen

- The list of moves, each with a **Head**, **Rods**, **Head + rods** or **Clear** label.
- **Play with SafeShell** (default), **Play original**, **Stop** (also Escape).
- During a move: the predicted gap of the head or of the rods, for the original and for SafeShell.

## Warning

Shown before **Play original**, each time, when a contact is predicted:

| Case | Text |
|---|---|
| Head | The head is predicted to hit the shell. Play anyway? |
| Rods | The rods are predicted to hit the shell. Play anyway? |
| Both | The head and rods are predicted to hit the shell. Play anyway? |

`waiting` gets a note, not a warning: "The head rests on the shell."

The warning must not use `check()`. `check()` tests commanded head poses only: it returns OK for
`side_to_side_sway`, `boredom2` and `fear1`. Use the predicted gaps of the head and the rods.

## Technical approach

- A web app in a static Hugging Face Space. Pollen's host shell does the sign-in, the choice of the robot and the
  connection. GitHub is the source.
- Corrected moves: `safeshell.adjust(move)`, computed ahead of time by `tools/export.py`. Both versions use the same
  timing, antennas and speed (1x).
- The page uploads the whole sequence (neutral, move, neutral) and the robot plays it on its own clock. The network does
  not change the motion. If the connection drops, Stop cannot reach the robot and it finishes the move.
- Stop ends the move, then sets the target to the measured pose, so that the motors do not press on the shell. It does
  not cut the torque.
- Face tracking and speech wobble are switched off before each move: the daemon adds them after SafeShell.
- The predictions come from `PredictiveFilter.predict_move`, which is internal: SafeShell is pinned to 0.1.0a7.
  The gap of the rods comes from `rod_c` (the shafts) and `rod_ends` (the ends at the head), as in the app. `rod_slack` is not a
  gap: it includes SafeShell's margins and its allowance for speed.

## Existing work

`reachy_mini_collisions_study/demo/live_ui.py` already plays original and filtered moves on the robot. It is an
operator tool, on the local network, and its default page has no warning.

The study says "Never replay a known hit unfiltered". This app makes a deliberate exception, after the warning.
The study's rule does not change.

## Tests

- Without a robot: the data, and the page with the daemon in mock mode.
- Real robot: Charles only. Order: `yeah_nod` with a Stop, then each move with SafeShell, then the originals.

## To decide after the first run

1. `boredom2` has no robot label. Keep it if the original shows a visible or audible rod contact.
2. Sounds: the emotions have a sound file, the dances do not. The app plays no sound, so that a contact can be heard.
3. Add the `reachy_mini_js_app` tag to `site/README.md`: it lists the app in Pollen's catalogue.
