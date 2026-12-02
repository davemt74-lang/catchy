# Recorded movement comparison v1

Pinch Canvas v1.12.0 adds a detector-independent, **jumping-jack-specific**
comparison of a reviewed reference and a separate attempt. A comparison is a
recorded observation. It cannot emit a live event, count live activity, grant
recording consent, identify a person, update training or call the VP3 endpoint.
The original hand v1 and body v2 contracts and the recognizer are unchanged.

## Workflow and evidence

1. Select an explicitly reviewed original `vp3.motion.sample.v2` reference.
2. Explicitly capture a new 2–15 second attempt, stop, replay and accept it.
   A host may also allow an explicitly imported attempt and must label it as
   imported. Imported metadata is not proof that the movement was freshly
   performed, or that it came from the claimed camera or person.
3. Compare selected complete cycles. Review phase timing, visible 2D joint
   measurements and tracking intervals. A reference and an attempt may belong
   to different temporary tracking episodes; neither reference verifies identity.
4. Save the comparison separately, or discard it. This never adds an evaluation
   attempt to the original training store. A recording suggestion is a proposal
   and cannot start a camera, check consent, begin recording or save.

Camera-origin and simulated-origin samples cannot be combined. Reusing the same
sample ID, or copying the same body landmarks and times under another ID, fails
with `reference-reused`. Changing the label, participant, capture date, mirror
flag or hand channels cannot disguise identical body evidence. This guard is
not a fraud detector or proof of a fresh physical attempt.

The engine uses the canonical **unmirrored camera-image pose33 coordinates**.
Image aspect corrects x distances. Anatomical labels stay in their pose33 slots.
Display mirroring does not change the engine's geometry. Reference and attempt
can have different aspect ratios, scale, position and display-mirror settings.
Hands remain intact in the original samples, but this milestone compares body
movement; it does not infer finger accuracy from the body model.

## Phase analysis

`analyzeComparisonSample(sample)` reuses the unchanged `bodyFeatures` and
`JumpingJackCounter`. The same thresholds require a visible, upright body,
closed baseline, both arms overhead with separated feet, and stable return
closed. Partial movement, open-on-entry, held poses and an interrupted cycle
cannot supply a completed comparison cycle.

The comparison is intentionally conservative: every invalid required body
observation interrupts a candidate cycle immediately. A pose interval over
250 ms or body evidence older than 250 ms is also an interruption. The original
body contract rejects gaps over 600 ms before comparison. A later complete,
clean cycle can still be selected; earlier quality intervals remain visible.
No stored landmarks or timestamps are altered.

Each accepted cycle has four **observed sample-time anchors**:

| Anchor | Meaning |
| --- | --- |
| `start_ms` | Last closed sample before the counter begins opening |
| `open_ms` | First observed fully open sample in that completed cycle |
| `return_ms` | Last observed fully open sample before the return |
| `end_ms` | Stable closed sample that completes the counter cycle |

The three intervals are `opening`, `open` and `returning`. They are thresholded
observations, not exact biomechanical onset or foot-contact measurements. The
end includes the existing closed-dwell requirement. Counts, phase timing and
camera accuracy require separate physical validation.

`comparisonTimeAt(report, progress)` assigns one third of the review slider to
each phase. It maps that phase position independently to the two original
time ranges. **Only the display timeline is aligned.** Recorded duration,
landmark times and video offset remain unchanged. Tempo differences are shown
in the timing table instead of being removed from the report. A playback host
must mark phase alignment and display each recording's original time.

`comparisonFrameAt(sample, time)` returns the latest original observation at or
before the requested time, or null outside the recording or beyond its freshness
bound. It does not generate in-between coordinates, select a future frame,
fill missing joints, or hold a pose through a tracking gap. The full input must
first pass the original v2 validator at the import/capture boundary. The helper
performs a bounded binary lookup for playback efficiency.

## Similarity and differences

The engine samples **17 observed positions per phase** using the phase mapping.
Each match uses the existing nine-dimensional normalized body-feature vector
and weights `[1,1,1,0.3,0.3,0.2,0.2,0.25,0.25]`. The value is one minus the mean
weighted RMS feature distance, clamped to `[0,1]`. Every phase receives equal
weight; shared boundary observations occur in each adjacent phase's grid.

This value is named **phase-aligned similarity**. It is uncalibrated, is not a
probability, and has no pass/fail or recognition threshold in this comparison
contract. High similarity is not proof of correct technique. An incomplete or
unusable movement receives **null**, not zero, and has no alignment or generated
joint-difference table.

Differences preserve `attempt - reference` signs:

- Phase and complete-cycle duration differences are original milliseconds.
- Wrist height is shoulder-y minus wrist-y, divided by torso length.
- Ankle separation is horizontal ankle distance divided by shoulder width.
- Elbow and knee values are 2D image-plane angles in degrees.
- Joint tables average the observed values over the aligned open phase.
- Arm timing is right-raised arrival time minus left-raised arrival time. A
  positive value means the right arm reached the existing raised threshold later.

These are camera-view-dependent observations. No metric diagnoses health,
measures forces, proves depth geometry or prescribes an exercise technique.
Occlusion and camera viewpoint must remain visible in the review.

