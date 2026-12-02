# Pinch Canvas v1.13.0 — Hand controls and personal training

Open **Hand controls & training** from Canvas welcome, Help or Calibration. The guide lists 24 controls with search, categories and Active / Feedback only / Planned status. The My training tab provides named local profiles, selected-hand skeleton capture, full replay before explicit Save, reviewed examples, frozen personal-template recognition and separate fresh-attempt results.

Hand recording is **1–8 seconds**, with one selected left/right channel or both. Only the selected hand landmarks are retained. Handedness channels follow tracker labels/continuity; a manually chosen profile is not verified identity or a security boundary. No camera video or audio is saved by the hand studio. Leaving focus, changing session/profile/mirror, stopping the camera or a tracking gap over600ms invalidates unfinished recording.

Training examples remain in browser IndexedDB. Export a profile before moving devices or clearing site data. Import creates a new profile, retains capture provenance, and requires preparation again. Camera and simulation examples/results are isolated. Scores are similarities, not calibrated probabilities. This release adds personal practice recognition; it does not automatically tune live canvas click, swipe, grip or menu rules. The proposed pinch-plus-three-fingers angle-meter control remains labeled Planned.

## Hand studio quick start

1. Open `hand-training-v1.13.0.html`, then **My training**.
2. Create/select your profile. Choose a control or a custom motion name, and Left, Right or Both hands.
3. Start the camera explicitly. Show the selected hand fully; keep one person in view. Choose recording consent, then **Record example**.
4. Perform one motion and stop between1–8seconds. **Replay from start**, watch the complete skeleton, then **Save example**, or Discard.
5. Record3–5 distinct examples per motion. **Prepare recognizer** freezes the reviewed examples and fixed thresholds.
6. Select the expected movement before testing. Give separate test consent, **Record fresh attempt**, then Finish. Test skeletons never enter training; only result summaries are saved.
7. Include unrelated motion and still hands as negative checks. Physical accuracy requires new webcam attempts after freezing settings.

For a camera-free walkthrough choose **Try without a camera**. Simulated movement chooses its own explicit example label. Replay and Save a few generated examples, Prepare, then test another variation or a different motion. This tests the software flow only.

The reusable new module is `modules/pinch-hand-training/1.0.0/`, with SHA-256 provenance. Its contract is `pinch.hand-training.sample.v1`, separate from existing VP3 formats. See `docs/hand-training-v1.md`, `docs/hand-controls-v1.md` and `contracts/hand-training-v1/README.md`. VP3's current endpoint and existing immutable modules remain unchanged.

## Existing canvas, body training and comparison

The full drawing canvas, selection, grab/drag/drop, swipe-left open / swipe-right close, 10% swipe calibration, body Motion Lab, optional body video recording and Compare movements remain available. Their operating instructions follow.

# Pinch v1.13.0 — operating guide

The full ZIP includes the canvas, Motion Lab, Compare movements, all scripts, workers, models, contracts, fixtures and the reusable module. No previous installation is required. Existing training examples, personal recognition and movement comparison retain their behavior.

## What this patch fixes

**Swipe activation starts at 10%**, using the same direct percentage in Calibration, the detector, the Layers action and the live meter. The Calibration header displays both the release version and the current activation setting. Adjust the slider or use one-point minus/plus buttons; the supported range remains 1–200%. The energy scale is unchanged.

The first v1.13.0 load resets an older swipe threshold to 10% once, including v1.12.5 records that retained 100%. Other valid calibration, camera and body preferences survive. Settings saved under the new migration marker keep their chosen value on later loads. A save failure is displayed as session-only.

Tracking now preserves the freshest left/right hand channel while the opposite hand is absent. An old position from the missing hand cannot take over the moving hand merely because it is nearby. Brief label errors use the existing continuity check; sustained contradictory identity, missing observations and long interruptions still reset or reject evidence. No additional detector or recognizer is added.

## Check the 10% setting

