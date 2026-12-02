# Pinch v1.12.2 — Compare movements operating guide

This complete release adds a dedicated **Compare movements** page to the existing canvas and Motion Lab. It compares original recorded jumping-jack skeletons, including separately recorded attempts, without changing training examples or the personal recognizer. The full ZIP contains all scripts, workers, models, contracts, fixtures, tests/evidence and the reusable module. No previous installation is required.

## Screen-edge tracking and night lighting

In the canvas, open **Calibration → Reach & lighting**. Leave Comfortable reach at the new 12% default first; raise it to reach the Layers panel/footer with less hand travel. The setting affects camera navigation only, not demo positions, raw landmarks or recordings. Body mirror camera-fit settings no longer crop the interaction area.

Enable **Low-light brightness assist** only when needed. It is experimental, off by default and limited to 1.6× detector-input brightness. The live readout reports dim/dark camera images and an unsupported-filter fallback. More light facing the hands can still be necessary. Missing tracking immediately removes gesture authority; a dashed paused pointer can linger for at most 180 ms solely as feedback.

## Canvas selection update

Choose **Select** in the canvas. When nothing is selected, moving either hand pointer or the mouse over a visible item selects it immediately. The frontmost hit wins; if both hands arrive simultaneously, the right hand wins that frame. Selection remains latched while moving over other items or controls. Mouse clicks, touch selection and existing layer controls can still change it. Click empty canvas to clear selection. Hover does not initiate a drag, resize or rotation, and it does not run in the drawing tools or during an owned gesture.

## Open and try the feature

Extract the Full Deployment ZIP into the same HTTPS application folder, then open `compare-v1.12.2.html`. The canvas entry is `launch-v1.12.2.html`; Motion Lab is `motion-v1.12.2.html`. Each page links to the others. For local testing, serve the extracted folder with `python3 -m http.server 8000` and open `http://localhost:8000/compare-v1.12.2.html`. A file:// page is unsupported. Initial page load requests no camera.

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

Portable detector-independent APIs are in `modules/pinch-motion/2.2.0/`. The existing 2.0.0 and 2.1.0 modules remain intact. New report and bundle documentation/fixtures are under `contracts/motion-comparison-v1/`. Recognition and the existing v1/v2/video contracts retain their prior behavior.

Comparison reports carry `source: recorded-comparison`, original camera/simulated origin, unverified temporary participant references and observation-only semantics. They never enter the live-recognition route or call VP3. Detector conversion remains in adapters. The existing VP3 hand-only endpoint and vendored modules are unchanged.

Read `motion-verification-v1.12.2.md` for scored evidence and `motion-acceptance-plan-v1.12.2.md` for the remaining physical tests. A working simulated demo cannot establish webcam accuracy.
