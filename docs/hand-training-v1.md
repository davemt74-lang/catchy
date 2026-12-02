# Personal hand training: operation and reusable API

Pinch 1.13.0 adds **Hand controls & training** inside the app. The Controls tab lists active actions, detection-only feedback and planned controls. The My training tab stores each person's reviewed hand examples under a manually chosen local profile.

## Use the app

1. Open **Hand controls & training** from the canvas. Search or filter the guide. Choose a trainable movement to open its practice settings.
2. In **My training**, create or select your profile. Local profiles are not sign-ins and do not recognize your face or identify the performer. Another person using the same browser profile can choose these profiles too.
3. Choose **My camera** or **Simulated practice**. Click **Start camera** explicitly for live capture. Choose left, right or both hand channels. Keep one person in view and keep every selected hand fully visible.
4. Name the movement and grant recording consent. Press **Record example**, perform one movement, then **Stop recording**. A valid recording lasts 1–8 seconds. The recorder stops at eight seconds.
5. Replay the complete skeleton. Slow playback and scrubbing help review the movement. Then choose **Save example** or **Discard**. A separate Save is always required; interrupted/discarded takes save nothing.
6. Repeat, ideally collecting 3–5 varied examples per label and hand configuration. Saved examples can be replayed, relabeled or deleted. Profile management supports rename and deletion. Export provides a local JSON training backup; Import restores it into a new profile.
7. Choose **Prepare recognizer**. This freezes the current profile/source's reviewed examples and thresholds. Editing examples invalidates the saved active model and requires preparing again.
8. Select the expected movement before a **fresh attempt**, grant test consent, and record separately. The result shows the predicted label or unknown/rejected state and an uncalibrated similarity score. Only the evaluation summary persists; its skeleton is not added to training.

**Try without a camera** exercises the flow using clearly simulated landmarks. Simulation examples and models never mix with camera examples or live results. Replaying a saved example cannot operate the canvas. Body training and optional video review remain in the existing Motion Lab.

The live canvas still uses its tested gesture rules. Personal hand templates provide practice recognition; they do not automatically change pinch sensitivity, swipe energy, button capture or gesture mappings. Pinch + three extended fingers with rotation-threshold activation remains marked Planned until its shared swipe/rotation action routing is implemented and tested.

## What is recorded

Only the explicitly selected hand skeleton channels, original elapsed timestamps and capture metadata are retained. Depth is unavailable in this version and represented by null. No camera video or microphone audio is saved here. Display mirroring changes the view, while stored samples remain unmirrored normalized camera coordinates.

Tracking loss over 600 ms, camera restart, profile/source/display changes, hidden pages or focus loss interrupt an unfinished capture. Keep-camera-between-tabs can preserve the camera connection, but it never preserves an unfinished training transaction. The user must start a new recording after returning. Hand labels are tracker channel labels, not verified participant identity.

## Reusable module

Import the exact versioned package from `dist/modules/pinch-hand-training/1.0.0/index.js`. The package contains the same canonical engine used by the page. `SOURCE.json` includes SHA-256 hashes and source provenance. The package has no DOM, camera, network or application action dependencies; its optional storage class needs browser IndexedDB.

```js
import {
  HandTrainingRecorder, PersonalHandStore,
  prepareHandRecognizer, classifyHandAttempt,
  validateHandSample, validateHandRecognizer,
} from './modules/pinch-hand-training/1.0.0/index.js';

const store = new PersonalHandStore();
const profile = await store.createProfile('My profile');

// recorder.begin(...) requires explicit consent plus camera/session metadata.
// recorder.observe(...) consumes fresh existing-HandTracker observations.
// recorder.finish(...) returns a review candidate; it does not save it.
const recorder = new HandTrainingRecorder();

// After the host's complete replay and a separate explicit Save:
await store.saveSample(profile.profile_id, reviewedSample, { reviewed: true });
const summaries = await store.listSamples(profile.profile_id, { source: 'camera' });
const samples = await Promise.all(summaries.map(row =>
  store.getSample(profile.profile_id, row.sample_id)));
const model = prepareHandRecognizer(samples, { profileId: profile.profile_id });
await store.saveModel(profile.profile_id, model);

// A freshAttempt is a separately captured sample, never a training replay.
const result = classifyHandAttempt(model, freshAttempt);
await store.saveEvaluation(profile.profile_id, {
  ...result, origin: 'live-capture', expectedLabel: 'My pinch',
});
```

