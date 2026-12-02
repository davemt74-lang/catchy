# Vision Lab v1.20.1

Motion capture, hand teaching, fresh test attempts and comparison capture now use one saved recording countdown. The delay is a whole number from 1 to 30 seconds, defaults to 3, and is shared across workspaces in the same browser. Cancel, Stop camera, focus loss, page exit and changed capture context fence a pending start. At zero, incomplete tracking is explained visibly and can wait up to 15 seconds before cancellation. The actual recorder still validates a fresh, complete track.

The extra in-app recording approval sections are removed. Camera access still uses the browser's permission prompt, and camera start, recording, review, saving and import remain explicit user actions. Optional motion video remains an output choice.

Hand training has **Teach**, **Examples** and **Try it**. Record, review and Save teaches automatically. Saving, renaming, deleting and importing examples rebuilds only that profile and source's recognizer when necessary. Existing learned examples are restored without starting the camera. Fresh tests keep their own result summaries and never add examples or alter recognition thresholds.

The full deployment includes all original suite workspaces and local model/vendor assets, fresh v1.20.1 entry points and module URLs, and the assisted Catch toss. Existing unversioned and v1.19.0 entry points remain included. Start at `motion-v1.20.1.html`, `hand-training-v1.20.1.html`, `compare-v1.20.1.html` or `launch-v1.20.1.html` after extraction.

## Software acceptance

- Countdown state tests cover exact delays, invalid settings, persistence failures, cross-tab preference changes, ready/wait/timeout, cancellation, duplicate requests, context changes and asynchronous start races.
- Browser journeys exercise the extracted deployment in desktop/mobile Chromium and WebKit. Detector fixtures enter through the real camera adapters; buttons, countdowns, recorders, full replay gates and IndexedDB remain real.
- Motion acceptance: a started camera enables Record, missing tracking visibly waits, valid tracking starts after the delay, the sample can be reviewed and saved, and fresh test recording has its own countdown.
- Hand acceptance: Teach/Save learns automatically; fresh tests leave teaching samples and the current model unchanged; rename, import and deletion update learning; camera and simulation remain separate; preferences/profile/model restore with the camera off.
- Comparison acceptance: reviewed references remain unchanged; fresh attempts use the same delay, cancellation and track-readiness behavior.
- The existing Catch regression, full archive/source equality, manifest, tamper and fresh-extraction checks remain required. CI saves the measured results and scorecard beside this release's archive.

## Verification boundary

Synthetic browser journeys verify software flow, not camera inference accuracy or real-person gesture comfort. Physical webcam acceptance is still pending. Recognition algorithms, raw example formats and reusable SDK module contracts are unchanged.
