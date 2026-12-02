# Pinch v1.12.6 — 10% swipe activation and steadier hand channels

## Findings and corrections

The shared activation default is **10%**. Calibration identifies the current build and effective setting in its header. The slider, header, meter marker, recognizer and Layers action all use the same direct percentage, adjustable from 1–200% in one-point steps.

The prior v1.12.5 source defaulted to5%, but preserved saved values already marked `swipeEnergyVersion: 2`, including 100%. The user's client storage and loaded version were unavailable, so that is a demonstrated persistence path rather than a confirmed diagnosis of their screen. A true 100% setting in that source could not pass its action gate at 15–20%. This release migrates older swipe thresholds to 10% once with marker 3, preserving other preferences. Later custom choices persist normally.

After both hands had appeared, a missing hand's old position could steal assignment from the moving, visible hand during a brief handedness-label error. The existing continuity logic now applies to the uniquely freshest channel while retaining both histories for paired reacquisition. Confirmed contradictory identities, distant ambiguity, missing observations and expired continuity keep their existing handling. No new detector or smoothing layer was added.

The short-swipe target was still waiting for motion proof designed for a full-palm movement. At ordinary test cadences, a valid10% crossing waited until15%. Sample/time proof now scales with the selected threshold, with a floor of three observations, two actual forward steps and 60 ms. At 100% and above the original four observations / 80 ms remain. An explicitly shorter configured duration remains supported. An isolated jump followed by waiting cannot create an action.

Small waiting jitter could also contaminate the retained path and fail its straightness check. Before claim only, a tiny noise prefix can be trimmed to its last actual reverse turn. Its entire 2D extent must fit within the smaller of 4% of reference travel or half the selected target. Actual coordinates and timestamps remain. Claimed strokes are never trimmed; larger zigzags, diagonal travel, reversals and discontinuities retain their rejection checks.

An initially suspected camera aspect coordinate defect was ruled out before coordinate changes. Existing wrist samples already supported camera-height x greater than one. A regression test records that correction; this release makes no coordinate-fix claim.

## Acceptance and evidence

| Area | Status | Evidence |
| --- | --- | --- |
| Shared10% setting and migration | Pass |16 production settings/rendering tests; actual browser migration of v2/100% to 10%. Other preference preservation and storage failures covered deterministically. |
| First valid low-energy activation | Pass — deterministic |36 positive before/after traces across both hands, horizontal directions and15/20/30 updates/sec. Clean activation moves from 15% to 10%. |
| Waiting jitter and false-action checks | Pass — deterministic |±1–2% waiting jitter then deliberate movement recognizes at 11–12% from its real turn point. All 36 positives pass; eight jitter traces previously cancelled.240 below-threshold attempts emit zero events. |
| Hand-channel continuity | Pass — deterministic |Nine assignment cases: baseline2 pass/7 fail; corrected9 pass. Two integrated assignment→pinch→pose→swipe→Layers cases change from fail to pass. Tracker/worker group 44/44. |
| Existing software regressions | Pass |Full Node suite 1,396/1,396; packaging unit suite 14/14. Includes drawing, selection, grip, swipes/hold, interruptions, recording/replay/persistence and comparison. |
| Browser controls and layout | Pass |10→11→12 through real buttons; reload retains12; range bounds1–200. Header, slider and marker agree.360×800 and1366×768 fit with one existing drawer scroll area; no application errors. |
| Immutable compatibility | Pass |174 protected files unchanged against prior delivery, verified with SHA-256. |
| Archive gates | Pass | Both committed candidate archives pass all seven integrity, permissions, extraction and versioned-asset gates. The final receipt accompanies the ZIP. |
| Physical camera, lighting and performance | Pending |No physical-camera accuracy is inferred from synthetic landmarks or browser UI checks. |

Detailed evidence is under `docs/results/v1.12.6/`. The larger milestones retain their prior scores: comparison 9 Pass/0 Fail / 1 Pending; body milestone 5 Pass/0 Fail/5 Pending. This patch does not establish a complete physical 10/10.

## Preserved behavior and limits

Drawing, hover selection, grip/drag/drop, resize/rotation, button priority, swipe-versus-hold ownership, configurable 250 ms swipe grace, missing-wrist pause/rebase and one action per attempt remain. Left opens Layers; right closes it. No unseen travel counts. Pinch/finger classifier thresholds and pointer-smoothing defaults did not change.

Motion Lab, Compare movements, personal recognition, contracts, immutable reusable module 2.2.0, vendored models and VP3 endpoints remain unchanged. This release sends no body format to VP3.

The meter reports directional wrist travel, not force or calibrated confidence. Camera updates are discrete, so the first valid crossing may be above 10%. A later follow-through peak can exceed the energy at which Layers opened. Physical low-light tracking, representative distances, false-positive rates and latency require David's device.

## Installation and camera test

Extract the complete ZIP with overwrite enabled into the existing HTTPS application folder. No older release is required. Open `launch-v1.12.6.html`; in Calibration confirm **Pinch v1.12.6 · Swipe activation 10%** and **Minimum swipe energy 10%**. Older thresholds migrate once while other valid preferences remain.

Open one hand over exposed canvas, form supported Pinch + 3 up, wait for ready feedback and move left or right. Check both the actual Layers action and energy at activation. Test each hand, then show both and remove one to check channel continuity. Include 1–2% noise, incomplete motion, a held pose and wrist loss. Record actual observations in the physical-test template; separate first activation energy from later peak.

`BUILD-INFO.txt` identifies the exact application source commit; `FILES.sha256` inventories payload bytes. Deployment and source archives are produced from a clean committed checkout with all required runtime files and versioned assets.
