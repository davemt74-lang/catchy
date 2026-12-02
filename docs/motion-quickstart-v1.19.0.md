# VP3 Vision Lab v1.19.0

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.19.0.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training, Compare movements and Catch Lab are available from every page; the header workspace selector also switches to `hand-training-v1.19.0.html` and `compare-v1.19.0.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

## Motion capture

In Capture, start the camera, enter a motion name, confirm recording consent and record 2–15 seconds. Optional video requires its own choice and is recorded without audio. After capture, review the original recording in the main stage. Use Play/Pause, Restart, speed, frame stepping and the timeline. Seeking or stepping does not complete the required full replay. Save or discard in Examples; retaining optional video is a separate checkbox.

The timeline derives skeletons, original timestamps and observed movement phases from the selected recording. Missing evidence stays visible. Processed video analysis uses its own media clock and never replaces original training observations.

Prepare the saved examples in Train, then use Test for a fresh attempt. Evaluation stays separate from training. Settings includes camera/display controls, tracking diagnostics and explicitly labeled simulated practice.

## Hand training

Choose or create a local profile from Capture, choose camera or simulated input, and select a control/motion name. Capture an example, review its complete skeleton playback in Examples, then Save. In Train, prepare the recognizer and test a new attempt. Controls contains the existing catalog and Train this movement shortcuts. Settings contains profile management and display/camera preferences.

Pause/resume and speed changes preserve watched progress. Seeking, stepping, focus loss or a covered mobile preview interrupts an unfinished full review. Starting playback exposes the preview on mobile.

## Compare movements

Choose and review a reference, record or import a separate attempt, replay and accept it, then compare. Analysis contains cycles, alignment, observations and evidence gaps. Saved holds explicit save/export/import and saved comparisons. Settings contains camera, tracking and simulated practice. The central stage switches among the live camera, side-by-side skeletons and ghost overlay. Reference and attempt retain separate original clocks during phase alignment.

## Data and integration

Existing examples, local profiles, storage keys and formats are preserved. Local profiles organize browser data; they are not account sign-in or verified identity. Export a backup before clearing browser storage. The interface name does not change the existing VP3 endpoint contracts or enable automatic training uploads. Replays and comparisons create no live actions.

Physical camera accuracy and recognition acceptance still require testing on the intended device. Motion capture and hand training retain their recognition thresholds, raw data, model assets and reusable module versions.

## Catch Lab: pinch, move, release

Open `catch-v1.19.0.html` and start the camera. The existing layout, shared hand pointer and hand/body overlay remain in use.

1. Open your right thumb–index pinch and place its pointer over the ball.
2. Pinch to pick up and hold the ball.
3. Move your hand in the direction of the throw, then open that same pinch while moving. A comfortable upward or diagonal toss is a useful first trial.
4. Open your hand for Orbit's return and pinch as the ball reaches your pointer to catch it.

The current throw uses one thumb–index pinch. Middle finger position, a backswing stage, a palm-turn stage and the old load profile do not control it. A stationary release drops the ball. Recent coherent hand movement supplies relative throw strength; the last movement direction supplies heading and loft. Faster movement changes strength without changing the launch angle for the same heading. Downward movement produces a lower throw and may hit the floor sooner.

The ball travels forward into the court as a game mapping from the observed two-dimensional movement. This does not measure absolute depth, physical velocity or force. Motion occurring entirely between camera captures cannot be reconstructed.

### Release and grip

The first qualified opening fixes the last closed hand position and motion. Continued opening confirms release. Finger spreading cannot add speed or move that launch point. A bounded, cadence-aware release window tolerates ordinary timing differences; observed rest and tracking uncertainty clear movement evidence. Missing or contradictory contact evidence cannot release the ball. The stable shared pointer and thumb–index contact-retention checks are retained.

### Throw power and review

The existing on-court meter shows current relative throw power. It is feedback about recent movement, not a charge that builds by waiting. Wrist/body noise does not add power. The old backpull/turn calibration profile is not applied to the new mechanism; saved profile data is preserved.

Optional skeleton review remains in Settings → Motion. Enable it before throwing, close Settings to play, then reopen Motion to inspect the release. It records only a short in-memory skeleton buffer, without video/audio or uploads.

Orbit still retrieves short, wide or dropped balls and returns them after a fresh open right hand. The left hand does not aim. Pickup, throw and catch use tracked hands; session buttons only manage the camera or game.

### Install

Use the complete Full Deployment ZIP and extract it into the existing `/pinch/` folder with overwrite enabled. Open `catch-v1.19.0.html`; Home is `launch-v1.19.0.html`. Confirm v1.19.0 in the header.

### Physical test

Begin with a stationary held pinch, then try a gentle, normal and faster upward toss, releasing the same pinch during movement. Check whether direction, strength and release timing feel predictable. Repeat with diagonal and downward movement, a stopped hand, brief fingertip occlusion and a returned catch. Record unsuccessful attempts too. Automated software checks do not establish physical camera usability.
