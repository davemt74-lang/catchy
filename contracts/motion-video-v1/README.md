# Optional recorded video and offline motion evidence v1

This contract extends the standalone Pinch playground with explicit, optional
video evidence. It does **not** change `vp3.motion.sample.v1`,
`vp3.motion.sample.v2`, the existing recognizer, VP3 endpoints, or vendored
Pinch v1.7.0 modules. The original v2 skeleton remains the training example.
Processed video is a separate review artifact. Saving it does not replace that
example or claim a newly trained model.

The current VP3 `/api/agent-motion-training-v1.php` accepts only the original
one-hand v1 format. None of the contracts here may be sent to that endpoint.
A later VP3 adapter must explicitly negotiate support and borrow its existing
Agent Eyes camera and detector queue. These modules make no external request.

## Explicit user actions and privacy

An agent may suggest recording, with a concrete reason, or the user may open
recording manually. A suggestion grants no camera or recording permission.
The user chooses video recording and presses Record. Audio is excluded. Stop
enters review; playback, processing, saving, video retention, and discarding are
separate actions. Processing remains local to the browser in this candidate.

The original skeleton, optional retained video, and optional processed evidence
are one private record. “Keep video” controls whether video bytes are retained
after Save; it is not inferred from recording consent. Declining retention or
using Delete video removes the Blob and the public attachment descriptor while
retaining the original skeleton and any explicitly saved analysis. The analysis
keeps its original video digest and clip reference as provenance. Deleting the
whole record removes both skeleton/evidence and video in one transaction.

Private means local to the browser profile and site origin. This is not encrypted
account storage, verified identity, cloud backup, shared training, or consent for
group capture. Clearing site data removes local evidence. Explicit export gives
the user an offline copy; nothing is uploaded automatically.

## Contract family

| Contract | Purpose |
| --- | --- |
| `pinch.motion.video-attachment.v1` | Bounded, consented media descriptor, exact SHA-256 and skeleton/media clock offset |
| `pinch.motion.video-analysis.v1` | Separately derived, sampled media-time body and hand observations with quality diagnostics |
| `pinch.motion.video-record.v1` | Original v2 sample plus nullable attachment and nullable processed analysis |
| `pinch.motion.video-bundle.v1` | Explicit portable record export with optional base64 video bytes |

All object fields are exact: unknown fields and unsupported versions fail with
explicit error codes. JSON schemas document structural requirements. The
reusable JavaScript validators additionally enforce finite values, frame order,
coverage, source binding, original sample compatibility, and Blob integrity.
Schema registries should register the original `urn:vp3:motion:sample:v2` schema
and all four video schemas by their `$id` values before resolving references.

### Original record

```js
{
  contract: 'pinch.motion.video-record.v1',
  record_id: originalSample.sample_id,
  sample: originalSample,
  clip: attachmentOrNull,
  analysis: processedAnalysisOrNull
}
```

`sample` passes the existing v2 validator without conversion, rounding or
timestamp rewriting. `record_id` is the same stable UUID as `sample.sample_id`.
Relabel is the sole explicit edit to the original sample's label; recording
coordinates, frames, capture metadata and sample ID remain unchanged.

### Video attachment

| Field | Required value / interpretation |
| --- | --- |
| `contract` | `pinch.motion.video-attachment.v1` |
| `clip_id`, `sample_id` | UUIDs for this clip and original example |
| `source` | `camera` or explicitly `simulated`, matching the original sample |
| `mime_type` | `video/webm` or `video/mp4`, optionally with declared codecs |
| `bytes`, `sha256` | 1–33,554,432 bytes and lowercase SHA-256 of exactly those bytes |
| `duration_ms` | 2,000–16,000 ms, including bounded recording start/stop overhead |
| `width`, `height` | Actual integer video dimensions, each 16–4,096; aspect 0.25–4 |
| `has_audio`, `consent` | Exactly `false`, `true` |
| `sample_offset_ms` | 0–1,000 ms from recorder start to the first retained skeleton frame |
| `sync_method` | `recorder-start-clock` |
| `captured_at` | ISO timestamp of the recorded-media start |

The original skeleton still lasts 2–15 seconds. A sample time maps to the video
timeline as `media_ms = sample_offset_ms + sample_t_ms`. The clip must cover the
sample with at most 250 ms of bounded recorder-tail tolerance. Recorder clock
alignment is approximate browser timing, not a sensor exposure timestamp or a
guarantee of subframe synchronization. A UI must not silently stretch skeleton
times to fit a shorter video. Playback rate changes neither stored timebase.

