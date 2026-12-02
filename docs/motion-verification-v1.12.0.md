# Pinch v1.12.0 — Compare movements verification

## Release and scope

This release adds a separate **Compare movements** workspace while preserving the canvas, gesture controls, Motion Lab, optional video review/processing and the existing personal recognizer. The new portable module is **2.2.0**. The prior immutable 2.0.0 and 2.1.0 versions remain available.

Comparison is based on original **pose33 skeleton recordings**. It supports complete jumping jacks first. Paired raw video is not displayed in the Compare page; optional original video and offline processing remain in Motion Lab. No comparison writes training examples, changes recognition thresholds, creates evaluation attempts or sends events to VP3.

The release has **9 Pass, 0 Fail, 1 Pending** comparison areas. Physical validation requires the designated test PC. No full 10/10 is claimed. The original ten-area motion-training milestone remains **5 Pass, 0 Fail, 5 Pending**; adding comparison does not turn synthetic tests into physical evidence.

## Automated results

**1,139/1,139 project tests passed**, with no failures, cancellations or skips. **14/14 packaging regression tests passed**. The comparison-specific tests total158:48 engine,25 session,37 contract/storage,13 renderer and35 controller integration tests. The unchanged981 existing tests are included in the full run.

Controller integration executes the real page controller with the real comparison/session/recorder implementations and controlled DOM/camera/storage boundaries. Engine fixtures and controller camera inputs are synthetic. These tests prove state transitions and evidence handling; they do not measure physical camera accuracy.

Coverage includes2–15 second bounds, explicit capture consent, uninterrupted complete replay before Accept, separate Save, visibility/ownership/gap/consent interruption, all five demo cases, copied sample/source rejection, immutable reference data,20 replay isolation checks,20 concurrent duplicate Save retries, atomic rollback, quota/resource limits, exact round-trip serialization, corrupted/tampered bundle rejection, stale async operations and back/forward restoration with one animation loop and camera off.

All existing drawing, selection, grip/drop, swipe ownership, energy threshold/calibration, recognition, counting, camera lifecycle, body ownership, video and replay regression tests remain green. Deterministic gesture/count tests retain their prior significance; physical accuracy still needs the original evaluation protocol.

## Native browser evidence

The production comparison page reached ready with its camera off. A distinct complete simulated attempt replayed fully at2×, then required separate Accept and Compare actions. Its selected reference cycle was1.35 seconds; the attempt was1.20 seconds; the displayed difference was−0.15 seconds and uncalibrated similarity0.980.

Next frame, display mirroring, normalized ghost and original elapsed playback worked. At reference end4.59 seconds, the shorter4.24-second attempt pane correctly showed no fresh frame. It did not hold an expired pose as current evidence.

Explicit Save created one private practice comparison. Page reload began in camera mode with no camera comparisons; returning to practice showed the saved comparison. Open restored the same original snapshots and report, including in a separate tab. Full browser-process restart remains a physical/manual check.

The missing-joint demo returned **insufficient evidence / Not scored**, with54/85 clear attempt frames. It named the left elbow/wrist intervals0.65–1.40 and2.40–3.20 seconds. Inspect interval returned the original clocks to0.65 seconds. Prepare fresh attempt focused unchecked consent without starting the camera, recording, saving or replacing pending evidence.

The expanded page with report, ghost and saved history was measured at both target viewports:

| Viewport | Document content width | Horizontal overflow | Nested scroll regions | Enabled controls reachable |
|---|---:|---|---:|---:|
|360×800|345px (15px native scrollbar)|None|0|47/47|
|1366×768|1351px (15px native scrollbar)|None|0|47/47|

Measurements use the actual production page in an iframe sized by a visible QA control. Only the standard keyboard skip link is separately excluded while positioned above the viewport; keyboard navigation and activation were checked. The app has one vertical document scroller. The temporary deployment fixture was removed; its reproducible source is included under tests/browser.

No uncaught app-origin errors were observed. The browser extension emitted unrelated metadata logging errors. Canvas v1.12.0 reached ready and restored nine existing layers; Motion Lab restored six practice examples with camera off and all event counters at zero.

## Failures found and repaired

