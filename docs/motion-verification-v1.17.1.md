# VP3 Vision Lab v1.17.1 verification

## User goal

Remove left-hand aiming and make Catch use the original Pinch Canvas's stable hand control: right-hand pinch to pick up and hold, hand movement to supply throw power and direction, unpinch to release, and a timed pinch to catch the partner's return. There are no manual throwing or catching controls. Visible hand and body tracking remains on the full-screen canvas.

## Reproduced causes and changes

The previous Catch meter derived power from a raw wrist landmark while the cursor and ball followed a stabilized contact point. A stationary visible contact could therefore generate a large energy spike. The old calculation also scaled movement by detected hand size, retained a recent maximum and crossed an abrupt travel threshold.

Power and direction now come from the same shared filtered contact point that moves the ball. The current signed stroke uses continuous speed/travel gains with a fixed image-height reference. There is no stored peak-energy reservoir. Raw wrist, arm and shoulder readings remain optional diagnostics; they cannot add power or invalidate an otherwise usable shared tracker point. Sparse sampling reduces evidence confidence without rescaling the measured movement's power.

The original hand tracker permits one inference in flight. At 270 ms inference latency, successive captures are about 283 ms apart. Catch's former 250 ms continuity limit discarded that usable sequence before it could confirm a hold. Source capture times now supply gesture and motion evidence, while distinct actual delivery times provide bounded control and display presence. Both have 500 ms limits; neither duplicate captures nor animation frames renew them. The default pinch ratios and 80 ms confirmation intervals match Canvas. A pinch still needs at least two real observations.

Pickup and catching preserve the point and time of the first closing observation, and use them only after the pinch is confirmed. Moving after beginning a pinch on the ball no longer makes pickup fail just because the confirmation point has moved. For a delayed catch, the engine compares that confirmed original contact against bounded actual return history. Stale, unconfirmed or already-held pinches cannot catch.

The first opening observation freezes the last confirmed-closed stroke, its power and direction. Finger spreading and later confirmation cannot charge or redirect the throw. Stationary opening drops the ball under gravity. The left hand has no aiming or ball-control role. The partner still receives reachable throws and returns toward an observed open right hand.

The visible overlay uses the original BodyMirrorView geometry and Canvas's minimum paint interval. It skips unchanged observations and clears on real loss or lifecycle changes. Opening Settings pauses the game; Reset closes the drawer before resuming so live motion cannot unexpectedly restart behind a paused diagnostics panel.

## Numerical regression evidence

The same synthetic observations were applied to baseline commit `98ed82b985a5d4248b0a5972c930a5872f6ddf00` and the final estimator. These are input-processing regressions, not measurements of physical webcam accuracy.

| Observation | v1.17.0 baseline | v1.17.1 |
| --- | --- | --- |
| Stationary contact, 14 px raw-wrist burst, 12 px palm | 69% peak energy | 0% |
| Same wrist burst, 24 px palm | 32% peak | 0% |
| Same wrist burst, 48 px palm | 14% peak | 0% |
| Stationary contact, correlated wrist wobble | 62% peak | 0% |
| Correlated whole-hand wobble through the shared pointer filter | 62% peak; 56-point adjacent jump | 5% peak; 3-point adjacent jump |
| 11.9 px versus 12.1 px travel | 0% versus 22% | 6% versus 6% |
| Opening fingers with a raw-wrist detector shift | 40% false release power | 0% drop |
| Deliberate stroke followed by rest | Zero at 670 ms | Zero at 490 ms |
| Serial 270 ms inference, captures 283 ms apart | Never confirms a hold | Confirms and releases a 31% measured throw |

The deliberate shared-filtered upward stroke still produces 36% power. The exact 11 input traces, 596 paired frame results, source hashes, capture/receipt timestamps and reconstruction parameters are retained in `docs/results/v1.17.1/energy-regression.json`.

## Automated verification

- `npm run check`: passed, including the current generated browser module graph.
- Full Node suite: **1,906 passed, 0 failed, 0 skipped**.
- Packaging unit suite: **14 passed**.
- Focused motion and camera-to-game coverage: **44 passed**, including stable contact with raw-joint noise, hand-size independence, current-stroke settling, cadence independence, fingertip opening, cropped optional joints and a complete right-hand rally.
- Engine/host coverage includes first-contact pickup and catching, release at the first opening position, signed throw direction, bounded late delivery, serial inference up to 470 ms, lifecycle invalidation and camera stop during flight or return preparation.
- Display tests cover open-hand continuity across slow serial inference, duplicate-frame rejection, immediate explicit loss and overlay paint cadence. Display retention never supplies game observations.
- All **122** protected vendor, reusable module and contract files are byte-identical to the baseline. Main Canvas logic remains unchanged; its edited files contain release URL/version updates. VP3 platform files were not modified.

Raw logs and protected-file checks are retained in `docs/results/v1.17.1/`.

## Browser acceptance

The browser gate passed **7 scenarios, 31 checkpoints and 142 assertions**, with zero application console errors. Its fixture uses the actual host, camera adapter, motion interpreter, game and renderer with scripted sensor observations and controlled clocks. It cannot establish real-camera detection quality.

The run covers a full right-hand pickup, measured throw, partner catch, return and player catch; no left-hand targeting; a stationary shared contact despite raw wrist drift and cropped optional joints; irregular serial delivery; an open hand under 470 ms inference; zero-energy finger opening; Settings pause and Reset; camera stop; and stale-source rejection.

In the stationary-contact trace, the raw wrist moves 40 source pixels peak-to-peak horizontally while observed energy remains zero and the held ball has zero CSS-pixel excursion. Hand/body cards keep constant bounds as body visibility changes. The separate small-contact-tremor trace records the ball following the same filtered contact without added control error, and zero observed power for that exact trace.

Desktop at 1363 × 936 and a 390 × 844 phone-sized iframe both keep document dimensions equal to their viewports. The phone Motion drawer remains within the same viewport and labels its readings as last observed while paused. The phone check is an iframe layout check, not a physical mobile-device test. The screenshot's yellow simulated-camera banner and QA controls belong only to the test fixture and are excluded from the installation.

See `docs/results/v1.17.1/browser-catch.json`, `desktop-stable-held.jpg` and `phone-stable-held.jpg` for the scoped results and screenshots.

## Release and limits

The Full Deployment ZIP is the complete standalone installation. Packaging verifies archive CRCs, exact committed source bytes, file/directory permissions, current release references, fresh extraction and overwrite extraction. `BUILD-INFO.txt` records the application source commit, and `FILES.sha256` records included file bytes. The separate archive verification JSON records the final ZIP size and SHA-256.

Energy and direction are image-based game mappings, not calibrated physical force or three-dimensional biomechanics. Forward depth and gentle loft remain game physics. Throw-motion training remains future work. **Physical webcam acceptance on the intended device is pending.** The synthetic and browser checks must not be presented as proof of real-camera stability.
