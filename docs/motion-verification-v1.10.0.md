# Pinch Motion Lab v1.10.0 — release evidence

**This is a usable standalone candidate for physical-camera evaluation, not a
10/10 camera-accuracy claim.** The latest automated suite passes **818 tests**;
the packaging suite passes **14 tests**. The current strict recognition algorithm
passes its separately frozen synthetic evaluation, and the production browser
playground completes the simulated ten-jack demonstration. No physical-camera
recognition or designated-PC performance result was collected in this session.

The machine-readable companion is `motion-release-results-v1.10.0.json`. It
contains the full synthetic case results, frozen training manifest and settings,
acceptance statuses, browser evidence and remaining physical checks.

## Scope and provenance

The build starts from Pinch v1.9.0 source commit
`d988ae868efed0b3afa29209269adac51fe2ac3b`, preserving drawing, selection,
grip/drag/drop, swipe-versus-hold priority, minimum swipe energy and calibration.
Swipe left continues to open Layers; swipe right closes it.

This work remains in Pinch. The merged VP3 contract was read at
`fb927b1102ad2e1c2d1934cf8eac3a74032d6144` from PR #1004. Its exact v1 README and
provenance are retained under `contracts/motion-training-v2/`. No VP3 code,
endpoint, private inbox or immutable Pinch v1.7.0 vendored module was changed.
The new body format is not sent to the existing v1 hand-only endpoint.

The complete deployment's `BUILD-INFO.txt` identifies its exact source commit.
`modules/pinch-motion/2.0.0/SOURCE.json` records SHA-256 hashes for the reusable
module files. Those release records identify the tested source; the recognizer's
`fnv1a64-*` model fingerprint is for reproducibility and is not an authentication
or cryptographic integrity claim.

## Acceptance score

Each row earns one point only when all of its requirements are demonstrated.
**5 Pass, 0 Fail, 5 Pending: 5/10 against the complete acceptance criteria.**
The full deployment and source archives pass the mandatory release gates. The
five Pending rows require the checks stated below; automated or simulated results
do not replace those checks.

| # | Area | Status | Demonstrated evidence | Exact remaining requirement |
| --- | --- | --- | --- | --- |
| 1 | Tracking and performance | **Pending** | Deterministic body/hand association and rendering tests cover anatomical channels, both display mirror settings, visibility, stale data and synthetic distances. The performance probe is tested for unique pose counting, 60 one-second bins, p95 and rejection of replay/simulation evidence. | On the designated PC, verify actual limb alignment at near/mid/far distances with mirroring on/off; collect 60 continuous seconds with every one-second bin at least 15 pose updates and p95 frame-to-overlay latency ≤200 ms. Record PC, camera, browser and extractor versions. |
| 2 | Camera and interruption handling | **Pending** | Production page opens camera-off without a sensor request. Ten deterministic start/stop cycles through the real HandTracker lifecycle with controlled streams keep at most one stream and end owned test tracks immediately. Pending permission grants, restarts, >600 ms gaps, hidden/focus loss, participant ambiguity and background preference are covered. | Repeat ten actual-camera start/stop cycles on the target PC, measure Stop-to-all-tracks-ended ≤1 second, and physically exercise tracking loss, focus/hidden changes and participant changes. |
| 3 | Recording and review | **Pass** | Production recorder/controller tests enforce consent plus a separate Record action; 2–15 second examples; rejection below 2 seconds; automatic upper-limit stop into review; Stop, Replay and Discard; separate reviewed Save; and zero saved examples after discard/interruption. Consent remains withdrawable. Scrubbing or background replay catch-up cannot unlock Save. | No independent functional requirement outstanding. Physical tracking quality is scored separately in rows 1, 2, 5 and 6. |
| 4 | Persistent examples | **Pending** | Real Chrome IndexedDB fixture saved five distinct synthetic examples. Twenty duplicate retries created zero extra records. Reload with a new connection retained all five exactly. Relabel one/delete one, followed by another reload, retained four with exact remaining skeletons and metadata. Production store tests also exercise transaction rollback and quota/blocked-storage failures. | Fully quit and restart the same browser/profile on the same origin; verify five actual examples, then relabel/delete and repeat a full browser restart. Page reload and a new DB connection do not prove browser-process restart persistence. |
| 5 | Recognition quality | **Pending** | A frozen five-example synthetic model recognizes 20/20 distinct positive attempts and produces 0/20 false positives. Raw attempts and errors are reported separately below. Evaluation is source-separated, never copied into training, and cannot reuse the same training ID or exact skeleton under another ID. | Freeze David's reviewed camera examples and thresholds; collect 20 unseen physical positives and 20 unseen negatives covering stillness, walking, waving, squats and incomplete jacks. Require ≥18 correct positives and ≤1 false positive; retain all errors and interrupted attempts. |
| 6 | Repetition counting | **Pending** | Fresh synthetic sets finish 10, 10 and 10. Stillness for 30 seconds, ten partial cycles, a ten-second open hold and interrupted movements add zero counts. Extra regressions reject incomplete overhead movement and delayed unilateral arms. The latest production UI simulation finishes at 10. | Three fresh actual sets must finish exactly 10 each. Physically verify zero extra counts for the prescribed stillness, partial, held-open and interruption checks; recovery must require a fresh full cycle. |
| 7 | Existing gesture regressions | **Pass** | Production routing completes drawing and selection/resize transactions; 20 consecutive grip→drag→drop operations commit once each and undo independently; 20 recognized below-threshold swipes trigger zero actions; 20 above-threshold swipes trigger exactly one action each (10 opens, 10 closes). Swipe ownership survives the three-second hold boundary. Calibration serialization/reload and existing behavior regressions pass. | No deterministic requirement outstanding. These are gesture-routing regressions, not new physical recognition accuracy measurements. |
| 8 | Contract and compatibility | **Pass** | Exact v2 export/import preserves all landmarks, timestamps and metadata; original v1 hand fixtures load unchanged. Strict validation rejects malformed topology, finite-coordinate failures, timing, visibility, source and unsupported versions. Separate hand extractor metadata is preserved. VP3 v1 endpoint and vendored modules remain untouched. | No standalone contract requirement outstanding. A future VP3 body adapter and endpoint update are intentionally not part of this release. |
| 9 | Event preview and source separation | **Pass** | Accepted deterministic live-route recognitions produce the documented version, unique event UUID, motion, timestamp, similarity score, source, model ID and temporary participant reference. Twenty production-controller replays produce zero live-source events, evaluation attempts or saved examples. Source/participant changes cancel pending motion. No transport or external-action callback exists in the preview. | No independent source-separation requirement outstanding. Observe and retain an actual-camera preview during the pending physical trial. |
| 10 | Usable release | **Pass** | Latest production browser checks at 360×800 and 1366×768 show reachable controls, no horizontal overflow and no new nested scrolling. Floating Stop remains available during playback. No uncaught app-origin browser errors were observed. 818 project tests, syntax/generated-asset checks and 14 packaging tests pass. The complete deployment and source archives also pass CRC, exact committed-byte, 0644/0755 permission, fresh-extraction and restrictive-permission overwrite gates. Both include source provenance; the deployment includes the reusable module, fixtures, results and instructions. | No independent release requirement outstanding; physical acceptance remains as listed above. |

