# VP3 Vision Lab v1.16.2 verification

## Reported issue

After installing v1.16.1, the user reported glitchy pickup and repeated Tracking paused / Rally paused popups.

## Reproduced causes and corrections

- Passive logo-menu hover and any window blur stopped the camera and required an explicit resume. Visible-page focus changes and menu preview now leave the session running; hidden-page/page-exit protections remain.
- Every automatic held-hand tracking interruption showed the same blocking overlay and dimmed court as an intentional pause. Automatic recovery now uses an inline hint and keeps processing; explicit session pauses still show Resume.
- Automatic render-time expiry advanced the lifecycle cutoff, rejecting valid delayed captured frames and genuine continuous releases. Tracking recovery now preserves the captured sequence while expired live authority remains unusable. Manual pauses and timing stalls retain their input boundaries; timing recovery starts a fresh exchange only after a new, sufficiently recent capture.
- A single missing detector frame erased all closed-pinch state, preventing the existing automatic ownership recovery. A bounded recovery hint permits only new nearby same-side closed confirmation; trajectory, energy and release evidence are reset. Opening during actual loss never throws.
- At 120–150 ms capture cadence, the 220 ms history retained fewer than the three samples needed for velocity. A bounded small set of actual samples now supports those cadences without interpolation.
- An individual palm-width cutoff rejected otherwise valid edge-on hands. Overall geometry, visible landmarks and stale-input guards remain in place.
- Redundant resize notifications reset gesture arming. Only actual size/pixel-ratio changes now clear coordinate evidence.

## Timing-stall recovery

An automatic timing pause during a flight uses the inline CAMERA CATCHING UP status. It keeps camera processing active and avoids the blocking pause overlay and court dimming. The stalled flight does not advance unseen.

The host waits for a capture whose timestamp is strictly after the recorded stall boundary, is not in the future, and is no more than the game's 260 ms freshness bound behind delivery. That capture resets the current exchange to ready while preserving session statistics. The recovery packet is discarded from gesture interpretation, so it cannot pick up, release, or throw the ball. Subsequent fresh observations must establish the next gesture. Pre-stall, stale, and future-dated captures cannot recover the exchange; a later deliberate pause or hidden page takes precedence over automatic recovery.

Host regressions in `tests/catch-app-lifecycle.test.mjs` cover the timestamp boundary, discarded recovery packet, unchanged statistics, and deliberate-pause/hidden-page precedence. This timing-stall path was reviewed separately and is not included in the seven browser scenarios below.

## Automated and package verification

- `npm run check` passed.
- The full Node suite passed **1,843 of 1,843 tests**, with **zero failures and zero skips**.
- All **14 of 14** Python packaging tests passed.
- All **122 protected files** under `dist/vendor`, `dist/modules`, and `dist/contracts` remain byte-identical to baseline commit `bd72fbc808db10d107798f90ab88f90ae1c80117`.
- Temporary QA files were removed from `dist`. The regression fixture is retained only as test source under `tests/browser`.

## Simulated browser verification

Browser QA passed **seven of seven scenarios** using the actual Catch host, camera-session lifecycle, game, motion interpreter, scene renderer, tracking overlay, and shared workspace menu. The fixture substitutes only scripted hand/body sensors and a deterministic clock. It is visibly labeled SIMULATED CAMERA QA and does not acquire a physical camera, load tracking models, or use external services.

| Scenario | Observed result |
| --- | --- |
| Held ball → one missing frame → closed recovery | Missing evidence clears safely; two fresh closed observations confirm ownership. Recovery stays inline and does not create a throw or miss. |
| 120 ms capture cadence with 180 ms delivery delay | Pickup and repeated held-hand recovery remain usable. No blocking overlay appears between delivered observations. |
| Intentional Pause and Resume | Real UI controls stop processing, suppress paused input, and resume a fresh exchange. A new open-then-close sequence can pick up again. |
| Passive workspace-menu hover | The actual menu opens and dismisses without stopping the camera or rally. The next observation remains usable. |
| Visible window blur and focus | Synthetic blur/focus events while the document stays visible leave the active session running. |
| Settings pause and fresh pickup | Opening Settings intentionally pauses. Closing it and resuming permits a new pickup from fresh observations. |
| Repeated unchanged resize | Three notifications with the same geometry preserve hand evidence and source time; the still-closed hand retains ownership. |

Screenshot inspection confirmed the FINDING YOUR HAND inline recovery status while the court and body overlay remained visible, with no blocking or dimming overlay. Explicit Pause and Settings still provide Resume. No application console errors were observed; the only console error was unrelated browser-extension metadata.

Browser evidence is recorded in `results/v1.16.2/browser-catch.json`; the fixture source is `tests/browser/catch-recovery-fixture.html`. The machine-readable release result is `motion-release-results-v1.16.2.json`.

## Acceptance limits

Physical webcam acceptance remains pending. The automated tests and simulated browser scenarios establish implementation behavior; they do not establish the user's camera accuracy, real capture latency, device performance, or successful physical pickup/throw/catch sequences. The visible-blur scenario uses a synthetic event and does not reproduce an operating-system camera-permission prompt or a genuinely hidden tab. The unchanged-resize scenario does not establish physical orientation-change behavior.