The attachment aspect must match the original sample. The complete blob is
SHA-256 verified before retention, export, import, processing and restored reads.
A digest validates bytes, not the truth of a motion label or a participant's
identity. Encoded-video decoding and duration coverage are checked separately by
the processing adapter.

### Processed analysis

The exact top-level fields are:

```js
{
  contract: 'pinch.motion.video-analysis.v1',
  analysis_id, sample_id, clip_id, video_sha256,
  source: 'recorded-video',
  origin_source: 'camera', // or explicitly 'simulated'
  topology: 'pose33',
  coordinates: 'camera_image_normalized',
  image_aspect, display_mirrored,
  extractor, created_at, media_duration_ms,
  frames, diagnostics
}
```

`extractor` records actual body backend `{name,version,model,adapter}` and optional
`hands` metadata with those same fields. It describes the offline extractor, not
the original live extractor. `media_duration_ms`, `clip_id` and `video_sha256`
bind the exact clip. `origin_source` preserves camera versus synthetic origin;
`source` is always `recorded-video`. Analysis is never relabeled as live evidence.
There is no agent action, identity claim or live event in this schema.

Each frame is exactly:

```js
{
  t_ms: 250,
  body: { t_ms: 250, landmarks: pose33Slots }, // or null
  hands: {
    left: { t_ms: 250, landmarks: hand21Slots, confidence: 0.9 }, // or null
    right: null
  },
  participant_count: 1 // 0 = absent; 2 = ambiguous/multiple
}
```

Frame times are original media milliseconds, strictly increasing within the clip.
They need not start at zero. Body and hand times match the decoded frame; they
are not the live inference receipt clock. Missing observations stay `null`,
including missing joints within fixed landmark slots. A zero/multiple-person
frame owns no body or hand landmarks. No “first person” is silently selected.

This implementation performs sampled decoding. When a presented decoded frame's
media timestamp is available, diagnostics report `media-time`; otherwise an
explicit seek-position fallback reports `seek-position`. Work speed and slow
playback do not rewrite those timestamps. The adapter samples at its declared
rate and reports original coverage. A materially shorter decoded clip or gap
over 600 ms becomes an ineligible coverage/tracking interval, not invented frames.

#### Geometry, anatomy and missing evidence

The 33 body slots and 21 slots per hand use the unchanged topology documented in
the [v2 body contract](../motion-training-v2/README.md). Coordinates remain
unmirrored normalized camera-image coordinates: x right, y down. Display
mirroring applies `1 - x` only when rendering and never swaps anatomical hand
channels. Detector conversion belongs in adapters.

Present landmarks are exactly `{x,y,z,visibility,presence}`. Finite x/y may remain
outside the image in [-4,4]; they are not clamped to claim visibility. Compatible
z is finite in [-100,100] or null. Body visibility and presence lie in [0,1].
The offline MediaPipe adapter preserves explicit presence when supplied; when
the pinned JavaScript result omits presence, it uses the **observed visibility**
as a conservative presence proxy. Missing visibility becomes zero. It never
supplies a constant confidence of one. This convention applies only to the new
offline adapter; original v2 samples are preserved without changing their
capture-era metadata or conversion.

Detailed hand visibility/presence may be null, with detector confidence kept
separately. The offline adapter conservatively associates hand wrists to the
unmirrored anatomical pose wrist slots 15 and 16. Ambiguous matches remain null.
This association is a tracking heuristic, not a face/account identity link.

#### Quality diagnostics

```js
{
  eligible: false,
  interrupted: false,
  reasons: ['body-missing'],
  quality_intervals: [
    { start_ms: 0, end_ms: 300, reason: 'body-missing', missing_joints: [] }
  ],
  frame_count: 60,
  sampled_hz: 20,
  timestamp_source: 'media-time', // or 'seek-position'
  sampled_not_all_frames: true
}
```

Codes are bounded lowercase strings; missing joints are unique pose33 indices.
Intervals preserve actual media-time regions. The validator never accepts an
eligible claim if interruption, ambiguous/missing participants, coverage gaps
over 600 ms, missing required body joints or insufficient head visibility are
present. Required joints are shoulders, elbows, wrists, hips, knees and ankles,
plus at least two of nose/left ear/right ear. Both visibility and presence must
reach 0.55 and coordinates must be in-image. At least five frames and start/end
coverage within 600 ms are required. Ineligible evidence remains reviewable and
exportable when explicitly marked; missing observations are not filled in.

