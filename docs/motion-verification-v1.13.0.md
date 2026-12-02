# Pinch v1.13.0 — controls guide and personal hand training

## Outcome

The app now contains a searchable guide to all 24 hand controls and a separate personal hand-training studio. Each control states its gesture, context, action and Active / Feedback only / Planned status. Training profiles are manually selected local profiles, not authenticated accounts or verified identities.

The studio records 1–8 second hand-skeleton sequences after explicit consent. A full replay and a separate Save are required. It supports multiple examples, relabel/delete, profile backups, a frozen personal similarity model and separately recorded test attempts. No video is automatically saved. Simulation and camera examples/models/evaluation summaries stay separate. Existing body training and Compare movements remain available.

Personal templates provide practice feedback. They do not change production canvas gestures, swipe energy, button stickiness or calibration. Pinch plus three extended fingers with clockwise/counterclockwise activation remains Planned. Existing fist rotation remains feedback only.

## Deterministic verification

- **1,550 / 1,550 Node tests pass**, zero failures. This includes the existing drawing, selection, grip/drop, swipe priority/threshold, interruption, body, comparison and compatibility regressions plus the new hand studio checks.
- **14 / 14 packaging unit tests pass.**
- Source syntax and generated release/module/contract consistency gates pass.
- **174 protected baseline files checked:** 163 byte-identical; 10 differ only in versioned import references; 1 bootstrap differs only in the release version and references. No unexpected behavioral changes. The 20 immutable motion 2.2.0 files, 68 existing contract files and 28 vendor/model/runtime files are byte-identical.
- The new standalone module is `modules/pinch-hand-training/1.0.0/`, with source hashes, contracts and deterministic fixtures. Existing VP3 files and endpoints are unchanged.

See `results/v1.13.0/node-tests.txt`, `packaging-tests.txt`, `source-checks.txt` and `compatibility-hashes.json` for the recorded evidence. Initial full-suite failures were stale release-number assertions in three existing tests; expected current versions now derive from package metadata while legacy fixture semantics remain intact. The final complete suite passes.

## Browser verification

Actual controls were exercised in remote Chrome on the managed preview. The camera remained off on initial load. The guide rendered 24 controls; search, category/status filtering and training links worked.

Five distinct simulated swipe examples were reviewed and saved. A fresh simulated Swipe left attempt was accepted at 98/100 similarity, while an unrelated Open-hand attempt was rejected at 3/100. These are workflow demonstrations, not a physical-camera accuracy evaluation. Both attempts remained separate evaluation summaries; training stayed at five examples.

The five examples, prepared model and two evaluations survived reload. Relabeling one example and deleting another survived another reload and invalidated the model. A second profile stayed empty. Camera versus simulated source switching showed separate examples and evaluations. Leaving training during replay kept Save disabled, and Discard created no saved example. Export completed.

The guide and studio fit 360×800 and 1366×768 with no horizontal overflow or nested scrolling. Mobile checks also covered the canvas, body Motion Lab and Compare movements links. No application-origin browser errors were observed during the exercised flow. See `results/v1.13.0/browser-results.json` for individual observations and DOM measurements.

## Remaining acceptance

| Area | Status | Exact remaining evidence |
| --- | --- | --- |
| In-app catalog and navigation | Pass | 24 controls, real browser filters/links and automated checks. |
| Profile/source isolation | Pass | Store tests plus two browser profiles and camera/simulation switching. |
| Explicit bounded recording | Pass — software | Deterministic consent, 1–8 s, selected-channel and interruption tests. Physical capture reliability is listed separately. |
| Review and separate Save | Pass | Full replay gate, tab-away gate, five saves and discard tested in the browser. |
| Persistent examples and backups | Pending | Reload/relabel/delete, export and explicitly approved import/re-export pass; full browser process restart is still required. |
| Personal recognition accuracy | Pending | Core and simulated flow pass; collect frozen-training real-camera positive/negative attempts and report counts/errors. |
| Evaluation/source separation | Pass | Tests and browser attempts keep evaluations out of training and replay out of live actions. |
| Physical camera lifecycle | Pending | 17 deterministic lifecycle tests include 10 mocked-track cycles; actual camera start/stop, mirror and interruption checks remain. |
| Release packaging | Pass | Both committed candidate archives pass all seven integrity/extraction gates; final receipt accompanies delivery. |
| Low-light/distance performance | Pending | Test David's camera under representative light, distance and edge-of-frame conditions. |

The browser upload approval gate initially blocked import. After explicit user approval, a follow-up file-chooser import succeeded. Four examples were restored into a new profile with no recognizer or evaluation history; replay, source isolation, original-profile preservation and page reload passed. Comparing the original export to the restored re-export confirmed all164frames, landmarks, timestamps and every sample field unchanged except the intended new profile_id. See `results/v1.13.0/browser-import-followup.json`. The browser process was not restarted.

The hand-only studio reuses the existing hand tracker and does not verify participant identity or detect every person swap. Keep one performer in view and choose their profile manually. Stored source/session metadata prevents cross-session continuation; profile names are not identity evidence.

No complete 10/10 claim is made. The earlier body milestone remains 5 Pass / 5 Pending and Compare movements 9 Pass / 1 Pending; their physical acceptance is not upgraded by this hand work. Use `motion-physical-test-template-v1.13.0.json` and the acceptance guide for the outstanding checks.

## Delivery provenance

`BUILD-INFO.txt` inside the full installation identifies the exact committed application source. `FILES.sha256` identifies packaged bytes. The complete installation includes all runtime files, tracker models, current and reusable modules, contracts, fixtures, operating instructions and regression evidence. It needs no earlier release.

Both candidate archives passed CRC, exact committed contents, Unix file/directory modes, fresh extraction, overwrite of existing mode-0600 files, extraction with restrictive umask, and filename-versioned asset gates. See `results/v1.13.0/archive-candidate-verification.json`.
