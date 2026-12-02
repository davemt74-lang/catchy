# Pinch v1.14.0 — tracking health and responsive controls

Open Calibration using the top-right gear. Tracking health is the first section. Expand “Timing and processing details” for observation age, software timings and UI counters.

1. Start the camera explicitly. The panel reports camera observations, fresh hand/body results, software timing, and each hand’s current condition and gesture.
2. Open Calibration while testing a swipe. The hand card reports the same energy, target and reason as the existing swipe meter. Missing observations never add energy.
3. Copy diagnostic report after a problem. If clipboard access is unavailable, choose Download report. The report includes software/model versions, processing path, calibration and UI work counters; it contains no camera frames or raw landmarks.
4. Pointer smoothing now adapts to movement speed. Existing millisecond values remain the smoothing strength at rest; zero disables it. Fast movements receive less filtering delay. Swipe energy, rotation measurements and training keep their raw landmarks.
5. Test buttons, Layers, drawing, grip/drop, two-hand edits and undo. Target geometry refreshes when layout changes, and every activation still checks current target visibility and location.

## Existing workspaces

The hand-controls guide and personal training remain at hand-training-v1.14.0.html. Motion Lab is motion-v1.14.0.html, and movement comparison is compare-v1.14.0.html. Their workflows and acceptance limits are unchanged; see the earlier v1.13.0 quick start for details, using these current entry URLs.

The reusable motion 2.2.0 and hand-training 1.0.0 modules are unchanged. Pinch-plus-three-finger rotation remains Planned; this performance release does not turn feedback-only or planned controls into actions.

## Measurement meaning

Camera rate counts distinct video times observed by the page and may undercount under page load. Hand and body rates count detector results, including frames with no detected hand/body. Observation age starts at software submission, and processing time excludes camera exposure and display latency. These values are diagnostic measurements, not a tracking-accuracy percentage.

Test real lighting, distances, hand crossings and camera interruptions on the intended device before rating physical tracking.