“Eligible” is a tracking-quality condition for review. It is not a calibrated
recognition probability, proof of accurate anatomy, admission into a training
set, or a successful physical-camera evaluation. The current recognizer still
uses explicitly saved original examples. Offline analysis never silently trains
or retunes that recognizer.

## Atomic persistence and retries

`MotionVideoStore` uses a separate IndexedDB database,
`pinch-motion-video-v1`, with `records` and `media` object stores. Both are part
of each save/delete transaction. The record contains the original v2 sample and
optional analysis; the second store contains its retained Blob. A failed quota,
record write, media write or delete aborts the entire transaction. A success
receipt is issued only after transaction completion. There is no cross-database
partial-save path and no silent in-memory fallback.

Simulation uses `pinch-motion-video-practice-v1` with explicit
`allowSimulated:true`; camera and simulated samples cannot cross these stores.
The old skeleton-only `MotionStore` databases are untouched. The video store
holds at most 100 examples and 128 MiB total retained video, with 32 MiB per clip.
Evidence is bounded to 24 MiB per record. JSON bundles are bounded to 70 MiB.

```js
const store = new MotionVideoStore();
await store.save({ sample, clip, blob, analysis }, {
  reviewed: true,
  keepVideo: true
});
const summaries = await store.list();
const recordWithBlob = await store.get(sample.sample_id);
await store.relabel(sample.sample_id, 'Jumping jacks');
await store.saveAnalysis(sample.sample_id, reviewedAnalysis, { reviewed: true });
await store.deleteVideo(sample.sample_id);
await store.delete(sample.sample_id);
store.close();
```

Identical concurrent Save retries create one record. Different evidence under
the same sample ID fails explicitly. Retrying an old save cannot undo relabeling,
replace reviewed analysis or resurrect deleted video. A new processed analysis
needs explicit review and must bind the original clip ID, hash and duration. An
analysis UUID cannot be reused for changed evidence. Internal provenance keeps
that binding even after video deletion; it contains metadata, never retained
video bytes. Updating analysis does not increment the example count or mutate
the original skeleton.

`list()` returns only metadata: sample ID, label, source, duration, frame count,
temporary participant reference, media/analysis flags, stored bytes, analysis
eligibility and save/update times. `get()` verifies complete retained media
before reporting successful restoration.

## Portable export/import

`exportVideoRecord(record)` / `importVideoRecord(text)` round-trip JSON evidence
only. They preserve every landmark, number, timestamp and metadata field but do
not embed Blob bytes. A metadata-only record with an attachment descriptor is
not sufficient to retain or process a video; its actual matching Blob is needed.

`exportVideoBundle({...record,blob})` / `importVideoBundle(text)` explicitly include
video when retained. The bundle is exactly `{contract,record,media}`; media is
null or `{encoding:'base64',data}`. Imports enforce bounded base64, declared
bytes/type and the actual SHA-256 before returning a Blob. Importing returns a
review candidate; it never automatically saves, trains, produces a live event or
executes an action. With no retained video, the bundle remains useful for the
original skeleton and processed provenance.

## Fixtures and verification evidence

All fixtures here are explicitly **simulated**, not human recordings or
recognition-accuracy evidence. The small WebM displays a synthetic contract card;
its analysis contains no invented body or hands and is ineligible. The original
pose sample is a deterministic format fixture. Together they exercise exact
binding, media transport and absence handling, not physical synchronization or
camera quality. The additional eligible synthetic analysis fixture exists only
to exercise valid structural geometry and cannot be claimed as measured tracking.

`tests/motion-video-contract-store.test.mjs` verifies strict schema/versions,
finite coordinates, timing, source and clip binding, exact export/import, actual
digest checks, review/retention gates, concurrent retries, transactional rollback,
reopen, relabel/delete, reviewed reprocessing and unchanged v1/v2 compatibility.
Its rollback-capable multi-store IDB fixture tests transaction behavior. Real
browser persistence, actual encoded-media extraction and physical-camera accuracy
are separate release checks. Neither a synthetic fixture nor a mocked detector
earns a physical-camera acceptance point.
