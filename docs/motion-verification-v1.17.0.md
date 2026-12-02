# VP3 Vision Lab v1.17.0 verification

## User goal

Stable right-hand pinch pickup, arm-driven throwing at unpinch, an optional left-hand target for direction, an adaptive partner return, and timed right-hand pinch catching. The standalone canvas uses the shared MediaPipe hand/body integration. There are no manual gameplay controls.

## Reproductions

- Bounded raw wrist noise on small palms produced up to 30% energy; changes in body visibility changed the size normalization during the same hold.
- A 40 ms opening pulse could trigger the old Catch release while the main Canvas's 80 ms confirmation rejected it.
- Delayed observations at 120 ms capture cadence plus 180 ms delivery delay crossed gameplay freshness between frames, resetting the meter and blinking its trajectory overlay. The browser baseline measured an 18 px energy-card height/row shift.
- The partner's return preparation restarted across those delivery gaps and could never complete despite continuous fresh open-hand source frames.
- The old launch model could reverse a rightward motion to aim toward the partner's center. It also used the later confirmation position and retained peak direction across a reversal.

## Implemented behavior

Right-hand gameplay and optional left-hand directional aiming are separated. Energy comes from coherent measured wrist motion, with a stable hold scale and a small-motion deadband. Opening onset locks origin, energy and heading; continued observed opening confirms release. The left target cannot add power or guarantee arrival. One-handed play uses the latest signed right-wrist movement.

The full-screen court shows the ball, partner, hand/body skeleton and a simple left aim marker. The old ballistic/pull-back preview and charge ring are removed. Detailed energy readings are in the Motion drawer. Bounded display-only continuity never supplies game observations or renews capture timestamps.

Catch reads the main Canvas's saved camera, pointer smoothing, low-light assistance and pinch calibration through the existing normalization functions. It uses the same hand tracker and body integration. Preferences are read when the page opens; a settings change in another Canvas tab requires reloading Catch. No settings are written by this loader and no camera starts without an explicit start action.

The partner follows reachable throws and returns to an observed open right hand. Return preparation tolerates bounded delivery gaps, while launch still requires fresh camera evidence. Opening a stationary hand produces a gravity-only drop and does not increment throw or miss statistics. Increasing measured strength increases initial speed without solving for a guaranteed arrival.

Stopping the camera now ends the current exchange before disconnecting. This clears cached hands, return preparation and flight, while preserving session statistics and the last throw. A nearly completed return countdown cannot launch after camera stop, and late camera callbacks cannot restore its authority.

## Validation

- `npm run check`: passed, including the current generated browser module graph.
- Full Node suite: **1,897 passed, 0 failed, 0 skipped**.
- Packaging unit suite: **14 passed**.
- Focused engine, motion and camera-pipeline tests cover right-only ownership, left-target freshness, frozen release origin/heading, signed reversals, strength-dependent range, zero-motion drops, delayed-camera return preparation, catches, and stale-input rejection.
- Three real-engine host regressions cover camera stop immediately before a return, during outbound flight and during returning flight. Each checks invalidation before camera disconnection, no subsequent game outcomes, and preserved session records.
- All **122** protected vendor, reusable module and contract files are byte-identical to baseline commit `dc7f5dc7c7f2be408b66e465e5174d0e2c2048be`. Other main Canvas code changes are release URL/version updates. VP3 platform files were not modified.

Raw test logs and protected-file checks are retained in `docs/results/v1.17.0/`.

## Browser acceptance

The browser fixture uses the actual Catch host, camera adapter, motion interpreter, game and renderer with scripted raw hand/body observations and a controlled clock. It does not run a physical camera or establish MediaPipe detection quality.

The desktop run checks the complete right-hand pickup → measured release → partner catch → return → timed right-hand catch sequence. It also checks left-only non-pickup, a stable left marker through right-hand noise, deliberate left aiming, missing-left direction fallback, opening-onset target preservation, recovery, menu/focus behavior, Settings pause and same-size resize.

Desktop (1363 × 936), phone (390 × 844) and short landscape (760 × 480) document scroll dimensions match their viewports. The hand/body cards keep constant bounds during the noisy input scenario. The playing area contains no floating energy grid or trajectory preview; the Motion panel provides optional readings, labeled as last observed while paused.

See `docs/results/v1.17.0/browser-catch.json` for the exact scenarios, measurements and screenshots. Historical v1.16.2 baseline observations are retained separately in `tests/browser/catch-stability-baseline.json`; that historical fixture requires its original release checkout.

## Release and limits

The Full Deployment ZIP is the complete standalone installation. Packaging verifies archive CRCs, committed source bytes, file/directory permissions, current release references, fresh extraction and overwrite extraction. `BUILD-INFO.txt` records the exact application source commit, and `FILES.sha256` records included file bytes. The separate archive verification JSON records the final ZIP size and SHA-256.

Energy and direction are image-based game mappings, not calibrated physical force or three-dimensional biomechanics. The forward depth and gentle loft are game physics. Throw-motion training remains future work. **Physical webcam acceptance on the intended device is pending.** Synthetic tests and browser rendering checks must not be presented as real camera performance evidence.
