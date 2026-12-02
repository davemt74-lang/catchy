# VP3 Vision Lab v1.16.1 verification

## Implemented changes

Catch Lab matches the main Pinch Canvas layout: a full-page light canvas, shared logo menu, floating camera/mirror controls, hand status and live energy feedback, body status, bottom session toolbar, and a closed-by-default settings drawer. No full-page scrolling. Pickup, throw and catch remain tracked-hand-only.

The full-canvas overlay reuses BodyMirrorView from Pinch Canvas, using the existing shared MediaPipe HandTracker and BodyTracker camera stream. It displays body joints and both detailed hands, including thumb/index/middle fingertip links. The thumbnail is optional and off by default; it does not control the main overlay.

Energy remains a relative game score calculated from observed raw wrist velocity with shoulder-width or palm-proxy normalization, plus bounded arm-extension and projected shoulder-motion contributions. The live breakdown explains these contributions and marks unavailable body data. Projected shoulder movement is not a physical torso rotation or measured kinetic energy.

## Validation

- 1,817 automated Node tests passed, with zero failures or skips. The suite includes fresh/stale observation gates, camera lifecycle, shared body rendering, raw wrist release energy, contribution accounting, camera-only gameplay and existing Canvas/editor regressions.
- All 14 packaging unit tests passed. Complete release archives additionally pass CRC, exact committed contents, explicit Unix permissions, fresh extraction and overwrite checks during packaging.
- Desktop 1363×936, phone 390×844 and landscape 844×390 browser checks passed. Document and overlay dimensions match each viewport. Detailed motion readings remain reachable on smaller screens; settings scroll internally.
- A clearly labeled synthetic fixture using the production renderers visually verified body joints, both detailed hands and fingertip connectors. The fixture does not acquire a camera or feed gameplay and was removed before packaging.
- The camera thumbnail is independent of the full-canvas overlay. Tests verify that hiding the overlay changes presentation only and does not disable the camera input path.
- All 122 files under dist/vendor, dist/modules and dist/contracts remain byte-identical to the v1.16.0 baseline. The VP3 main repository and navigation were not changed.
- Browser evidence: results/v1.16.1/browser-catch.json. Machine-readable release result: motion-release-results-v1.16.1.json.

Physical webcam validation remains pending. These checks do not establish tracking accuracy, camera latency or successful real-world throws/catches on the user's device. The built-in energy value is a relative game score, not measured Joules or a calibrated biomechanical assessment.