- A queued animation-frame timestamp could predate the Replay click and immediately invalidate review. The controller now uses the same monotonic host clock at delivery and start; both reference/attempt cases and back/forward restoration have regression coverage.
- A source-changing imported reference could leave old-source history and options visible. Reset now clears them immediately, invalidates pending reads and loads the correct lists. Both directions are tested with delayed reads.
- The360px camera placeholder expanded8px beyond the page because of its aspect ratio/minimum height. Explicit stage width fixes it.
- Adjacent phase-timing spans were visually concatenated, and the long evidence summary used headline sizing. Structured timing rows and readable summary styling correct both.
- Camera status could remain CAMERA OFF after starting. The source badge now follows actual starting/live/off state and has a controller regression.
- Frame stepping originally repeatedly validated the full report; it now uses one immutable validated timeline. History listing uses atomic lightweight summaries instead of recomputing every saved report. Import, Save and Open still fully validate evidence/report binding.

## Compatibility and reusable release

The hash audit against baseline736bb0b5a89777fd1923b302f92638196e0924c2 confirms71 immutable module/contract files and24 selected canonical core files unchanged. Existing host changes outside Compare are release URL/version updates plus navigation. Module2.2.0 has16 runtime files matching canonical source and19 matching manifest hashes. New comparison contract copies and fixture/schema hashes match.

The new report contract is `pinch.motion.comparison.v1`; the self-contained evidence bundle is `pinch.motion.comparison-bundle.v1`. Both retain exact original samples, timestamps, metadata and source. Report import recomputes measurements rather than trusting supplied scores. Similarity is explicitly uncalibrated. Temporary participant references do not verify identity.

The current VP3 hand-only endpoint and vendored modules were not modified or called. The portable comparison engine has no camera, network, DOM, training or action authority. Detector-specific acquisition remains in adapters.

## Scoring

|#|Comparison acceptance area|Status|Evidence|
|---|---|---|---|
|1|Reference integrity|Pass|Read-only originals, import review gate, copied/mixed-source rejection|
|2|Fresh capture and review|Pass|Deterministic consent/bounds/interruption gates; native full replay/Accept; physical capture covered below|
|3|Phase analysis|Pass|Complete observed cycles; partial/still/held/interrupted evidence rejected|
|4|Comparison playback|Pass|Original clocks, phase/elapsed modes, four rates, frame steps, mirror and ghost|
|5|Measured findings|Pass|Checked timing/2D measurements, signed differences and honest similarity label|
|6|Evidence quality|Pass|Visible missing/stale/sparse intervals; inspect original times; later clean cycles remain explicit|
|7|Recording proposals|Pass|Focused suggestions, consent remains unchecked, zero automatic sensor/save actions|
|8|Private persistence and compatibility|Pass|Atomic isolated records, native reload restore, exact round trips, idempotency, immutable legacy hashes|
|9|Usable regression-tested release|Pass|Tests, responsive browser checks and full committed archive/extraction gates pass|
|10|Physical comparison validation|Pending|Requires real camera and designated test device|

## Exact pending physical work

On the designated PC, record tracker/browser/device/camera/lighting and near/mid/far distances. Complete the existing60-second≥15 pose-updates/s andp95≤200ms latency check plus ten camera start/stop cycles. Record a reviewed reference and five genuinely fresh complete attempts, including slower cadence, mirror both ways and representative distances. Compare human-annotated open/return times against original skeleton timestamps and report actual discrepancies/acquisition intervals. Check feet/hands leaving view, torso-anchor loss, partial/held/still movements, participant ambiguity and interrupted capture. No exposure-clock precision or technique correctness is inferred from these image measurements.

Save five comparisons, export them, fully quit/restart the browser and reopen each. Delete one and repeat restart. Verify source isolation,20 replay attempts with zero live/external actions, and proposal controls. Follow `motion-acceptance-plan-v1.12.0.md` and fill `motion-physical-test-template-v1.12.0.json` with raw results.

The original frozen-recognizer targets also remain:≥18/20 unseen positives,≤1 false positive across20 negatives, three sets of exactly10 complete repetitions and zero extras for stillness, partials, held poses or interruptions. Comparison data must not be quietly copied into training or used to tune a reported evaluation.

## Delivery provenance

The archive gate passed on source candidate845206b879123fbbca51a67f314309dfd897e980:270 deployment files and418 source files, all exact, CRC-valid, with0644/0755 permissions and successful fresh/overwrite extraction under umask0077. Final archives are built from the documented release source and rechecked before delivery. Hosting-only ZIP/download-page changes are excluded from archive recursion; delivered application files match the release source.

Use the enclosing archive's `BUILD-INFO.txt` for exact source version/commit. `modules/pinch-motion/2.2.0/SOURCE.json` records runtime hashes; `contracts/motion-comparison-v1/SOURCE.json` records contract/fixture hashes. The accompanying ZIP verification report records CRC, exact content,0644 files/0755 directories, fresh extraction, overwrite of0600 files and restrictive-umask checks. See `motion-quickstart-v1.12.0.md` for operating instructions.