1. Extract the complete ZIP with overwrite enabled and open `launch-v1.13.0.html`. In Calibration, confirm **Pinch v1.13.0 · Swipe activation 10%** and **Minimum swipe energy = 10%**.
2. Open a hand over exposed canvas, form **Pinch + 3 up**, wait for ready feedback, then move left to open Layers or right to close it. The first valid observed crossing of the threshold may be slightly above 10% because camera frames are discrete. An isolated jump or an unclear pose cannot act from its energy alone.
3. Confirm measured 1–2% jitter and attempts below 10% produce no action. Try each hand in both directions. Record the displayed energy when the action happens, along with the maximum energy; later follow-through can raise the peak after the sidebar has opened.
4. Show both hands, remove one, and move the remaining hand toward the missing hand's old position. The visible hand should keep its channel. Repeat in representative lighting and at the edges of the comfortable-reach area.
5. Increase the energy twice to 12%, reload and confirm 12% persists. Restore 10% afterwards. Check that other calibration settings were preserved.

Camera accuracy and low-light stability remain **Pending**. Record failures, unintended actions, camera cadence and actual energy at activation in the included physical-test template. Synthetic tests cannot establish real-camera accuracy.

## Body pause and recovery

The body-recovery fix remains: an extra detector candidate without visibly supported skeleton connections does not newly pause canvas hand controls. A candidate needs at least one skeleton connection with both endpoints passing the existing visibility, presence and in-frame checks to count as visibly supported. An unsupported extra candidate is uncertainty; it is not proof of a second visible person. Two supported candidates still interrupt canvas controls immediately. Raw candidate count and capture metadata remain unchanged, so training capture continues to reject ambiguous multiple-candidate evidence.

A persistent **Hand controls paused** card stays visible until recovery. Keep one body in view, or click/tap **Use hands only** to turn off the body mirror while leaving the hand camera running. **Retry body** restarts only the optional body detector; it does not bypass unresolved ownership. Recovery needs three distinct fresh single-body observations over at least 300 ms. Missing, stale or repeated observations cannot clear the block, and waiting alone cannot resume controls. Cached hands and unfinished gestures are cleared; show fresh open hands before starting again. A body track does not establish identity.

## Swipe through a brief hand turn

1. Move the pointer onto exposed canvas, away from buttons, and open thumb and index to arm the hand.
2. Pinch them with the middle, ring and pinky fingers extended. Wait for **Pinch + 3 up** and ready feedback. Unclear fingers cannot start a swipe; **Steady three fingers** asks for a supported initial pose.
3. Move the whole hand left to open Layers or right to close it. Watch the top hand chip show **Swiping · energy%**. The activation target is **10%** by default; each hand has independent state and counts.
4. Check the result: **Layers opened** or **Layers closed** confirms the action. **Try again** shows an insufficient attempt's achieved energy; open fully before starting another attempt. The selected energy percentage and the other recognition gates must pass; a result label confirms the action rather than the meter alone.

Once the initial pose is supported, the swipe uses the visible wrist and the palm scale measured at the start. Turning the hand edge-on can briefly make the pinch read **Open** or the finger geometry become unclear without immediately ending the swipe. **Calibration → Swipe tracking grace** sets this continuation window: **250 ms** by default, **100–400 ms** in 25 ms steps. This grace setting does not change the supported starting pose or sample requirements; Minimum swipe energy separately controls required travel and its related motion gates. A stationary open hand cannot create energy or complete a swipe by waiting.

If the whole hand or wrist disappears, **Swipe paused** shows the last observed peak. No movement while unseen is counted. The unfinished path is discarded; a return within the grace period establishes a fresh starting point with no new energy or action on that frame. Continue with measured movement, or open and retry. Missing wrist evidence also clears any pending higher-energy Layers action. If the grace expires, cancellation requires a fresh observed open before rearming. A ready or active swipe never turns into the three-second hold menu.

## Button clicks and gesture priority

Point at a visible button, pinch once, then release to click. The click works with the other three fingers raised: a button-origin pinch takes priority over starting a swipe. The same rule applies when the pointer is still stuck to the button slightly beyond its visible edge. Moving beyond the configured breakaway margin or widely spreading the fingers cancels that press. A cancelled button press cannot turn into a swipe while held.

A swipe that starts on the canvas keeps its ownership when it crosses buttons, so it cannot accidentally click them. An actual item grab, drawing or two-hand transform keeps its own priority. Hover selection, grip/drag/drop, resize, rotate, independent hand menus and the swipe-left open / swipe-right close demonstration remain available.