## Automated evidence

Latest available final-run logs report:

Raw outputs are included with the release:

- [Full Node test output](results/v1.10.0/node-tests.txt)
- [Packaging test output](results/v1.10.0/packaging-tests.txt)
- [Source and generated-asset checks](results/v1.10.0/source-checks.txt)
- [Complete synthetic recognition report](results/v1.10.0/synthetic-recognition.json)

| Command / suite | Result | Scope |
| --- | --- | --- |
| `npm test` | **818 passed; 0 failed; 0 cancelled; 0 skipped; 0 todo** | Full existing and new deterministic suite |
| `npm run check` | **Pass** | Canonical JavaScript syntax, portable-module/contract/document generation, and versioned release assets |
| `npm run test:package` | **14 passed** | Packaging regression checks; separate from final archive assembly |
| `node --test tests/motion-contract-capture.test.mjs` | **59 passed** | Contract, capture bounds, review, replay, storage transactions and adapters |
| `node --test tests/motion-app-integration.test.mjs` | **19 passed** | Actual controller and event handlers with controlled DOM/camera/store boundaries and real recorder/recognizer/ledger/preview |
| `node scripts/verify-motion-recognition.mjs` | **Pass** | Strict algorithm v2 synthetic holdout and negative-count results below |

The camera lifecycle suite uses controlled media streams and a controlled clock
around the real HandTracker lifecycle. Its immediate Stop result is a deterministic
ownership assertion; it is not a measured physical-camera release time. Likewise,
synthetic performance-probe timings test measurement arithmetic and filtering,
not the designated PC's model throughput.

Primary regression sources include `motion-camera.test.mjs`,
`motion-recognition.test.mjs`, `motion-contract-capture.test.mjs`,
`motion-app-integration.test.mjs`, `motion-events.test.mjs`,
`motion-evaluation.test.mjs`, `motion-suggestions.test.mjs`,
`motion-view.test.mjs`, `grab-routing.test.mjs`, `calibration.test.mjs` and the
existing drawing/selection/hand/swipe suites. Reproduce them from the full source
release with the commands above.

