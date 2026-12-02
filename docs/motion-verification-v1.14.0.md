# Pinch v1.14.0 verification

## Release result

The first tracking/performance milestone passes its software checks: tracking health and diagnostic export, cached targets and selective artwork repaint, and adaptive pointer smoothing. Physical-camera acceptance remains pending. The software evidence does not establish a 10/10 rating for real-camera tracking.

The complete regression run passed **1,612 of 1,612 tests**, with zero failures, cancellations or skips. The packaging regression suite passed **14 of 14 tests**. JavaScript syntax and generated release-asset checks passed. Results are recorded in [automated-tests.txt](results/v1.14.0/automated-tests.txt), [packaging-tests.txt](results/v1.14.0/packaging-tests.txt) and [source-checks.txt](results/v1.14.0/source-checks.txt).

## Acceptance record

| Gate | Result and evidence |
| --- | --- |
| 1. Truthful diagnostic observations | Passed. Camera video times and hand/body detector results are counted separately. Unknown, paused, stale, stopped and simulated states remain explicit. Body observations are counted at acceptance rather than at the four-updates-per-second panel refresh. |
| 2. Useful report export | Passed. Asynchronous copy success/failure and download fallback are tested. Browser copy reported success after completion and an actual report download completed. Report content includes runtime/model, processing path, known settings, latest error/recovery and UI work; it excludes camera frames and raw landmarks. |
| 3. Stable-layout geometry cache | Passed. 240 repeated reads require one scan and produce 239 cache hits. Calibration readout and energy paint updates do not trigger repeated geometry scans. Real layout, resize, scroll, font and relevant animation changes invalidate the cache. |
| 4. Current target at activation | Passed. Moved, hidden, disabled, removed and covered targets cannot activate through stale cached geometry. Click-time hit testing remains live. |
| 5. Selective artwork repaint | Passed. 240 pointer-only frames require zero artwork redraws. Draft movement, tracking loss/recovery, cancellation, transforms and undo remain covered by regression checks. |
| 6. Changed-only presentation writes | Passed. 100 unchanged hover/cursor frames cause zero repeated helper writes. The health view updates at most four times per second while the settings panel is visible. |
| 7. Adaptive filter improvement | Passed on identical deterministic traces at 15, 30 and 60 observations per second, including variable cadence. See the quantitative results below. |
| 8. Safe pointer history | Passed. Missing hands, errors, stale observations, channel/session changes, pause/resume/stop, long timing gaps and aspect changes reset history. Zero smoothing remains an off switch. |
| 9. Existing data and module boundaries | Passed. Raw landmark, gesture and training inputs remain intact. Participant ambiguity safeguards are preserved. Protected module, contract and vendor files match the v1.13.0 baseline byte for byte; see [compatibility.json](results/v1.14.0/compatibility.json). |
| 10. Release and interface checks | Passed for the source, regression, generated assets and browser interface. Every distributable ZIP is additionally gated by exact contents, CRC, Unix permissions, fresh extraction and overwrite extraction at package creation; its separate archive verification report records the delivered hashes. |

## Synthetic pointer benchmark

Both filters receive the same deterministic observations, use the existing 38 ms smoothing setting and a 4:3 aspect ratio, and are measured after warm-up. The adaptive filter is the One Euro algorithm with a shared aspect-correct speed cutoff. RMS is stationary pointer error expressed at a 1,920-pixel canvas width. Ramp lag is filter delay inferred from a controlled constant-speed trace, not camera-to-screen latency.

| Observation rate | Fixed-filter RMS | Adaptive RMS | Fixed ramp lag | Adaptive ramp lag |
| --- | ---: | ---: | ---: | ---: |
| 15/s | 3.519 px | 2.659 px | 13.947 ms | 7.647 ms |
| 30/s | 2.938 px | 2.523 px | 23.739 ms | 6.963 ms |
| 60/s | 2.782 px | 2.698 px | 30.274 ms | 6.197 ms |

At 30 observations per second, stationary RMS falls by **14.1%** and ramp filter lag falls by **70.7%**. All six fixed/variable cadence scenarios improve both measurements. Full precision and variable-cadence results are in [pointer-benchmark.json](results/v1.14.0/pointer-benchmark.json). Reproduce them with `npm run benchmark:pointer`.

## Browser verification

The managed Chrome preview passed startup with the camera off, Calibration/Tracking health display, copy status, a completed download, practice mode labeled as simulated, and expansion of timing/processing details. The final compact layout was checked at **360 × 800**, **320 × 568**, **568 × 320** and **1366 × 768**. There was no page overflow; the settings panel had one scroll container and report buttons stayed within its bounds or wrapped. No application-origin console errors were observed. See [browser-checks.json](results/v1.14.0/browser-checks.json), the exact [layout measurements](results/v1.14.0/browser-layouts.json), and [mobile](results/v1.14.0/tracking-health-mobile.jpg)/[desktop](results/v1.14.0/tracking-health-desktop.jpg) screenshots.

The browser did not start a physical camera. The copy-success UI was observed, but clipboard bytes were not independently inspected there; automated tests validate report content and rejected clipboard operations.

## Measurement limits and remaining work

Camera rate counts distinct video times observed by the page and can undercount when the page is busy. Hand and body rates count accepted detector results, including results containing no hand or body. Processing and submission-to-result timings exclude camera exposure and display latency. Framing labels describe landmark size/position, not an accuracy percentage or measured lighting quality.

Synthetic improvements measure the filter on controlled observations. They do not measure David's webcam accuracy, lighting, occlusion or complete camera-to-screen latency. Use the accompanying physical test template on the intended device before assigning a physical tracking score.

Production gesture thresholds, the 10% swipe default, raw observations, shared-camera lifecycle, personal training and participant ambiguity safeguards are preserved. Later hand-region image-quality analysis, association/body-candidate changes, processing budgets and guided calibration remain outside this first release. Pinch-plus-three-finger rotation remains Planned. Existing hand-training, body-training and movement-comparison physical acceptance remains pending from v1.13.0.
