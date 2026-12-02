# Standalone body motion connection candidate v2

This is the **Pinch standalone candidate**, prepared for a later VP3 integration.
The current VP3 `/api/agent-motion-training-v1.php` accepts only the original
`vp3.motion.sample.v1` hand21 format. **Do not POST a v2 body example to that
endpoint.** This build contains no such request and changes no VP3 endpoint or
vendored Pinch v1.7.0 module.

The merged v1 connection at commit
`fb927b1102ad2e1c2d1934cf8eac3a74032d6144` was read before this format was designed.
Its exact README is retained in `VP3-V1-CONTRACT-REFERENCE.md`; `SOURCE.json`
records the upstream blob and local reference hash. The old format remains
readable without migrating, rounding or interpreting its single hand as a body.

## Reusable implementation

All modules are standard browser/Node ESM without a canvas dependency:

| Module | Responsibility |
| --- | --- |
| `motion-contract.js` | Strict sample/event validation, exact JSON import/export, v1 read compatibility |
| `motion-recorder.js` | Explicit capture transaction, review boundary, separate replay source |
| `motion-storage.js` | Private browser-profile IndexedDB examples, safe retries, relabel and deletion |
| `motion-adapter.js` | Existing Pinch observation conversion into the shared coordinate convention |
| `motion-recognition.js` | Frozen example model, temporal similarity and rejection, complete-cycle counting |
| `motion-camera.js` | Pinch camera/extractor ownership and runtime adapter; host-specific |

Detector conversion belongs in adapters. A future Human 3.3.6 adapter must map
named joints into the documented slots, leave unavailable landmarks `null`, and
report its actual versions. It must not relabel a native detector array as pose33
or fabricate missing joints. `unsupportedHumanBodyAdapter()` explicitly rejects
use until that conversion is implemented and tested. VP3 should borrow its own
Agent Eyes camera and serialized detector queue; importing recognition does not
create another camera owner.

## Body example: `vp3.motion.sample.v2`

The exact required top-level fields are:

| Field | Meaning |
| --- | --- |
| `contract` | `vp3.motion.sample.v2` |
| `sample_id` | Stable UUID; retrying identical content creates no duplicate |
| `label` | User-confirmed, 1–80 printable characters; observation data only |
| `source` | `camera` or `simulated`; never `replay` |
| `topology` | `pose33` |
| `coordinates` | `camera_image_normalized` |
| `image_aspect` | Actual capture width / height, in [0.25,4] |
| `display_mirrored` | Display setting at capture; does not change stored coordinates |
| `extractor` | `{name,version,model,adapter}` for the body; optional `hands` object with those same four fields for the actual hand backend |
| `participant_ref` | Temporary capture track reference, not a person/account/face identity |
| `captured_at` | ISO wall-clock time of the first retained body capture |
| `consent` | Explicit `true` supplied when Record is pressed |
| `frames` | Bounded sequence described below |

Unknown fields, unsupported versions and unsupported topology are rejected.
Camera pixels, video, audio, face embeddings, verified identity, execution
instructions and sharing/reward settings are not part of this schema.

### Coordinates and topology

Image x increases to the camera image's right, y increases downward, with the
upper-left at (0,0) and lower-right at (1,1). Stored image coordinates are always
**unmirrored**. Display mirroring applies `x = 1 - x` once at rendering time;
anatomical landmark names and the `left`/`right` hand channels never swap.
Visibility requires both the extractor evidence and an in-image coordinate.
Offscreen coordinates remain outside [0,1]; the validator bounds finite x/y to
[-4,4] but does not clamp an unseen joint onto an image edge.

A present landmark is exactly `{x,y,z,visibility,presence}`. A missing landmark
is `null`, preserving its slot. Body visibility and presence lie in [0,1]. When
the body extractor lacks visibility, the adapter supplies 0, not an invented
visible joint. Missing optional presence uses the pinned MediaPipe convention
of 1. Body z is the MediaPipe-style hip-relative image-depth estimate, scaled
approximately like image x; a smaller value is closer to the camera. It is not
measured distance or a world-space position. An adapter that cannot provide that
depth convention must supply `null`. The contract permits finite z in [-100,100].
This release's detailed hand adapter supplies `z`, `visibility` and `presence`
as `null` when the underlying hand channel does not expose compatible values;
it preserves a separate channel-level `confidence` in [0,1].

The 33 fixed body slots are MediaPipe anatomical names:

| Slots | Names in order |
| --- | --- |
| 0–10 | nose; left eye inner, eye, outer; right eye inner, eye, outer; left ear; right ear; mouth left; mouth right |
| 11–16 | left/right shoulder; left/right elbow; left/right wrist |
| 17–22 | left/right pinky; left/right index; left/right thumb |
| 23–28 | left/right hip; left/right knee; left/right ankle |
| 29–32 | left/right heel; left/right foot index |

Each detailed hand uses 21 fixed slots: wrist 0; thumb CMC/MCP/IP/tip 1–4;
index MCP/PIP/DIP/tip 5–8; middle 9–12; ring 13–16; pinky 17–20. Association to
left/right is anatomical, using visible body wrists and conservative geometric
matching in the Pinch adapter. Ambiguous, tied or distant hand matches remain
absent. This heuristic requires physical-camera validation; it does not prove
that an arbitrary hand belongs to a recognized face.

### Frames and timestamps

```json
{
  "t_ms": 100,
  "body": { "t_ms": 100, "landmarks": ["33 landmark objects or null slots"] },
  "hands": {
    "left": { "t_ms": 112, "landmarks": ["21 landmark objects or null slots"], "confidence": 0.94 },
    "right": null
  }
}
```

The snippet illustrates structure; its explanatory strings are not valid
landmark values. `fixtures/body-v2.json` is a complete valid synthetic example.

