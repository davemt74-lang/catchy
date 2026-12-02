# Pinch v1.12.0 — Compare movements acceptance plan

This plan defines evidence, not a completed physical evaluation. The original ten-area body/recognition acceptance remains in `motion-acceptance-plan-v1.11.0.md`; unchanged physical requirements continue to apply. The new comparison feature is scored separately below. Each row earns one point only when every requirement is demonstrated. A complete physical 10/10 requires row10; software results alone cannot substitute for it.

| # | Feature section | Required result |
|---|---|---|
|1|Reference integrity|Load reviewed skeleton/video-store reference without mutation. Imported reference requires full replay and separate acceptance. Same sample/exact reused evidence and mixed camera/simulation rejected.|
|2|Fresh capture and review|Explicit camera start and consent; 2–15 second attempt; full uninterrupted replay and separate Accept; capture gap, changed ownership, consent withdrawal, blur/hidden/reset invalidates unfinished attempt with zero saved records. Camera preference retained.|
|3|Phase analysis|Complete observed closed/open/closed cycles only; selectable repeated cycles; original phase anchors/timing unchanged; partials, held poses, stillness and interrupted cycles not assigned a complete comparison.|
|4|Comparison playback|Paired original timestamps, phase and elapsed modes, four speeds, observed-frame stepping, mirror on/off, normalized ghost with missing anchors hidden; no generated coordinates or stale-frame hold.|
|5|Measured findings|Correct attempt-minus-reference phase/cycle timing, normalized 2D measurements, signed arm timing; similarity clearly uncalibrated; no score when unsupported.|
|6|Evidence quality|Missing/low/stale/sparse intervals with exact times/joints, clickable inspection, later clean cycle can compare without hiding earlier uncertainty.|
|7|Recording proposals|Focused reference/attempt suggestion; acceptance only prepares controls; zero camera/record/save actions; never silently replaces unsaved evidence.|
|8|Private persistence and compatibility|Separate atomic comparison store, duplicate-id save, reconnect/reload restore, delete, exact export/import, source separation, corrupt/tampered/version rejection, bounded resource use; original stores/contracts/modules unchanged.|
|9|Usable regression-tested release|360×800 and1366×768, reachable controls, no horizontal overflow/new nested scrolling, no uncaught app errors; core/gesture/replay regressions pass; full ZIP and reusable2.2.0 module with source hashes/fixtures/instructions.|
|10|Physical comparison validation|Actual webcam reference and fresh attempt flow with qualified tracking performance; human-annotated phase/timing comparison, mirror/distance/loss checks, actual browser-process restart persistence. Report device/tracker/method and raw errors.|

## Physical protocol for comparison

Use the designated PC/browser/camera and record the same metadata as the existing Motion Lab plan: release/source hashes, browser version, GPU/graphics acceleration, camera/resolution/rate, lighting and measured near/mid/far distances. Use one participant and treat the track ID as temporary rather than identity.

First complete the existing 60s unique-pose-rate/overlay-latency check (>=15Hz in every bin and p95<=200ms), plus the ten camera lifecycle cycles. These measures already exist in Motion Lab. A comparison cannot correct unreliable input tracking.

Record one reviewed reference and five separately performed complete attempts at a normal and deliberately slower cadence. Keep one full cycle visible at near/mid/far distances, mirror on and off. For each, perform the full review/Accept/Compare/Save sequence. Annotate the first fully open and return-to-closed frames in a retained optional Motion Lab video or independently logged observation; report the discrepancy against the skeleton's original timestamps and its acquisition interval. Do not assert exposure-clock accuracy. There is no calibrated medical/form-quality target: this feature measures observed2D movement. Record disagreement and actual errors rather than only a pass checkbox.

Verify the phase-aligned view shows corresponding stages and preserves distinct original times. Verify elapsed mode shows actual timing differences. Check ghost normalization at different camera distances, plus missing hips/shoulders suppression. Confirm left/right anatomy remains correct when mirroring changes. Compare changes at the two target viewport sizes.

Perform separate negatives: standing still, ten partial movements, a10-second held-open pose, arm-only movement, and occlusion during an incomplete cycle. Expect no complete score for an unfinished/invalid movement. Occlude a wrist for part of a recording that also includes a later clean cycle; expect the bad interval to remain listed and only the later clean cycle selectable. A second person or participant ownership ambiguity must invalidate unfinished capture.

Save five distinct comparisons; export them; fully quit and restart the browser/profile; open each and verify original IDs, timestamps and report. Delete one, restart again and confirm absence; original training reference remains. Import one exported backup, review both parts and Save; ensure same ID creates one record. Record exact IDs and any failures.

Replay a saved comparison20times and verify no training/evaluation write, live observation or external VP3 action. Accept recording proposals and verify they do not start camera/capture/save. Test focus loss, a hidden page, camera restart and browser back/forward restoration. Preserve the original background-camera preference.

The original physical recognition targets (18/20 positives, <=1/20 negative false positives and3sets of exactly10) remain pending until independently performed under a frozen recognizer. Comparison attempts are not training and cannot be retroactively used to tune a model while retaining prior evaluation results.

## Evidence files

Use `motion-physical-test-template-v1.12.0.json` for comparison evidence and the original v1.11 template for the full body/recognition milestone. Preserve raw successful, failed and interrupted attempts. Deterministic/browser results must be labeled separately from physical evidence. No automatic10/10 claim is generated by demo content.
