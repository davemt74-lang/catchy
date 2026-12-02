# Pinch v1.12.3 — body recovery, swipe continuity and button navigation

## What changed

### Button presses keep their intended target

A natural thumb/index pinch with the other three fingers extended could reserve swipe intent before the current button target was resolved. The same conflict affected the retained sticky target just outside a button. Intent now uses the current direct and sticky targets: a pinch started over a button remains a button press. A swipe already started over the canvas retains ownership while crossing controls. Each hand is resolved independently.

### Swipes tolerate a briefly hidden pinch

A supported pinch + three fingers up starts the swipe over exposed canvas. Once active, wrist observations use the initial palm scale; a brief apparent Open or unclear finger pose does not immediately surrender control to clicks, drawing, grabs, selection or the three-second menu. The new Swipe tracking grace defaults to 250 ms and is adjustable from 100 to 400 ms in 25 ms steps. Normal calibration persistence includes this setting.

The upper-left hand status and calibration feedback progress through ready, Swiping with energy, Layers opened/closed with energy, or Try again for an attempt below the configured action target. Energy is normalized measured travel, not force or a recognition probability. The action threshold still defaults to 100%; existing preferences are retained. Each accepted stroke acts once.

Actual wrist loss pauses measurement and clears pending actions. Reacquisition inside grace rebases the wrist, discards an unfinished path and requires fresh contiguous observed movement. Unseen travel, a return-position jump, and time alone cannot add actionable energy. Hard interruptions still cancel immediately and require a fresh open/close cycle. A practice animation gap after recognition cannot automatically replay the same invocation and double its counter.

### Body ambiguity is visible and recoverable

Previously every structurally valid pose candidate was treated as another visible body, even if all its joints had zero visibility. Such a candidate paused all hand gestures. This release tracks supported visible candidates separately: an existing body connection must have both endpoints visible under the unchanged visibility, presence and image-boundary checks. Raw bodyCount, raw status and capture metadata remain unchanged; training capture still rejects ambiguous ownership.

Two supported candidates pause navigation immediately. Recovery requires three distinct fresh observations of one supported candidate spanning at least 300 ms. Missing, stale, future, reordered, paused or failed evidence resets progress without clearing a genuine block. Cached and in-flight pre-recovery hand frames cannot resume gestures.

The persistent recovery card exposes Use hands only and Retry body. Hands-only disables the optional body tracker while preserving the hand camera. Retry restarts body inference without bypassing unresolved ambiguity. A real pause takes precedence over old swipe result messages.

## Verification and scoring

The complete suite passed 1,320 of 1,320 tests with zero failures, skips or cancellations. All 14 packaging unit tests passed. Syntax and generated-asset consistency checks passed. The final counts and gates are in motion-release-results-v1.12.3.json and results/v1.12.3/. Each patch acceptance area is recorded separately as Pass or Pending. Deterministic sequences exercise actual production routing, recognizers, body-session callbacks, button targets and action handlers with synthetic detector observations. They prove software transitions; they do not prove physical camera accuracy.

Regression coverage includes drawing and selection, 20 grip/drag/drop operations, 20 below-threshold swipes producing zero actions, and 20 valid swipes producing exactly one action each. Independent tests cover both hands, sticky button edges, active swipes crossing UI, the three-second boundary, custom energy thresholds, real wrist loss, continuity expiry, large discontinuities, body interruptions and fresh-open recovery.

Native browser checks cover startup without starting a camera, actual left-open/right-close practice controls and energy feedback, calibration persistence across page reload, and the actual app at 360×800 and 1366×768. Both viewports have no document overflow, reachable controls and only the existing settings scroll area. The recovery card layout uses an explicitly simulated fixture. No application-origin console errors were observed; browser-extension metadata errors are identified separately.

Low-light accuracy, real swipes and button hit rates, false-body recovery on David's camera, representative distances, physical performance, recognition/counting acceptance and full browser-process restart remain Pending. This is a usable candidate for those checks, not a physical-camera 10/10 claim.

## Compatibility and release provenance

The body/motion recognition implementation remains unchanged. The reusable motion module remains 2.2.0; Motion Lab, Compare movements, existing raw recording contracts and the VP3 endpoint are unchanged. The canvas hand-swipe recognizer changes in this release; it does not alter immutable imports already delivered to VP3. No new body samples are sent to the VP3 v1 endpoint.

The compatibility report compares 111 immutable module/contract/vendor files and 24 canonical motion files with v1.12.2. The previous comparison milestone remains 9 Pass / 0 Fail / 1 Pending, and the original body milestone remains 5 Pass / 0 Fail / 5 Pending. This patch does not upgrade those physical evidence scores.

BUILD-INFO.txt in the complete deployment archive records its source commit. FILES.sha256 records payload hashes. The packaging gate checks CRCs, exact bytes, directory/file permissions, clean extraction, overwrite of existing 0600 files, restrictive umask extraction and the versioned asset graph. Source and deployment archives share the recorded application source commit; the later delivery checkpoint only hosts those release artifacts. The committed application candidate passed all seven archive gates for both ZIPs. Its receipt is retained in results/v1.12.3/archive-candidate-verification.json; the final archive receipt accompanies the released ZIPs.

## Install and try

Extract the entire current Complete/Full Deployment ZIP with overwrite enabled into the same HTTPS application folder. Open launch-v1.12.3.html and confirm v1.12.3. It is a complete installation and needs no older release.

1. Start with Body tracking & mirror off and a light facing the hands. Test ordinary button pinches with the remaining fingers naturally extended, including near a sticky edge.
2. Over canvas, open the hand, form pinch + three up, then move left or right. Watch the hand status change to Swiping with energy. Left opens Layers and right closes it once the configured energy is reached.
3. Try briefly turning the pinch away, then returning it. Start with the 250 ms grace; increase toward 400 ms if needed. Actual wrist loss may require a fresh movement segment; it never counts unseen travel.
4. Perform a small attempt below target and check Try again. Open the hand before trying again. Repeat with each hand.
5. Enable the mirror and repeat. Separately test genuine two-person ambiguity, a single-person recovery and Use hands only. Brightness assist affects only the hand detector and cannot recover missing detail or motion blur.

Use the included physical-test template to record observed results. Keep new evaluation attempts separate from saved training examples.
