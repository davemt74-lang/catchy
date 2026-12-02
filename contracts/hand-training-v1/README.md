# Personal hand training contract v1

Status: standalone Pinch candidate, first shipped with Pinch 1.13.0 and reusable module `@pinch/hand-training` 1.0.0. It is **not accepted by VP3's current hand endpoint**. The existing `vp3.motion.sample.v1` recordings, imported Pinch v1.7.0 recognizers, `vp3.motion.sample.v2` body candidate and immutable `pinch-motion` modules remain unchanged.

## Sample envelope

`pinch.hand-training.sample.v1` is a strict JSON object with exactly these fields. Unsupported versions, missing fields and extra fields are rejected explicitly rather than repaired.

| Field | Meaning |
| --- | --- |
| `contract` | Exact string `pinch.hand-training.sample.v1`. |
| `sample_id` | Stable recording reference; reviewed Save retries use this ID idempotently. |
| `profile_id` | Manually selected local profile. It is not an authenticated account, biometric identifier or proof of who performed the motion. |
| `label` | User-entered motion name, 1–80 trimmed printable characters. This is observation/training data, never an executable instruction. |
| `control_id` | Catalog reference or a custom hand-movement reference. Context-dependent canvas actions still require the normal action router. |
| `hand` | `left`, `right` or `both`; only the selected channels may contain landmarks. |
| `source` | `camera` or `simulated`. A camera origin records acquisition provenance, not recognition accuracy or verified participant identity. |
| `topology` | `hand21`. |
| `coordinates` | `camera_image_normalized`: unmirrored camera x/y, origin at image top left, x rightwards, y downwards. |
| `image_aspect` | Source image width / height, between 0.25 and 4. Used to correct independently normalized x/y geometry. |
| `display_mirrored` | Boolean display preference at capture. It does not change stored camera coordinates. |
| `extractor` | Exact `{name,version,model,adapter}` strings. The engine refuses mixed extractor/adapter versions within one recognizer or evaluation. |
| `session_ref` | Temporary capture-session reference. It is not an identity credential. |
| `captured_at` | UTC ISO capture timestamp. Relative frame timing is stored separately. |
| `consent` | Must be `true`; the host obtains explicit recording consent before beginning. |
| `frames` | Bounded original skeleton sequence described below. |

Identifiers use letters, digits, `_`, `.`, `:`, `-`, start with a letter/digit and contain at most 128 characters. Extractor strings contain at most 160 printable characters. There is no video or audio field.

### Timing, channels and landmarks

Each frame is exactly `{t_ms,hands:{left,right}}`. `t_ms` is an observed monotonic elapsed timestamp in milliseconds. The first is zero, subsequent values strictly increase, the duration is 1,000–8,000 ms, the maximum consecutive gap is 600 ms, and there are 3–600 frames. Missing, stale or out-of-order evidence is not interpolated into the recording.

Each selected hand is `{landmarks,handedness_score}`. Unselected hands are explicitly `null`. `landmarks` contains exactly 21 `{x,y,z}` points: x and y must be finite in `[0,1]`, and z must be `null`. This release intentionally omits incompatible detector depth units. A missing or off-frame required point prevents that frame from being captured. A gap longer than 600 ms invalidates the unfinished example.

`handedness_score` is the detector category score in `[0,1]`, or `null` when unavailable. It must not be interpreted as per-landmark visibility, confidence in every finger, anatomical verification or identity. The channels follow the current hand tracker's stable left/right labels. They have no body-wrist association guarantee. Full-body Motion Lab uses its own separate anatomical association adapter.

The existing Pinch HandTracker emits mirrored coordinates. `HandTrainingRecorder` reverses x **once** when converting its incoming observations to this canonical format. A future Human 3.3.6 adapter must document and test its own input orientation and handedness before using this module. Do not feed already canonical unmirrored points into that existing-tracker adapter without conversion.

### hand21 topology

| Landmark indices | Meaning |
| --- | --- |
| 0 | Wrist |
| 1, 2, 3, 4 | Thumb carpometacarpal, metacarpophalangeal, interphalangeal, tip |
| 5, 6, 7, 8 | Index MCP, PIP, DIP, tip |
| 9, 10, 11, 12 | Middle MCP, PIP, DIP, tip |
| 13, 14, 15, 16 | Ring MCP, PIP, DIP, tip |
| 17, 18, 19, 20 | Little finger MCP, PIP, DIP, tip |

