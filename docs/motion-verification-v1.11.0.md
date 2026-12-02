# Pinch Motion Lab v1.11.0 — verification and release evidence

This release is a usable standalone candidate for David’s physical-camera tests.
It is **not a 10/10 camera-accuracy claim**. The project suite passes **981 tests**
and the packaging regression suite passes **14 tests**. Native browser video
encoding, decoding, synchronized review and IndexedDB transactions have been
exercised. The development browser lacks WebGL2, so actual recorded-video
MediaPipe execution and physical tracking accuracy remain Pending.

## What this release adds

Video is optional and off by default. The user explicitly starts a 2–15 second
recording using the existing camera’s video track. No audio is captured and no
second camera is opened. The user reviews the clip and chooses separately
whether to retain its bytes. Skeleton-only recording remains available.

Review combines the clip and original anatomical skeleton. It supports slow
playback, original-time scrubbing and sample-frame stepping. For unindexed WebM,
a bounded muted preparation pass establishes seeking; that pass cannot approve
review. A shortened clip cannot unlock Save for the complete skeleton. The user
may explicitly discard optional video and review the original skeleton instead.

Recorded-frame processing is a separate local action with progress and Cancel.
The processor samples sequentially, keeps observed media timestamps and permits
one in-flight inference. Low-visibility evidence, missing participants and
ambiguous ownership create quality intervals. It records whether timestamps
came from a decoded frame or a seek-position fallback. It does not claim every
encoded frame was analyzed. Models and decoders are released on completion,
cancellation, timeout and unsupported graphics.

Original v2 training data remains unchanged. Processed video analysis is separate
review evidence, with explicit Save after replay. It never becomes an evaluation
example, modifies the frozen recognizer, increments a live repetition or sends
an event/action to VP3. Agent suggestions remain proposals: accepting one selects
a motion name; it cannot start the camera, grant consent, record or save.

## Acceptance score

Each original criterion earns one point only when every requirement is shown.
The full deployment and source archives passed the committed archive gate.
The remaining five rows need the physical/restart evidence identified below.

**5 Pass, 0 Fail, 5 Pending — 5/10 against the complete acceptance criteria.**

| # | Acceptance area | Status | Evidence | Remaining check |
| --- | --- | --- | --- | --- |
| 1 | Tracking and performance | **Pending** | Anatomical association, mirroring, visibility and quality diagnostics pass deterministic tests; browser display mirror toggle verified. | Target PC: near/mid/far alignment; 60s at >=15 pose updates/s and p95 <=200ms; actual offline model run with WebGL2. |
| 2 | Camera and interruption handling | **Pending** | Real controller/camera lifecycle sequences cover ownership, 10 controlled start/stop cycles, focus/hidden loss, >600ms gaps, participant changes and video cancellation. Native capture never stops the borrowed owner track. | 10 physical camera start/stop cycles, <=1s owned-track shutdown, actual interruptions and restarts. |
| 3 | Recording and review | **Pass** | 2–15s bounds, explicit consent, separate Record/review/Save, interruption/discard zero persistence; media-clock replay, slow speed, frame step and optional-video recovery verified. | No independent functional requirement outstanding. |
| 4 | Persistent examples | **Pending** | Real browser native IndexedDB saves, 20 idempotent retries, exact fresh-connection restore, relabel, delete-video and record deletion pass. Existing five skeleton examples restored after page reload. | Five camera examples across a full browser-process restart; relabel/delete followed by a second restart. |
| 5 | Recognition quality | **Pending** | Frozen unchanged v1.10 recognizer: synthetic holdout 20/20 positives, 0/20 negative false positives. Original examples alone feed preparation. | 20 unseen physical positives and 20 negatives, >=18 hits and <=1 false positive; thresholds frozen first. |
| 6 | Repetition counting | **Pending** | Fresh synthetic sets finish 10,10,10; stillness, partials, held poses and interruption add no extras. Video processing and replay never call the live counter. | Three fresh physical sets of 10; prescribed stillness, partial, held-open and interruption checks. |
| 7 | Existing gesture regressions | **Pass** | Drawing/selection; 20 grip-drag-drop operations; 20 below-threshold swipes produce 0 actions; 20 valid swipes produce exactly 20 actions; left opens/right closes;hold priority and calibration persistence pass. | No independent functional requirement outstanding. |
| 8 | Contract and compatibility | **Pass** | Exact v1/v2 loading and new video record/bundle round-trips; strict validation, SHA-256 media binding and atomic rollback pass. v1/v2 contracts, recognition core and module 2.0.0 unchanged. VP3 endpoint untouched. | No independent functional requirement outstanding. |
| 9 | Event preview and source separation | **Pass** | Live-route event schema/uniqueness tests pass. 20 skeleton replays and20 recorded-media controller replays create 0 live events, evaluations or saves. Native browser replay also retains0 live events. | No independent functional requirement outstanding. |
| 10 | Usable release | **Pass** | 981 project tests and 14 packaging tests pass; 360×800 and1366×768 expanded review fit;canvas v1.11 startup ready; no uncaught app-origin errors observed. | Full deployment/source archives passed CRC, exact committed bytes, modes, clean extraction and restrictive overwrite checks. Physical checks remain above. |

