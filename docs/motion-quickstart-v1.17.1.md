# VP3 Vision Lab v1.17.1

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.17.1.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training, Compare movements and Catch Lab are available from every page; the header workspace selector also switches to `hand-training-v1.17.1.html` and `compare-v1.17.1.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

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

## Catch Lab — hand-controlled throwing

Open `catch-v1.17.1.html` or choose **Catch Lab** from the shared logo menu. The full-screen court shows the ball, local adaptive partner and hand/body skeleton. Optional motion readings are in Settings → Motion.

- **Pick up:** open your right thumb–index pinch, place the cursor over the ball, then pinch. The ball follows the shared stabilized hand position used by Pinch Canvas.
- **Throw:** move your right arm, then open the pinch. The recent closed-hand movement supplies direction and strength. The first opening locks the release origin; continued observed opening confirms release. Spreading the fingertips cannot charge or redirect the throw.
- **Catch:** Orbit receives reachable throws and returns toward an observed open right hand. Pinch near the incoming ball to catch and hold it again.
- **Strength:** the current hand stroke supplies relative game power. Raw wrist jitter, shoulder changes and palm size do not add power. Holding still settles to zero; a stationary release drops the ball. Moving a held pose farther from a starting point does not store energy.

Left-hand aiming has been removed. The left hand can still appear in the tracking overlay, but it has no aiming or ball-control role.

Catch reads the main Canvas's saved camera, smoothing, low-light and pinch settings and uses the same hand tracker. Reload Catch after changing those settings in Canvas. Its open, close and release confirmation match the Canvas's 80 ms timing. Delivered hand presence and capture time are tracked separately: an actual delayed observation can maintain a hold, while source capture times still determine motion and release evidence. Repeated render frames, stale packets and missing hands cannot create movement or a release.

All pickup, throwing and catching require tracked hands. Session controls start/stop, pause/reset and change partner pace. Opening Settings intentionally pauses the exchange. Reset starts a fresh exchange and closes the drawer. Catch does not run Canvas drawing/swipe gestures.

Camera processing and the adaptive game partner run locally without recording or an API key. Energy is a game mapping, not physical force. Arm/shoulder readings are diagnostic context and do not contribute to throw power. Physical webcam acceptance on the intended device remains pending.