The monotonic origin is the first retained body capture. Frame t_ms starts at
zero, increases strictly, and has no gap over 600 ms. Body capture timestamps
are independently explicit and strictly increasing. Current Pinch recordings
emit one frame per new body result, so frame and body t_ms match. A hand's t_ms
uses the same monotonic origin; because inference is asynchronous, it can be up
to 600 ms earlier or later than that frame's body. A negative hand timestamp at
the first body frame explicitly represents a recent pre-existing hand result.
Hand timestamps are never manufactured to imply synchronized inference.

Body sequence duration must be 2–15 seconds inclusive, with 5–901 frames and a
12 MiB serialized limit. This is a validation ceiling, not a requested sensor
frequency. Capture stops at 15 seconds from explicit Record; the final retained
frame may be slightly earlier. Receipt time and actual body capture time remain
separate in the internal adapter frame. A replay uses recorded deltas under a
new replay clock and cannot become a live camera observation.

## Capture, review and persistence

`MotionRecorder.begin()` requires explicit consent, label, source, camera
session, temporary participant reference, aspect, mirror setting and extractor
metadata. The active recorder requires exactly one participant and visible
shoulders, elbows, wrists, hips, knees and ankles. Missing evidence is never
replaced with the previous pose. A tracking gap **over 600 ms** invalidates all
unfinished frames. Multiple people, a new participant reference, camera restart,
source change, geometry/mirroring change, changed extractor, hidden page, focus
loss or withdrawn consent invalidate capture. Camera lifecycle events are fed
into `interrupt(reason)` by the host; `tick(now)` catches a gap even when no
new detector callback arrives.

`finish()` returns a reviewable sample only after the bounds and timing checks
pass. It also checks freshness, so a late Stop cannot rescue a lost recording.
`packet()` returns a detached copy only in review state. Replay, accept/Save and
Discard are separate UI actions. `discard()` removes the pending example without
writing anything. Automatic upper-limit stopping enters review; it does not save.

`MotionStore.save(sample,{reviewed:true})` is the sole persistence boundary.
Examples are private to this browser profile and origin, in IndexedDB, following
Pinch's existing local storage approach. This is not encryption, an account-bound
server inbox, or a cloud backup. Unavailable/blocked/quota storage fails explicitly
instead of claiming a session-only example was saved. Clearing site data or a
private browsing session can remove local examples; use explicit Export to retain
an offline copy. No camera video is automatically recorded or uploaded.

The default database accepts camera examples only. Simulated practice uses a
different database and an explicitly allowed practice model. `save` retries with
the same UUID and identical evidence return the existing receipt. Conflicting
content under that UUID is rejected. `relabel` is a separate update, preserving
the original capture evidence and its retry receipt. Deletion and relabeling are
transactional. The store holds up to 100 examples and keeps full landmarks out
of list summaries. Evaluation attempts are not added to the example store.

## Recognition observation: `vp3.motion.observation.v2`

```json
{
  "contract": "vp3.motion.observation.v2",
  "event_id": "33333333-3333-4333-8333-333333333333",
  "observed_at": "2026-11-30T12:00:03.000Z",
  "motion": { "label": "Jumping jacks" },
  "score": { "kind": "similarity", "value": 0.91, "calibrated": false },
  "source": "camera",
  "participant_ref": "track-temporary-reference",
  "identity_verified": false,
  "observation_only": true,
  "model_id": "model-frozen-example-set"
}
```

`source` is exactly `camera`, `replay` or `simulated`. The UI calls `camera`
**Live**. This candidate displays the proposed event locally. It does not send
an event or sample to VP3 and does not execute an external action. Every accepted
recognition gets a unique event reference. A `participant_ref` expires with
tracking ownership and does not authenticate the user. A label remains quoted
observation data even if its text resembles an instruction. The similarity value
is a distance-derived match score, not a calibrated probability or a guarantee
of activity. Model, score threshold, training IDs and fingerprint must be frozen
before a separately collected evaluation set is assessed.

Twenty replays are tested to produce zero camera-source frames. Replay callbacks
carry `source: replay` and `participant_ref: replay-<sample UUID>`. Resetting or
reacquiring a participant discards a pending repetition; a fresh complete cycle
is required. The recognizer/counter owns this temporal rule independently of the
rendered canvas.

## Compatibility and verification

`validateMotionSample` handles v2 only and throws `MotionContractError` with a
code for unsupported versions or malformed data. `importMotionSample` explicitly
dispatches original v1 hand files to `validateLegacyHandSample`; no format is
silently rewritten. `exportMotionSample` validates first and preserves every
number and metadata field. JSON schemas accompany the contract, while the module
also enforces cross-frame timing and duration constraints that JSON Schema alone
does not express.

`tests/motion-contract-capture.test.mjs` covers exact round trips, malformed
fields, old hand fixtures, consent/review gates, interruptions, 2–15 second bounds,
20 replay iterations, five distinct records across reopened stores, persistent
relabel/delete, 20 concurrent safe Save retries, storage failures and source
isolation. Its IndexedDB fixture tests transaction semantics; real browser restart
persistence and physical camera quality must be reported separately. The fixture
files are synthetic contract evidence, not recordings of a human participant.

Shared examples, group consent, cross-person attribution and token rewards remain
outside this single-person candidate.

## Later offline video processing

An opt-in video workflow is a later adapter, separate from this skeleton-only
milestone. Slower video playback or inference must preserve original media
capture timestamps for motion timing, rather than making a slow replay look like
a slower real movement. Imported video, recorded replay, synthetic input and
live camera evidence will require distinct provenance and explicit retention
controls. Changing skeleton replay speed or scrubbing the current preview does
not rewrite the saved sample's timestamps or make it live evidence.