The snippet assumes the host has already captured/reviewed `reviewedSample` and independently recorded `freshAttempt`; it does not silently request sensors or consent. A camera acquisition source alone does not prove freshness. Supply `origin: live-capture` only when the host actually recorded the attempt after freezing the model. Otherwise the storage default is `unverified`; simulated evaluation defaults to `simulated`.

### Main API

| API | Result and responsibility |
| --- | --- |
| `HandTrainingRecorder.begin(options)` | Requires profile, label/control, selected hand(s), consent, camera/simulation source, extractor, image aspect, mirror preference, session reference and monotonic start time. |
| `observe(frame)`, `tick(now)` | Collect observed selected channels; enforce timing, geometry/session/source boundaries and the upper duration bound. |
| `finish(now)`, `packet()` | Produce a validated in-memory sample for review; no persistent write. |
| `interrupt(reason)`, `discard()` | Invalidate or remove unfinished recording without saving. |
| `validateHandSample(sample)` | Strictly validate and clone the exact v1 hand sample. |
| `prepareHandRecognizer(samples, {profileId, threshold, margin})` | Freeze one profile/source/extractor into a model. Defaults are 0.78 similarity and 0.06 separation from the next label. |
| `classifyHandAttempt(model, attempt)` | Return accepted/unknown state, similarity, runner-up and diagnostics. Reject reused training evidence, mixed profiles/sources/extractors. |
| `validateHandRecognizer(model)` | Validate and clone a versioned frozen model. |
| `PersonalHandStore` | Local profiles, reviewed samples, model snapshots and separate evaluation summaries. Save retries are idempotent. |
| `exportProfile(id)`, `importProfile(bundle)` | Back up reviewed examples and restore them into a new profile. Imported examples retain capture provenance; no live evaluations are created. |

Recognizer similarities compare hand shape and movement to this profile's examples. They are not calibrated probabilities or a guarantee of gesture performance in low light. Thresholds must remain frozen during an evaluation set. Changing training or thresholds requires fresh evaluation attempts. Keep counts/errors from real camera attempts distinct from deterministic simulation results.

## Storage and recovery

The dedicated database is `pinch-hand-training-v1`. A profile supports up to 100 examples and 200 evaluation summaries; the browser supports up to 20 local profiles. Export/import is bounded to 16 MiB of JSON text. Storage failures are visible; the app must not report persistent Save success when IndexedDB is unavailable. Deleting a profile atomically deletes its examples, model and evaluation summaries; deleting one profile leaves others intact.

Profile exports include reviewed examples, not camera video, active models or evaluation history. Import restores raw landmarks/timing, gives the restored profile a new ID, retains sample IDs within that scope and marks stored summaries imported. Prepare the recognizer again after import. Browser-local data can be removed by clearing site data; keep an exported training backup when needed.

## Future VP3 integration

The new `pinch.hand-training.sample.v1`, `pinch.hand-training.recognizer.v1` and `pinch.hand-training.profile.v1` formats are standalone candidates. Do not post them to the existing VP3 v1 hand-only endpoint. Preserve old `vp3.motion.sample.v1` recordings and body `vp3.motion.sample.v2` examples unchanged. A future account-aware host should map manually selected profiles to authenticated accounts explicitly, own camera lifecycle and provide a tested detector adapter. The current Human 3.3.6 integration is not modified by this package.

Read `contracts/hand-training-v1/README.md` for exact fields, topology, timing and source rules, and `docs/hand-controls-v1.md` for current gesture behavior. Real webcam tracking, low-light reliability and recognition accuracy remain separate acceptance checks on the user's hardware.