## Automated and native-browser evidence

The raw outputs are included in the deployment and source releases:

- [Full project suite](results/v1.11.0/node-tests.txt).
- [Packaging regression suite](results/v1.11.0/packaging-tests.txt).
- [Syntax and generated-source checks](results/v1.11.0/source-checks.txt).
- [Native browser results and precise limitations](results/v1.11.0/browser-results.json).
- [Frozen synthetic recognition evaluation](results/v1.11.0/synthetic-recognition.json).
- [Unchanged-core SHA-256 checks](results/v1.11.0/compatibility-hashes.json).

| Check | Result | What it establishes |
| --- | --- | --- |
| Full project tests | 981 passed, 0 failed/cancelled/skipped/todo | Existing canvas/gestures and new motion/video software regressions |
| Packaging tests | 14 passed | Complete archive validation, permission and overwrite regression behavior |
| Actual controller handlers | 53 passed | Consent, capture/review/Save gates, interruption fences, source isolation, processing, restore and explicit skeleton-only recovery |
| Video capture module | 26 passed | Borrowed track ownership, MIME selection, bounded capture, final flush, errors, cancellation and stale callbacks |
| Video contract and storage | 55 passed | Exact round-trip, strict validation, hash binding, atomic rollback, idempotency, retention, relabel/deletion and analysis updates |
| Video processor and adapter | 31 passed | Original times, sequential decoding, anatomical channels, quality intervals, cancellation, late cleanup and native browser timer receivers |
| Media review | 16 passed | Media-clock completion, bounded gap handling, source provenance, seeks, rates, incomplete-video rejection, decoded dimensions and URL release |
| HTML/controller wiring | 1 passed | Every referenced control exists in a real opening tag; no duplicate IDs or malformed closing-tag attributes |
| Native browser capture | Pass | Real VP8 WebM encoding, final flush, decoded 640×480 frames and playback; no audio; borrowed owner track remained live |
| Native browser pipeline | Pass | Real codec/decoder plus injected synthetic landmarks: 33 decoded frames, 30 inference frames, increasing original timestamps and full cleanup |
| Native browser storage | Pass | Real IndexedDB Save, 20 duplicate retries, exact reconnect restore, relabel, video-only removal and whole-record deletion |
| Actual MediaPipe recorded-video execution | Pending | Explicit, bounded WebGL2 limitation in the managed browser; no fabricated output |
| Production media review | Pass | Native clip replay at 2× completed; frame step reached 2150 ms; mirroring toggled; live/replay/simulated event counts stayed zero |
| Production responsive layout | Pass | Expanded review at 360×800 and 1366×768: no horizontal overflow, no nested scroll regions, enabled controls reachable |
| Production canvas entry | Pass | `data-pinch-version=1.11.0`, application state `ready`, existing saved scene restored, camera off |

The native pipeline uses a clearly identified injected synthetic detector. It
validates browser media and storage plumbing; it does not infer landmarks from
pixels and does not establish tracking accuracy. The separate actual-model
fixture attempted the vendored models and reported unavailable WebGL2. Its one
object URL was revoked and no decoder element remained. Physical-camera tests
and a full browser-process restart were not performed.

No uncaught app-origin browser error was observed in the final checked flows.
The browser extension emitted metadata errors from `chrome-extension` URLs;
these are recorded separately from application results. The unsupported graphics
message is an explicitly handled application state, not a claimed model pass.

### Browser findings repaired before packaging

- Native timer functions needed the correct Window receiver. The pipeline and
  review now retain it, with receiver-sensitive regression coverage.
- Some MediaRecorder WebM clips initially advertise an unbounded duration.
  Bounded preparation and native seek completion now support their timeline.
  Requested seek positions never replace observed media timestamps.
