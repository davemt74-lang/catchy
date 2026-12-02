# VP3 Vision Lab v1.15.2

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.15.2.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training and Compare movements are available from every page; the header workspace selector also switches to `hand-training-v1.15.2.html` and `compare-v1.15.2.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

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

Physical camera accuracy and recognition acceptance still require testing on the intended device. This interface release does not alter recognition thresholds, raw data, model assets or the reusable module versions.