## Frozen synthetic recognition result

These are **simulated landmarks**, not physical-camera attempts.

- Recognizer contract: `pinch.motion.recognizer.v1`.
- Algorithm: `pose33-jumping-jack-cycle-dtw-v2`.
- Frozen model: `personal-fnv1a64-e70ba0d6cfd9dc2d`.
- Evaluation set: `synthetic-jacks-strict-overhead-v2`.
- Training seeds: 2101–2105, five distinct examples.
- Positive seeds: 2801–2820; negative seeds: 3201–3220.
- Fresh counting seeds: 9080, 9081 and 9082.
- Similarity threshold: 0.72; winner margin: 0.06. These are similarity settings,
  not calibrated probabilities.

| Check | Raw result | Errors |
| --- | --- | --- |
| Fresh synthetic positive attempts | **20 recognized / 20** | 0 missed positives |
| Fresh synthetic negative attempts | **0 false positives / 20** | None; categories include stillness, walking, waving, squats and partial jacks |
| Three fresh complete ten-jack sets | **10 / 10 / 10** | 0 count differences |
| 30 seconds standing still | **0 counts** | None |
| Ten partial cycles | **0 counts** | None |
| Ten-second held-open pose | **0 counts** | None |
| Partial opening amplitude 0.65 / 0.70 / 0.80 / 0.85 | **0 / 0 / 0 / 0 counts** | None in these adversarial fixtures |
| Right-arm lag 300 / 400 / 600 / 900 ms | **0 / 0 / 0 / 0 counts** | None in these adversarial fixtures |

Additional deterministic cases cover corresponding left-arm delays, a delayed
return of one arm, repeated almost-open bounces, open-on-entry, held closed poses,
missing visibility, stale repeated body frames, participant changes and loss of
focus. Small bilateral timing differences through 250 ms retain expected
complete synthetic cycles.

The earlier algorithm v1 result is **superseded**. Adversarial review found that
its previous low raised-wrist threshold could count partial openings. The final
algorithm requires overhead wrists, visible head references and coordinated
bilateral timing. After those changes were frozen, the new evaluation used the
distinct seed family listed above. Development adversarial fixtures are reported
as regression checks, not as unseen camera evidence. Any later tuning requires a
new frozen model and a new evaluation set.

## Browser evidence

Browser QA used managed Linux Chrome; the exact browser version was not recorded.
It was not David's designated PC. The page loaded with the camera off and did not
request permission until explicit Start camera.

The latest regenerated strict-algorithm production UI played ten synthetic jacks
and displayed **10 repetitions**, **0.981 similarity**, and **21.1 seconds**.
The event display showed **Live 0 / Replay 0 / Simulated 10**. This verifies the
playground's simulation/controller path and source labeling only.

Responsive iframe checks at **360×800** and **1366×768** measured no horizontal
overflow, reachable controls and no new nested scrolling. The mobile stage
placeholder fit after correction, and the floating Stop control was visible
during playback. No uncaught app-origin errors were observed. Browser-extension
metadata errors were excluded explicitly because they did not originate in this
application; they were not counted as application success or hidden as app errors.

The isolated real-browser storage fixture uses only
`pinch-motion-storage-qa-v2`. Its five examples survived page reload/new connection
with exact evidence. Twenty retries produced no extra row. Relabel/delete survived
another reload with four remaining examples. The fixture clears only its synthetic
test database. A full browser-process restart remains Pending.

## Operating and physical-test handoff

Use `motion-quickstart-v1.10.0.md` for the ordinary flow and
`motion-acceptance-plan-v1.10.0.md` with
`motion-physical-test-template-v1.10.0.json` for the pending checks. Record the
actual PC/camera/browser, lighting, resolution, near/mid/far distances and the
release/model references before starting. The UI's performance probe counts
unique live body acquisition timestamps painted to the overlay and measures
capture-submission-to-canvas-paint latency; it does not measure sensor
exposure-to-photon latency.

Keep the camera examples frozen during evaluation. Save errors and interrupted
attempts with the original run. If examples or thresholds change, prepare a new
model and collect a new evaluation set. The standalone evaluation ledger stores
results separately and never turns a test attempt into a training example.

Recording suggestions are proposals only. Accepting one may fill the motion name
and focus the consent control; it cannot request a sensor, check consent, start
recording or save. Manual naming/recording remains available. Replay supports slow
skeleton playback and frame inspection without altering stored timing. Optional
camera-video capture and offline processing are later work, with separate consent,
retention and provenance; no video is recorded automatically in this milestone.

Shared contributions, group consent and token rewards remain outside this release.
Temporary participant references do not verify identity, motion labels remain
observation data, and the event preview grants no external action authority.
