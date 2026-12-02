# Vision Lab v1.21.0 — guided training feedback

The existing Motion Capture, Hand Training and Compare editors now explain readiness, show tracking during capture, and assess the original recorded skeleton before it is saved or accepted. Their layout, camera controls, saved countdown, reviewed examples and recognition algorithms are preserved.

The capture coach distinguishes a camera that is off, a paused page, missing or stale tracking, a cropped selected hand, multiple people, an acquiring body track and a complete body view. Lighting advice appears only when the hand tracker supplies an actual measured dim/dark flag. The compact preview cue stays out of the way of the skeleton.

During capture, feedback shows captured-frame count and recording time. Weak tracking is explained; an interrupted recording has a direct recovery message and Retry. Leaving the page or losing the camera continues to cancel/discard capture through the existing recorder and countdown lifecycle.

Review feedback uses observed timestamps and landmarks: frame count, duration, frame rate, required points in view and the longest pause between frames. Body teaching also uses the existing jumping-jack counter to explain whether a full closed/open/closed cycle was observed. Comparisons and negative test attempts do not require a teaching cycle. A steady hand pose can be a clear example. Feedback describes data quality, not human recognition accuracy.

New local recordings offer Replay, Retry recording and Save. Retry discards the pending example, retains its setup and saved delay, and creates fresh evidence after a new countdown. The new recording must be replayed before Save. Saved examples, imported originals, models and existing comparisons are not overwritten by Retry. If the camera is off, Retry returns to capture with an instruction to start it explicitly.

The coach is advisory. It adds no permission checkbox or quality approval gate to Save. The existing full-replay and data-format requirements still apply. Original skeletons and SDK/sample contracts are unchanged; quality feedback is computed locally and is not added to training data or uploaded.

## Release and acceptance

Extract the complete deploy ZIP and open `motion-v1.21.0.html`, `hand-training-v1.21.0.html` or `compare-v1.21.0.html`. Default installation entry points and workspace links load the same release. The full Pinch Canvas, local models/vendor assets and assisted Catch game with three-finger pickup remain included.

Acceptance covers readiness boundaries, missing points, timestamp gaps, still poses, complete/incomplete body cycles, recovery text, immutable inputs, safe status rendering and regular/versioned module parity. Desktop/mobile Chromium and WebKit journeys exercise the extracted ZIP, actual editor controls, recorders, replay and IndexedDB, with synthetic detector observations. Retry must change sample identity, reset review, retain setup and leave saved learning unchanged. Stop labels retain their text nodes between status refreshes so Safari can complete a tap. A quality warning must leave the normal reviewed Save action available.

CI publishes measured results and the software scorecard under `docs/results/v1.21.0`. Physical webcam accuracy and comfort remain pending real-person testing.
