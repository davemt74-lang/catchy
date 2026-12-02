# Video contract and storage verification

This is module-level evidence for the Pinch v1.11 candidate. It does not replace
the release's browser and physical-camera acceptance report.

## Automated checks completed

Command: `node --test tests/motion-video-contract-store.test.mjs`

Result on 2026-11-30: **55 passed, 0 failed, 0 skipped**.

| Area | Status | Evidence |
| --- | --- | --- |
| Strict contracts | Pass | Supported versions, exact fields, UUIDs, finite landmarks, topology, visibility, original timestamp order and audio/consent requirements |
| Source separation | Pass | Original camera/simulated origin preserved; derived analysis requires `recorded-video`; camera and simulation stores reject cross-source writes |
| Exact transport | Pass | Record and bundle round-trips preserve original sample, analysis frames and metadata; encoded bytes hash checked; 2 MiB import avoids regex recursion |
| Bounded retention | Pass | Per-clip, total retained-media, example-count and import bounds; malformed or unbound media fails explicitly |
| Review and retention choice | Pass | Save requires explicit review; declining video retention creates no media row while preserving skeleton and analysis |
| Atomic save/delete | Pass | Rollback-capable multi-store fixture aborts records and media together on quota/write/delete failure; success is not reported early |
| Retry behavior | Pass | Twenty concurrent Save calls create one row and one Blob; changed evidence under the same ID is rejected |
| Relabel and deletion | Pass | Reopened store preserves changes; stale retries cannot undo a label or restore deleted video; deleting the record removes both stores' rows |
| Reviewed reprocessing | Pass | Separate explicit `saveAnalysis` keeps the original example unchanged, enforces original clip binding and rejects reused analysis IDs with different content |
| Existing format compatibility | Pass | Original v1 hand fixture loads unchanged; existing v2 validator remains in use; video records cannot masquerade as v2 samples |

The persistence fixture serializes transactions, stages both object stores and
rolls back all writes on failure. It verifies the module's transaction behavior;
it is not a claim that real browser restart persistence has been measured.

The original v2 schema and all four video schemas passed Draft 2020-12 schema
validation. Registered schemas accepted all four portable fixtures. This checks
structural agreement; JavaScript enforces cross-frame and cross-artifact rules.

The generated simulated WebM was inspected with `ffprobe`: VP8, 320×240, 10 fps,
3.000 seconds, 7,714 bytes. It shows a synthetic title card, with no participant.
Its digest matches the fixture attachment and portable bundle. This confirms
encoded fixture validity, not detector accuracy or anatomical correctness.

## Separate checks still required

Real-browser IndexedDB save/reopen/import/delete, actual MediaRecorder capture,
decoded-frame processing, camera/skeleton synchronization and mobile/desktop
interface checks belong to the release browser report. Human recognition quality,
representative camera distances, physical mirroring/anatomical handedness and
the user-defined counting trials remain physical-camera acceptance checks.

No simulated fixture earns those physical-camera points, and this document does
not claim an overall 10/10 result.