For the next camera test, begin with body mirror off and a light facing the hands. Test each hand in both directions, including the edge-on turn that previously changed the status to Open, then enable the mirror and repeat. Compare a brief unclear pinch with an entirely missing wrist; only measured wrist movement may add energy. Test button pinches with three raised fingers at the center and sticky edge of Layers/footer controls. Record browser, camera, lighting, distance, grace/energy settings, displayed result and actual action. Brightness assist affects only the hand detector; it does not brighten the body model's input. The physical-test template remains **Pending** until real measurements are recorded.

## Screen-edge tracking and night lighting

In the canvas, open **Calibration → Reach & lighting**. Leave Comfortable reach at the 12% default first; raise it to reach the Layers panel/footer with less hand travel. The setting affects camera navigation only, not demo positions, raw landmarks or recordings. Body mirror camera-fit settings no longer crop the interaction area.

Enable **Low-light brightness assist** only when needed. It is experimental, off by default and limited to 1.6× detector-input brightness. The live readout reports dim/dark camera images and an unsupported-filter fallback. More light facing the hands can still be necessary. Missing tracking supplies no gesture movement or action; a dashed paused pointer can linger for at most 180 ms solely as feedback. Its lifetime is separate from the swipe-specific grace window.

## Canvas selection update

Choose **Select** in the canvas. When nothing is selected, moving either hand pointer or the mouse over a visible item selects it immediately. The frontmost hit wins; if both hands arrive simultaneously, the right hand wins that frame. Selection remains latched while moving over other items or controls. Mouse clicks, touch selection and existing layer controls can still change it. Click empty canvas to clear selection. Hover does not initiate a drag, resize or rotation, and it does not run in the drawing tools or during an owned gesture.

## Open and try the feature

Extract the Full Deployment ZIP into the same HTTPS application folder, then open `compare-v1.13.0.html`. The canvas entry is `launch-v1.13.0.html`; Motion Lab is `motion-v1.13.0.html`. Each page links to the others. For local testing, serve the extracted folder with `python3 -m http.server 8000` and open `http://localhost:8000/compare-v1.13.0.html`. A file:// page is unsupported. Initial page load requests no camera.

Use **Load demo comparison** to explore without a webcam. Choose complete, slower, incomplete, missing-joint or standing-still content. The reference and attempt are distinct deterministic skeletons, clearly marked simulated. Press **Replay full attempt**, let it finish, then **Accept attempt** and **Compare movements**. Save or explicitly discard the pending comparison before loading another demo. Practice data uses its own storage and cannot establish physical accuracy.

## Choose the reference

Use **Reviewed example** to choose an existing, reviewed Motion Lab example, then **Use selected reference**. The dropdown includes original skeletons from both the original body store and the optional-video store. A duplicate ID present in both stores is excluded as ambiguous. Loading a reference takes an immutable snapshot; its stored label, landmarks and times are unchanged.

If no example exists, open Motion Lab, record one complete jumping-jack example, replay it and explicitly save it. Return to Compare, Refresh, and select it. A reference only needs one clean complete cycle; the five-example requirement belongs to preparing and evaluating the personal recognizer.

**Import skeleton** accepts a v2 body JSON or a v1 video backup with an original v2 skeleton. Replay the entire imported reference, then **Use reviewed reference**. Video bytes and processed video evidence are not copied into comparison storage. Original video review remains in Motion Lab. Legacy v1 hand files continue to load in their existing workflow; body comparison requires pose33.

## Record a separate attempt

1. Press **Start camera** and wait for one clear full-body track. The live view shows separate anatomical left and right hand states. Mirror display flips the view without swapping anatomical labels.
2. Check the explicit skeleton-recording consent control, then **Record attempt**. Begin closed, open fully and return closed. Capture lasts 2–15 seconds; the upper bound stops capture and a shorter-than-two-second recording is rejected.
3. Press **Stop recording**. The attempt remains temporary. Review and acceptance are separate from saving.
4. Press **Replay full attempt** and watch the whole original skeleton timeline. The shared playback-speed control supports 0.25×, 0.5×, 1× and 2×. A pause, focus loss, hidden page or stalled review requires a new uninterrupted replay before acceptance.
5. Press **Accept attempt**, then **Compare movements**. No training example, recognizer update, evaluation attempt or live event is created.

**Import attempt** can instead load a separate original skeleton. It is labeled imported; import does not prove an unseen performance. The same sample ID or identical body/timing evidence cannot be used as both reference and attempt. Camera-origin and simulated recordings cannot be mixed.

