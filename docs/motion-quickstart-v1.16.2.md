# VP3 Vision Lab v1.16.2

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.16.2.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training, Compare movements and Catch Lab are available from every page; the header workspace selector also switches to `hand-training-v1.16.2.html` and `compare-v1.16.2.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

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

## Catch Lab

Catch Lab uses the main Pinch Canvas layout: a full-page light canvas with floating header, hand status, energy and body-status cards, and a bottom session toolbar. The settings button opens Play, Motion and Guide tabs in a drawer with its own scrollbar. The document stays fixed.

Mirror view is on by default and draws the shared MediaPipe body skeleton and detailed hands across the canvas. The camera preview thumbnail is optional and off by default; hiding it does not hide the main skeleton. Partial body observations and hands-only fallback are labeled. On phones and short screens, the detailed readings move into the Motion tab.

Open `catch-v1.16.2.html` or choose **Catch Lab** from the shared logo menu. This separate full-screen court has its own hand controls, a perspective 3D ball, ballistic flight and Orbit, a local adaptive catch partner. Canvas drawing and swipe controls do not run on this page.

Start the camera explicitly. Open a thumb–index pinch, aim over the ball, close to pick it up, move the throwing arm and open to release. Relative throw energy comes from fresh raw wrist motion; visible shoulders/elbows add projected arm-extension, shoulder-movement and alignment feedback. The partner moves within its reach to intercept, waits for a fresh open hand, signals the return target and throws back. Pinch near arrival to catch. Gentle, Balanced and Sport adjust the pace; the partner also adapts gradually to rally results.

The camera starts off. Press Start camera to connect it; all pickup, throw and catch actions require fresh tracked hand observations. There are no mouse, touch, keyboard or button substitutes for those actions. Pause, reset, partner pace and camera controls manage the session. A brief hand-tracking gap shows a small recovery hint and keeps the camera processing. A continuing pinch must be confirmed again from fresh nearby observations before holding resumes; reopening during actual loss does not throw. Camera-start cancellation remains independent.

`catch-game.js`, `catch-motion.js`, `catch-view.js` and the camera adapter are ordinary ES modules for later host integration. No new provider key or service is required. Camera frames are processed locally without recording. This is game AI and image-based feedback, not physical energy measurement or a calibrated biomechanical assessment. Physical webcam acceptance remains pending.


### Catch Lab recovery in v1.16.2

Passive logo-menu hover and focus changes while the page remains visible no longer pause the rally or cancel camera startup. Hiding/leaving the page and an intentional Pause still stop interaction. Opening Settings deliberately pauses the session. A short tracking interruption freezes held ownership while fresh observations are reacquired; it does not cover the court with a Resume popup or dim the canvas. Repeated same-size resize notifications preserve gesture arming. Slower camera cadence can now contribute real wrist-speed samples to the energy estimate. Physical webcam acceptance remains pending.

After a render stall, the inline status says the camera is catching up. The first fresh capture after the stall starts a new exchange automatically and preserves the score. That recovery frame cannot perform a pickup, throw or catch; open your pinch and pick up the ball again. A deliberate Pause or hidden page still requires Resume.
