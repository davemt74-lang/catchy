# VP3 Vision Lab v1.17.0

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.17.0.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training, Compare movements and Catch Lab are available from every page; the header workspace selector also switches to `hand-training-v1.17.0.html` and `compare-v1.17.0.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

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

## Catch Lab — direct throwing and separate aiming

Open the current `catch-v1.17.0.html` or choose **Catch Lab** from the shared logo menu. The full-screen playing area keeps the tracked hands/body, ball and local adaptive partner visible. Detailed motion and energy readings are in Settings → Motion.

- **Right hand:** open your thumb–index pinch, place its cursor over the ball, then pinch to pick it up. The ball follows the hand. Move the arm and open the pinch to throw; pinch near the incoming ball to catch.
- **Left hand:** move the mint aim marker to set direction. It does not pick up the ball or generate energy. If the left hand leaves view, the right wrist's latest movement supplies the throwing direction.
- **Release:** the first opening observation locks the release position, direction and measured energy. Fresh continued opening confirms it; movement during confirmation cannot rewrite the throw. A brief opening wobble or a lost hand cannot release the ball.
- **Range:** measured right-wrist motion supplies relative energy. More energy produces a faster, longer flight; the left-hand marker is a direction cue, not a guaranteed landing point. Opening a still hand drops the ball without counting a throw. There is no pull-back distance charge or automatic steering toward Orbit.
- **Return:** Orbit moves within its reach, receives a successful throw, waits for the right hand to open, then signals and sends a return. A right-hand pinch near arrival catches it.

Catch uses the same hand model and adaptive pointer smoothing as Pinch Canvas, and reads its saved camera choice, smoothing, low-light and pinch settings. Reload Catch after changing these settings in Canvas. Its motion interpretation now rejects bounded small wrist jitter, keeps its size reference stable during a hold, and uses the main canvas's 80 ms opening confirmation. Its display bridges short delivery gaps independently of gameplay authority; source timestamps still determine whether an observation can pick up, throw or catch. A real loss clears movement evidence, and hidden pages or deliberate pauses stop interaction.

Start the camera explicitly. All pickup, throwing and catching require tracked hands; session controls only start/stop, pause/reset or change partner pace. Catch has no manual gameplay substitute and does not run canvas drawing/swipe gestures.

Camera processing and the adaptive game partner run locally without recording or an API key. Energy, arm extension, shoulder movement and alignment are image-based game feedback, not physical energy measurements. Throw-motion training remains future work. Physical webcam acceptance on the intended device is still pending.