## Pure API

```js
import {
  analyzeComparisonSample, compareMovements,
  comparisonTimeAt, comparisonFrameAt, createComparisonTimeline,
  validateComparisonReport, exportComparisonReport, importComparisonReport
} from './motion-comparison.js';

const report = compareMovements(reference, attempt, {
  referenceCycle: 0, attemptCycle: 0,
  comparisonId: crypto.randomUUID(),
  createdAt: new Date().toISOString()
});
const times = comparisonTimeAt(report, 0.5);
// times is null when no complete comparable pair exists.
const referenceFrame = times && comparisonFrameAt(reference, times.reference_ms);

// A render loop validates once and retains immutable numeric phase anchors:
const timeline = createComparisonTimeline(report);
const nextTimes = timeline.timeAt(0.6);
const progress = nextTimes && timeline.progressAt('attempt', nextTimes.attempt_ms);
```

Indices are zero-based and bounded. Missing cycles accept only the default zero
index and return `incomplete-motion` or `insufficient-evidence`. Invalid indices,
malformed samples, unsupported versions, mixed sources and reused reference
evidence throw explicit `MotionContractError` codes.

## Report contract

The contract is `pinch.motion.comparison.v1`; algorithm is
`pose33-jumping-jack-phase-compare-v1`. Exact top-level fields are:

```js
{
  contract, algorithm, comparison_id, created_at, kind: 'jumping-jacks',
  source: 'recorded-comparison', origin: 'camera', // or 'simulated'
  identity_verified: false, observation_only: true,
  reference, attempt, // analysis summaries, not the original sample objects
  selected: { reference_cycle: 0, attempt_cycle: 0 },
  status: 'compared', // or 'incomplete-motion' / 'insufficient-evidence'
  reason: null,
  similarity: { kind: 'phase-aligned-similarity', value, calibrated: false },
  alignment: [{ phase, reference_ms, attempt_ms }],
  differences: { timing, joints, arm_timing },
  suggestions: [{ side, label, reason, start_ms, end_ms }]
}
```

Each analysis contains its sample ID, label, original source, temporary
participant reference, aspect, mirror metadata, extractor metadata, duration,
frame count, complete cycles and quality diagnostics. `fingerprint` binds the
entire original sample. `evidence_fingerprint` binds original body landmarks and
times, topology, coordinate system and aspect; hand channels are omitted because
they are not compared. Both are deterministic FNV-1a64 reproducibility
fingerprints, **not cryptographic authenticity signatures**.

Quality contains valid/total observation counts, their ratio, explicit intervals
and the union of missing pose33 indices. Coverage is the fraction of valid
observations, not continuous temporal coverage. Sparse intervals can therefore
be present even with all retained observations visible. A selected complete
cycle never crosses a quality interval.

Recording suggestions name the first uncertain segment and missing joints on
each affected side. A clean selected cycle can coexist with a suggestion for a
different interrupted segment; the suggestion explicitly says the selected
cycle is usable. Suggestions do not turn that other segment into a scored pair.

Report validation checks exact fields, versions, finite values, coherent
original-time anchors, outcome, sources, intervals and difference arithmetic.
Standalone report validation cannot authenticate measurements without the
original samples. A bundle importer must recompute the report from its original
samples and compare the complete result before accepting it.

## Private comparison bundle

`motion-comparison-storage.js` provides the separate private comparison store and
`createComparisonBundle`, `validateComparisonBundle`, `exportComparisonBundle`
and `importComparisonBundle`. Its exact versioned bundle is:

```js
{
  contract: 'pinch.motion.comparison-bundle.v1',
  comparison_id,
  attempt_origin: 'live-capture', // 'imported' for camera imports; 'simulated' for practice
  reference, // exact original vp3.motion.sample.v2
  attempt,   // exact original vp3.motion.sample.v2
  report
}
```

`attempt_origin` records the host workflow; it is not proof of identity or a
signature of fresh capture. IDs, source, selection and timestamps bind the
report. Import recomputes the report with its exact selections, comparison ID
and creation time, rejecting altered metrics. Neither saving nor importing a
comparison updates the training examples. Explicit Save/restore, duplicate-ID
protection and deletion belong to the storage/session host.

The original sample schemas remain under `../motion-training-v2/`. Register that
schema and `comparison.schema.json` before resolving `bundle.schema.json`.
The JavaScript validators additionally enforce arithmetic and recomputation
constraints that the schemas cannot express. Standalone reports are bounded to
512 KiB, covering the bounded quality-interval lists without clipping evidence.

## Compatibility and physical limits

The portable engine has no detector-specific imports, camera ownership or API
client. Future VP3 conversion remains an adapter task. Do not send this format
to the existing hand-only v1 endpoint. Live observations, replay, comparison
and simulation remain separate sources.

Fixtures in this directory are explicitly simulated, produced from deterministic
landmarks. They prove shape, timing, source and replay behavior; they do not
establish physical camera accuracy, alignment or usable distance. Physical
acceptance must exercise real clips, known timing differences, mirrored and
unmirrored views, near/mid/far placement, occlusion and interrupted tracking.
