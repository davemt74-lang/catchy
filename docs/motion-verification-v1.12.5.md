# Pinch v1.12.5 — direct swipe activation

## Reproduced problem

The prior canvas accepted calibration only between 100% and 200%. The action layer independently enforced 100%, while the recognizer required one full reference travel, a 28% claim, and speed/sample floors tied to that old target. A reported 15–19% movement could therefore appear in the meter without becoming a recognized swipe. Changing only the slider would not fix it.

Identical bounded trajectories through the real recognizer and action classes cover both hands and both horizontal directions at 1%, 2%, 4.96%, 5%, 15% and 19%. The previous release fails the 12 positive traces; this release passes all 24. These traces are simulated evidence, not camera accuracy.

## Correction

The existing recognizer, sidebar action, calibration and feedback share one direct activation percentage, defaulting to 5%, adjustable from 1–200% in 1% steps. Energy keeps its original wrist-travel denominator: 15% stays 15% after calibration changes. The marker and text show the selected activation point rather than a fixed 100% baseline. Integer readouts floor energy with only a floating-point tolerance, so 4.96% is not displayed as having reached 5%.

Recognition derives its travel target from the selected percentage. Claim distance is capped at that target; speed and per-step evidence scale below the former 100% target. The existing supported-pose/open-hand requirement, at least four observed samples, minimum duration, directional coherence, maximum step/speed limits, interruption handling and one-event latch remain. Actions still require a validated recognizer event. No second recognizer or energy-only action path was added.

Existing unmarked swipe preferences migrate once to 5%, marked by swipeEnergyVersion 2. Other calibration, body, camera and display preferences remain. A later explicit custom threshold, including 100%, survives reload. Failed saving is reported as session-only rather than claiming persistence.

## Evidence and limits

The complete deterministic suite passes **1,364/1,364**, and packaging unit tests pass **14/14**. The detailed result counts are in motion-release-results-v1.12.5.json and results/v1.12.5/. Production routing tests include 40 below-threshold attempts at 1–2% and 40 valid attempts at 5%, 15% or 19%, across both hands and horizontal directions, with exactly one action per accepted attempt. Eight settings/step-handler tests cover migration, subsequent custom choices, malformed storage and failed persistence. A browser check caught the earlier percentage-button handler forcing five-point jumps; it now honors one-point swipe adjustments while other controls retain their behavior.

The immutable motion module 2.2.0, body/recording/comparison contracts, canonical motion logic, vendored models and finger classifiers remain unchanged. VP3 was not modified. Compatibility hashes are included.

Physical webcam accuracy, low-light behavior, representative distances, device performance and the original recognition/counting criteria remain Pending. The earlier comparison milestone remains 9 Pass/0 Fail/1 Pending; the body milestone remains 5 Pass/0 Fail/5 Pending. Synthetic tests do not establish 10/10 physical performance.

Browser checks pass for the 5% starting value, one-point plus/minus steps, 7% persistence after reload, the matching marker/readouts, 1–200% bounds, 360×800 and 1366×768 layouts, and no application errors. Initial camera access remains off. No live-camera accuracy or browser restart is inferred from this UI check.

## Delivery and operation

The complete installation requires no older release. Extract all files with overwrite enabled into the existing HTTPS application folder, then open launch-v1.12.5.html. Confirm the version and Calibration → Minimum swipe energy = 5%. Open a hand, form pinch + three fingers up over canvas, then move left to open Layers or right to close it. A supported directional swipe must meet the selected energy threshold and the existing tracking checks. Small 1–2% movement should not act at 5%.

BUILD-INFO.txt identifies the exact application source; FILES.sha256 lists payload hashes. Candidate archive evidence is included. The final archive receipt accompanies the release and checks CRC, exact contents, Unix permissions, fresh extraction, overwrite of 0600 files, extraction under umask 0077 and versioned asset references.