## Recording and review boundary

The host starts no camera on page load. A selected profile and explicit consent precede Record. Stop or the eight-second limit produces an in-memory review candidate; Save is a separate explicit operation after complete replay. Discarded or interrupted recordings create no persistent example. A host must interrupt unfinished recording for focus loss, a hidden page, camera restart, profile/source/mirror changes, session replacement or ambiguous participant ownership it detects.

This hand-only page cannot verify which person owns the visible hands. Use one person and select the profile manually. Automatic face enrollment/account identity and multi-person ownership require a future host integration. The recorder honors an explicit ambiguous-participant flag supplied by a host; it does not fabricate a participant detector.

Replayed skeletons have replay provenance in the UI and must never be routed back through live camera actions, training capture or fresh evaluation. The recognition core itself has no action router and no network access.

## Frozen recognizer and similarity result

`pinch.hand-training.recognizer.v1` stores its model ID, profile/source, creation time, extractor, frozen thresholds, sorted labels and reviewed templates. One recognizer accepts one profile, one source and one extractor version. Defaults are minimum similarity 0.78 and a 0.06 lead over the second-best label. These are candidate thresholds, not physically calibrated performance guarantees.

The `hand-local-shape-path-roll-dtw-v1` feature extractor uses normalized hand shape, thumb-to-finger gaps, observed palm travel, net image-plane roll and scale change. It creates 32 derived feature frames and aligns bounded sequences. These derived resampled features do not alter original landmarks or timestamps. Left/right/both channel combinations remain distinct. Camera depth, true 3D forearm twist and body motion are outside this format.

`classifyHandAttempt` returns accepted/unknown state, the accepted label or null, similarity, optional runner-up, rejection reason, profile, model, attempt reference and source. `scoreKind` is `similarity`; `calibrated` is `false`. A high score is not a probability. Below-threshold, ambiguous, untrained-channel or unusable-geometry attempts return an unknown/rejected result. Training IDs and exact recorded geometry cannot be replayed as fresh evaluation evidence. Deterministic geometry fingerprints are reuse checks, not cryptographic identity claims.

Preparing a recognizer freezes the example set. Adding, relabeling or deleting a reviewed example invalidates that profile/source's saved active model. Prior evaluation summaries retain their original model reference and are not silently recomputed. An evaluation must use a separate recording; its skeleton never becomes a training example through Save evaluation. Scores cannot trigger canvas or external actions.

## Private local persistence and backups

`PersonalHandStore` uses the separate IndexedDB database `pinch-hand-training-v1` with `profiles`, `samples`, `models` and `evaluations` stores. Profile scoping and camera/simulation separation are enforced in the storage API. This is browser-local organization, **not a security boundary between people sharing one browser profile**. No server upload, account lookup or video retention occurs. Missing/quota-blocked storage reports a failure, not a memory-only saved success.

`pinch.hand-training.profile.v1` contains `contract`, `exported_at`, profile metadata and reviewed `samples`. Export preserves original sample landmarks, timestamps and capture metadata. Import creates a new local profile and changes only each sample's local `profile_id`; sample IDs remain stable within the new scope. Imported rows are labeled `origin: imported` in storage summaries. Models must be prepared again. Backups do not manufacture live evaluation records. This profile format is also unsupported by the VP3 v1 endpoint.

## Fixtures and checks

- `fixtures/simulated-hand-example.json`: deterministic right-hand pinch sample.
- `fixtures/simulated-two-hand-example.json`: deterministic two-channel grip sample.
- `fixtures/profile-backup.json`: reviewed synthetic examples in a profile backup.
- `fixtures/rejected-repeated-timestamp.json`: deliberately invalid duplicate elapsed timestamp.

All fixture landmarks are generated and marked simulated. They exercise contracts and replay; they are not physical-camera evidence. The module's `SOURCE.json` hashes the runtime inputs and package files. Existing VP3 hand v1/body v2 validation and their fixtures remain unchanged.
