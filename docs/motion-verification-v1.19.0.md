# Throw redesign verification — v1.19.0

## Result and scope

The active Catch Lab throw now uses one right thumb–index pinch: pick up, move the hand, and open the same pinch to release. This release focuses on throwing. The UI layout, shared tracking logic, contact-retention protections, pickup, catching and Orbit retrieval remain in use.

Software checks passed. Physical-camera usability and feel remain **Pending**; the browser and trajectory inputs below are synthetic, not a webcam accuracy measurement.

## Reproduced failures and corrections

The v1.18 active staged interpreter overwrote ordinary thumb–index releases with zero power. The same filtered normal movement that dropped the ball in v1.18 now produces a powered natural throw. A separate short regression trace changes from 0% to 40% without changing its raw observations or shared pointer filter.

The former direct release also allowed finger opening to move the launch origin and allowed old motion to survive an unexpected 400 ms gap. Natural release freezes the last closed shared pointer and recent stroke at the first qualified opening. Continued actual opening confirms that frozen report. Finger spreading and follow-through cannot add energy, redirect the throw or move its origin.

The old trajectory mapping increased loft when speed increased. Natural throws normalize signed hand direction before choosing angles; power controls speed separately. The same heading therefore retains its launch angle when performed faster. The trajectory is ballistic and is not solved toward Orbit's center.

## Current control contract

- Thumb–index alone owns pickup, hold, throwing and timed catching. Middle finger, old load/turn profile, handoff and lane-lock rules do not participate.
- Power comes from recent coherent shared-pointer movement. Raw wrist/body noise and waiting do not accumulate power. A stationary release drops the ball.
- Existing thumb–index contact guards remain: projected-palm collapse is not by itself an opening; missing or contradictory contact cannot launch a ball.
- First opening freezes source evidence. Natural power stays full through the greater of 160 ms or the previous observed capture cadence, then smoothly expires by 400–500 ms. Opening and rendering cannot extend those clocks. Actual stationary captures clear movement independently.
- Unknown contact, canceled opening, ownership/session change and genuine tracking loss clear old motion. Fresh recovery starts without old charge.
- Natural launch speed is 12 × sqrt(power) in game units. Signed normalized movement sets yaw up to 28 degrees; downward/horizontal/upward movement maps to 0/15/30 degrees of elevation. Forward depth is a game mapping, not a camera measurement.
- The existing on-court meter shows motion-based Power. Old staged calibration is inactive; its stored data remains untouched. Skeleton-only review remains available.

## Verification

| Gate | Observed result |
|---|---|
| Complete Node suite |2,028 passed;0 failed or skipped |
| Focused natural motion |17 passed, including real motion→projection→game throw and timed return catch |
| Focused engine/renderer/natural run |137 passed |
| Host, feedback and UI |66 passed |
| Packaging unit tests |14 passed |
| Syntax and generated browser graph |Passed |
| Real-host browser with scripted detector input |9 scenarios,31 checkpoints,205 assertions passed |
| Responsive layout |No document overflow at1363×936,390×844 or760×480 |
| Temporary browser QA assets |Removed from dist before packaging |

These focused counts are subsets of the complete suite and are not added to its total.

### Browser strength comparison

All four browser traces use the same input timing and shared 38 ms pointer smoothing. These are relative game values from synthetic camera-shaped observations, not physical speed or energy measurements.

| Upward input, camera heights/s | Measured power | Outcome |
|---|---:|---|
|0.2 |7.10% |Short landing; visible retrieval |
|0.4 |29.28% |Orbit catch |
|0.6 |51.77% |Orbit catch and right-hand return catch |
|0.9 |85.72% |Orbit catch |

All four launch angles remain approximately 30 degrees. The fixed-origin mathematical range table and a separate actual-module baseline comparison are in `results/v1.19.0/natural-trajectory.json`.

The browser also checked frozen opening origin/power, unknown-contact recovery, zero charge after rest/loss, 470 ms inference with 483 ms source spacing, and Settings/review isolation. An initial recovery fixture incorrectly expected the ball to stay frozen after fresh accepted tracking resumed. The corrected assertion checks exact retention while unknown and exact alignment with the fresh shared pointer afterward: 6.05 CSS px of pointer settling, 0 px error and zero restored charge. Only that focused scenario was rerun; production code did not change.

The yellow simulated-camera banner and QA control in screenshots belong only to the test fixture. No camera/model/worker or external-service calls were made by the fixture. Browser-extension metadata errors were excluded; no application console errors were found.

## Scope protection

The scope audit records 74 unchanged canonical app files, 16 files whose only changes are release asset references, and 5 changed existing runtime files for throw host, feedback, physics, motion integration and instructions. One small natural-throw adapter was added. All 122 vendored model, reusable-module and contract files retain their baseline bytes.

Nine specifically protected UI/tracking files were checked: 6 are byte-identical and 3 only update versioned module URLs. The stylesheet, scene renderer and shared pointer filter are byte-identical. See `results/v1.19.0/scope-audit.json` and `protected-files.json`.

## Evidence and installation

`results/v1.19.0/` contains the full Node log, browser report/checkpoints/screenshots, numerical trajectory comparison, scope hashes and packaging test log. The separate archive verification JSON records final ZIP size, SHA-256, CRC, permissions and fresh/overwrite extraction checks. `BUILD-INFO.txt` inside the ZIP identifies the exact application source commit.

Install the full ZIP into the existing application directory and open `catch-v1.19.0.html`. Physical device acceptance should begin with held pinches, comfortable upward tosses, gentle/faster repeats, stationary drops, and returned catches. Record failures as well as successful attempts.

No GitHub PR or merge was performed: the standalone GitHub destination has not been provided. Source and release publication use this standalone project's existing managed repository.
