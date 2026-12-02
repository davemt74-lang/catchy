# VP3 Vision Lab v1.18.0

VP3 Vision Lab is the user's motion capture and training workspace. Pinch Canvas is the frontside canvas feature. The three Vision Lab editors share one full-screen layout: Motion capture, Hand training and Compare movements.

## Navigation

Open `vision-lab.html` or `motion-v1.18.0.html`. Hover over or click the logo for the shared workspace menu. Pinch Canvas is Home. Motion capture, Hand training, Compare movements and Catch Lab are available from every page; the header workspace selector also switches to `hand-training-v1.18.0.html` and `compare-v1.18.0.html`. Pinch Canvas opens the frontside canvas. Use the left tabs to change tools. Long tool sections scroll inside their panel; the document stays fixed. On narrow screens, use the panel toggle or a tool tab to open the drawer, and Escape or the panel toggle to return to the preview.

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

## Catch Lab: loading, palm turn and retrieval

Open `catch-v1.18.0.html`, or choose **Catch Lab** from the logo menu on any workspace. Start the camera. The existing hand and body skeleton remain visible; the Motion drawer holds optional diagnostics and review.

1. Open the right thumb–index pinch, aim the pointer over the ball, and pinch to pick it up. Keep that pinch closed to hold the ball normally.
2. While holding, bring the middle fingertip into the pinch to load a throw. The ball keeps its horizontal lane while your actual hand skeleton remains live. Pull back in view to build a bounded load.
3. Make the forward throwing motion. Turning the palm from up toward down adds a finishing boost when valid 3D palm tracking is available. A faster qualified turn adds more of that bounded boost. A turn by itself does not throw the ball.
4. Open the remaining pinch to release. The first observed opening fixes the throw evidence, and continued actual opening confirms it. A short fading release window retains the finishing boost briefly; holding the gesture indefinitely does not bank maximum energy.
5. To cancel a loaded throw, lift the middle finger while keeping thumb and index pinched. The ball returns to ordinary hold with its stored load cleared.
6. Keep the right hand open while Orbit prepares a return. Pinch near the incoming ball to catch. Holding a pinch continuously cannot catch a return.

Index-first release is optional. Ordinary thumb–index pickup remains available. Add middle to load a powered throw; a visible palm turn is optional. Opening without loading drops the ball. The left hand has no aiming or ball-control role. Mouse, touch and keyboard cannot throw or catch.

Orbit catches reachable throws. If a throw lands short or wide, Orbit travels to the landed ball, picks it up, carries it back, and prepares another return. A stationary release is a drop; it also gets retrieved. Physics determines where the throw lands rather than guaranteeing a hit on the partner.

### Reading the meter

The small on-court meter appears during a loaded hold. **Load** shows the current stored backpull; **Turn** shows the finishing palm-turn contribution. Unavailable rotation data is labeled unavailable and adds zero rotation energy. Brief tracking uncertainty clears unfinished charge while the game preserves the held-ball recovery path. Raw wrist noise and changing shoulder visibility do not add energy.

The throw report shows load, turn and actual launch loft. Strength and loft are game mappings from camera observations. These values are not measurements of physical force, real-world throwing distance or whole-body biomechanics.

### Optional personal response

Open **Settings → Motion** after a real throw and label it **Gentle**, **Normal** or **Fast**. Make a distinct throw for each label. Three valid load samples set a comfortable backpull reference. Three separately qualified, increasing turn speeds also personalize the palm-turn response. Missing turn data leaves the default turn response active. Reset restores defaults. The profile stays in this browser and does not change the main Canvas calibration.

### Optional last-throw review

In **Settings → Motion**, enable skeleton review before the throw, close the drawer and resume. After releasing, reopen Motion to play or scrub the last recorded skeleton. The marker identifies the first opening observation, separately from release confirmation. Only a bounded in-memory skeleton buffer is retained; no camera video, audio or upload is made. Turning review off, resetting the rally or leaving the page clears it. Opening the drawer pauses gameplay and does not record new samples.

### Installing this release

Use the complete **Full Deployment** ZIP. Extract into the existing `/pinch/` directory with overwrite enabled and keep the supplied folder structure. `index.html` belongs directly inside that directory. Open `launch-v1.18.0.html` for Home or `catch-v1.18.0.html` for the game; the new filenames avoid an older cached entry. Confirm **v1.18.0** in the header.

Physical-camera acceptance for the new load and palm-turn gestures remains a separate device test. Use ordinary and dim lighting, comfortable near/mid/far distances, and normal motion; record failures as well as successful catches.