- One malformed HTML option caused the processed overlay control to be missing.
  The markup was repaired and a controller-to-real-HTML wiring check was added.
- New analysis on an already-saved record could be lost by changing source or
  opening another row. Unsaved analysis now blocks that transition and edits
  until the user saves or explicitly discards it.
- Sparse processed evidence must still be reviewed across the full media time,
  including missing-tail intervals. A single frame at zero cannot approve it.
- Async example reads now snapshot source/store ownership and use generation
  fences; row loads, relabel and deletion lock competing actions while pending.
- The native review rejected a test clip ending at 2548 ms while its synthetic
  skeleton extended to 3000 ms. Save stayed locked and no timestamps were scaled.
  The explicit original-skeleton recovery path is regression-tested. The later
  complete review demo used a separately generated 2200 ms synthetic sequence.

## Unchanged recognition and gesture baseline

The source baseline is Pinch v1.10.0 commit
`c497d343f8e1d2e2a93d31c355fb4703acb4ef81`. The recognition implementation,
thresholds, original v1/v2 contracts, original recorder/store, event core and
portable module 2.0.0 remain byte-for-byte unchanged where recorded in the
compatibility evidence. Canvas entry/import URLs advance to the new release.

The frozen synthetic evaluation retains model
`personal-fnv1a64-e70ba0d6cfd9dc2d`, algorithm
`pose33-jumping-jack-cycle-dtw-v2`, five training seeds 2101–2105, unseen positive
seeds 2801–2820, negative seeds 3201–3220 and counting seeds 9080–9082. Results
remain 20/20 positive hits, 0/20 negative false positives and counts 10/10/10.
Standing still, partial cycles, held-open poses, tracking interruptions and
adversarial arm timing add no extra repetitions in their deterministic cases.
These are synthetic results, not a new human accuracy score.

The original gesture suites still cover drawing, selecting and resizing;
20 complete grip/drag/drop transactions; 20 below-threshold and 20 valid swipes;
left-open/right-close demonstration; swipe ownership through the three-second
hold boundary; and calibration serialization/restoration.

## Reusable module, contracts and provenance

`modules/pinch-motion/2.1.0/` contains the single recognition implementation and
portable recording, review, video contract and storage APIs. Its `SOURCE.json`
hashes each runtime file. Detector-specific offline processing/MediaPipe files
remain host adapters; their source is included in the full build. The original
2.0.0 module remains available unchanged.

`contracts/motion-training-v2/` preserves body/hand topology, coordinate system,
mirroring, capture timing, visibility, extractor metadata and the exact merged
VP3 v1 contract reference. `contracts/motion-video-v1/` adds strict versioned
attachments, recorded-video analysis, combined records and portable JSON backup
bundles. Raw bytes bind by SHA-256. Retained video and evidence commit atomically.
Deleting video retains original skeleton data and reviewed analysis provenance;
retrying an old Save cannot resurrect deleted media.

The VP3 reference remains merged PR #1004 at
`fb927b1102ad2e1c2d1934cf8eac3a74032d6144`. No VP3 repository file, v1 endpoint or
immutable v1.7.0 vendored recognizer was changed. No body/video upload is sent to
that endpoint. Participant references do not verify identity; motion labels are
observations. Shared training, group consent and token rewards remain later work.

The completed ZIP’s `BUILD-INFO.txt` identifies its exact committed source;
`FILES.sha256` and the release archive report identify its packaged bytes. The
ZIP contains all required runtime files and vendored tracking assets, so it does
not require installation of an earlier release. The source ZIP also includes
regression suites and explicit browser fixtures.

## Exact physical handoff

Use [the operating guide](motion-quickstart-v1.11.0.md),
[acceptance plan](motion-acceptance-plan-v1.11.0.md) and
[fillable JSON evidence template](motion-physical-test-template-v1.11.0.json).
Complete the designated-PC throughput/alignment trial, ten camera lifecycle
cycles, full browser-process restart persistence, frozen 20-positive/20-negative
recognition trial and three physical sets of ten. Add actual recorded-video
processing, visibility/occlusion/person-change checks and report video/skeleton
skew. Keep raw failures and interrupted attempts. Any tuning requires a new
frozen model and a new unseen evaluation set.

A full **10/10** is earned only after all ten acceptance rows pass with that
physical evidence. The software release does not substitute generated movement
or a clean browser pipeline for it.
