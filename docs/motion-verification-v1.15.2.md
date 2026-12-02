# Pinch Canvas v1.15.2 verification

## Delivered changes

The controller now distinguishes a stationary, unclaimed swipe posture from an action that has used wrist travel. Bringing two ordinary pinches together reserves drawing before single-hand menu and swipe timers. This reservation persists through the drawing release. Drawing keeps its observed-open arm while a stationary first hand waits for the second; a real together-contact sample is retained through pinch confirmation so an immediate pull-apart can begin the selected shape.

The thumb/index/middle grip anchor uses the existing adaptive pointer filter and the user's smoothing calibration. Its geometry classifier still consumes raw current landmarks. A pending contact can survive up to 80 ms in the already validated closing band, excluding that interval from the required contact time. The total closing window, definite-open arming, release rules and loss checks remain.

A shared presentation-only renderer adds thumb, index and middle rings, connectors and a confirmed grip center to Mirror view and the small camera preview. The mapped navigation cursor also shows a second grip ring and settling text. Raw landmarks, recording schemas, models and immutable reusable modules are unchanged.

## Verification

- **1,689 Node tests passed** with four workers; no failures, skips or cancellations.
- **98 final routing/UI tests passed** after refining the drawing cursor labels so a consumed swipe cannot show a reset-swipe prompt during an active drawing.
- **14 packaging tests passed**, plus JavaScript syntax and all current generated-asset checks.
- Browser practice placed Line, Square and Circle, increasing the existing QA scene from 9 to 12 items. Held paired pinches did not open the menu.
- Foreground browser practice acquired a circle with the two-finger grip, moved it, opened to drop, and restored the move with Undo. The cursor showed the new double ring. The restored toolbar displacement was 16.36 × 22.47 pixels, matching the three practice movement steps.
- The visual fixture rendered open, ordinary-pinch and confirmed-grip states with separate fingertip rings and connections. Existing raw camera/source coordinate mapping is preserved.
- All four logo destinations use the new release filenames. The Canvas page has no document overflow at 1363 × 936.
- All 161 reusable module, contract and vendor files are unchanged from v1.15.1.

Deterministic traces require at least 35% less stationary grip-anchor RMS jitter and at least 90% deliberate travel within 99 ms; both checks pass. These are synthetic software assertions rather than measured webcam performance. Background-tab browser attempts correctly cancelled on lost updates; the foreground move/drop/undo retest passed without relaxing timeouts.

Full summaries are recorded in `motion-release-results-v1.15.2.json` and `results/v1.15.2/`.

This is a standalone repair. Physical-camera validation remains pending; synthetic traces and practice interactions validate software behavior only. The VP3 main repository/menu is unchanged.