A >600 ms capture gap, ambiguous participant, changed participant/session, withdrawn consent, focus loss, hidden page or stopped camera invalidates unfinished capture. Nothing is silently saved. The existing background-camera preference is preserved: it can keep the stream connected, while capture and pending review stop. Returning through the browser Back/Forward Cache restores the page with the camera off.

## Inspect the comparison

Choose a complete **Reference cycle** and **Attempt cycle** when a recording contains several. Only fully observed closed–open–closed cycles are comparable. Missing required evidence interrupts the candidate cycle; a later clean cycle remains selectable, with the earlier problem still visible.

**Match movement phases** aligns three observed phases: opening, fully open and returning. Each phase receives one third of the review timeline. This is a viewing map; neither recording's original timestamps are changed. Each pane displays its own observed frame timestamp. **Original elapsed time** instead shows both recordings at the same elapsed time; a recording that has ended becomes empty rather than holding a pose as current evidence.

Use Play/Pause, the slider and Previous/Next frame to inspect observed samples. No landmark coordinates are interpolated into a missing interval. Frame stepping visits the union of original sample times mapped into the selected view. A pose older than 250 ms is not shown as current comparison evidence.

The optional **Ghost overlay** centers each skeleton at its hips and scales it by torso length with image-aspect correction. It helps compare body shape and posture in the image. It is not a shared camera position or a 3D reconstruction. Missing torso anchors suppress the affected ghost. Anatomical left/right labels retain their meaning in both mirror settings.

## Read the findings

The result displays opening/open/return/whole-cycle timing and the attempt-minus-reference differences. Open-phase measurements include wrist height in torso lengths, ankle separation in shoulder widths, and 2D elbow/knee angles. Arm-arrival timing is signed right-minus-left, with the attempt-minus-reference difference. These are observed image measurements, not an assessment of physical technique.

The score is **phase-aligned similarity from 0 to 1**, not a calibrated probability. It compares normalized features from selected complete cycles; it does not recognize arbitrary named tasks, establish identity, or prove correct exercise form. Incomplete or insufficient evidence gets **no score**. Standing still, partial cycles and expired held poses do not become complete comparisons.

**Evidence quality** lists missing joints, stale observations and sparse intervals with their original times. Inspect interval switches to the original elapsed timeline so an uncertain section outside a selected good cycle remains reachable. A clean selected cycle does not hide a bad section elsewhere.

Recording suggestions describe the affected side and evidence gap. **Prepare fresh attempt** focuses the recording controls and leaves consent unchecked. It never starts the camera, records, saves, changes training or replaces your current attempt. Save or discard the current attempt, then explicitly record when ready. A reference problem directs you to choose or record a clearer reference.

## Save, restore and export

**Save comparison** is an explicit action after review and comparison. A private comparison record contains the exact reference snapshot, attempt snapshot, attempt origin and versioned report. It is stored separately from training and evaluation. Repeated saves of the same ID are idempotent; conflicting evidence for that ID is rejected. Camera and simulated comparisons have separate databases. Limits are 50 records and 96 MiB per source database; a failed or quota-limited save is reported without a success claim.

Saved rows provide Open, Export and Delete. Opening uses the saved snapshots even if the original training example was later relabeled/deleted. Delete removes the comparison only. **Export comparison** creates one JSON backup. **Import comparison** validates both original samples and recomputes the report, then requires reference and attempt review before a separate Save. Export before clearing browser data or moving to another host; browser-private storage belongs to the current origin/profile.

## Reuse and integration

Portable detector-independent motion APIs are in the immutable `modules/pinch-motion/2.2.0/` release. The existing 2.0.0 and 2.1.0 modules also remain intact. Report and bundle documentation/fixtures are under `contracts/motion-comparison-v1/`. This patch applies the selected percentage consistently inside the existing canvas hand-swipe recognizer, calibration, action gating and feedback. Motion Lab's personal motion recognition, comparison logic and the existing v1/v2/video contracts retain their prior behavior.

Comparison reports carry `source: recorded-comparison`, original camera/simulated origin, unverified temporary participant references and observation-only semantics. They never enter the live-recognition route or call VP3. Detector conversion remains in adapters. The existing VP3 hand-only endpoint and vendored modules are unchanged.

Read `motion-verification-v1.13.0.md` for scored evidence and `motion-acceptance-plan-v1.13.0.md` for the remaining physical tests. A working simulated demo cannot establish webcam accuracy.
