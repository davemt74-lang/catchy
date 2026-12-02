# Personal jumping-jack recognizer v1

This module is the single recognition implementation used by the standalone
Pinch playground and intended for a later VP3 adapter. It has no camera, canvas,
DOM, network, account identity, or action execution dependency. It consumes the
detector-independent body contract; MediaPipe/Human conversion stays in adapters.

The first prepared motion kind is `jumping-jacks`. User labels may name personal
examples, but labelling another movement does not add an unimplemented exercise
classifier. Other examples can be recorded and reviewed for later recognizers.

## Files and versions

- `dist/motion-recognition.js`: `pinch.motion.recognizer.v1`, algorithm
  `pose33-jumping-jack-cycle-dtw-v2` (stricter overhead and bilateral timing gate).
- `dist/motion-fixtures.js`: explicitly synthetic regression/practice inputs.
- `dist/motion-contract.js`: validation for `vp3.motion.sample.v2` and the proposed
  `vp3.motion.observation.v2` event; legacy hand examples retain their v1 format.
- `tests/motion-recognition.test.mjs`: deterministic regression coverage.
- `scripts/verify-motion-recognition.mjs`: reproducible synthetic evaluation
  report. Its output must never be presented as webcam accuracy.

Release packaging supplies the source commit and cryptographic file hashes.
The model's `fnv1a64-*` content fingerprint is for reproducibility and detecting
accidental changes, not authentication, adversarial integrity, or identity.

## Training and evaluation boundary

```js
import {
  prepareRecognizer, recognizeAttempt, PersonalMotionSession,
  exportRecognizer, importRecognizer,
} from './motion-recognition.js';

// Read explicitly reviewed camera samples from the private store first.
const model = prepareRecognizer(savedSamples, {
  kind: 'jumping-jacks', threshold: 0.72, margin: 0.06,
});

// Freeze the model BEFORE collecting an evaluation attempt.
const result = recognizeAttempt(model, freshEvaluationSample);
// result.state: recognized | unknown | rejected
// result.scoreKind: similarity; calibratedProbability: false

// The live per-cycle path uses exactly the same structural counter and scorer.
const session = new PersonalMotionSession(model);
const update = session.update(portableCaptureFrame);
if (update.cycleResult?.accepted) {
  // The host can show an observation preview. No external action is sent here.
}
```

Training needs at least one distinct reviewed example with a full visible
closed–open–closed cycle; five examples are recommended for the milestone.
The host owns explicit consent, review and persistent Save. The recognizer
rejects samples with no complete cycle or an invalid required joint. It does not
silently convert evaluation attempts into training examples.

Models deeply freeze templates, labels, source, timing/geometry thresholds and
the exact training manifest. A model ID changes when any of those change. Each
manifest row records the sample ID and skeleton/timing fingerprint. Evaluation
refuses the same sample ID, and refuses the same skeleton sequence under a new
ID or label. The host must retain evaluation attempts separately, record their
model ID, and collect a new evaluation set after tuning. A relabelled or deleted
training example does not mutate an already prepared model; prepare again and
start a new evaluation to incorporate it.

The duplicate check detects exact skeleton/timing reuse. It cannot prove that a
deliberately edited or retimed copy was freshly performed. The host's separate
fresh-camera evaluation flow is the primary protection against evaluation leakage.

`exportRecognizer(model)` and `importRecognizer(json)` preserve the frozen model.
Unsupported versions and changed contents are rejected. They are local model
files, not a server training endpoint or a security signature.

## Coordinates and features

Body landmarks use anatomical pose33 indices in unmirrored normalized camera
image coordinates. The display mirror flag is presentation metadata. Geometry
multiplies x by `image_aspect` before computing distances, then normalizes by
torso length and shoulder width. Camera translation and uniform distance scaling
therefore do not change the intended motion features. Full frontal body tracking
is required for this first recognizer; side views and very small bodies are
rejected by quality checks.

Required visible joints are both shoulders, elbows, wrists, hips, knees and
ankles, plus at least two of the nose and left/right ear references. Every required point must be finite, inside the image, and have both
visibility and presence at least 0.55 by default. These model outputs are
tracking diagnostics, not calibrated joint-position accuracy.

The feature vector contains bilateral arm heights, ankle separation relative
to shoulder width, knee and elbow angles, and wrist distance from the shoulder.
Each complete cycle is resampled to 32 features and compared to frozen personal
cycles using bounded dynamic time warping. A small tempo term reduces similarity
when a new cycle's duration differs substantially from its example. The maximum
template similarity per label is used. Default acceptance requires similarity
at least 0.72 and, with several labels, a winner margin of at least 0.06.

**The score is a similarity in [0,1], not a calibrated probability.** A value of
0.9 does not mean 90% certainty or a 90% physical-camera accuracy rate. Similar
labels may result in `unknown` even with high individual similarities.

## Complete repetitions

| State | Required evidence | Next state |
| --- | --- | --- |
| Waiting for closed | Arms down, feet together, straight knees, upright torso; stable 120 ms | Ready |
| Ready | A fresh departure from the closed pose | Opening |
| Opening | Both wrists overhead and legs separated with extended elbows/knees; stable 100 ms | Closing |
| Closing | A fresh stable closed pose after the open pose | Complete one cycle, then Ready |

Default closed ankle separation is at most 0.95 shoulder widths; open separation
is at least 1.55. Raised wrists must be above their shoulders by 0.65 torso
lengths and above the observed head reference; down wrists below by 0.40.
Both arms must reach their raised gate within 250 ms of one another, and their
lowered gate within 250 ms on return. A late unilateral movement cancels the
cycle and requires a new closed baseline. Knees must be at least 145 degrees
and open elbows at least 125 degrees. A complete cycle lasts 650–5,000 ms. An
open phase held more than 2,500 ms times out.

An open pose on entry cannot arm a repetition. Standing still, a held pose,
arm-only motion, leg-only motion and partial jacks cannot complete the state
sequence. The geometric counter reports observed complete cycles. The
`PersonalMotionSession` count includes only cycles that also pass the personal
example similarity test.

The image-plane checks recognize the appearance of a complete jack. They do not
establish that both feet left the floor, assess exercise safety or form, or
replace physical-camera evaluation. Camera distance, clothing, occlusion, light,
body proportions and viewpoint remain practical validation variables.

## Interruption and participant handling

`JumpingJackCounter.update(frame, context)` accepts either a saved v2 frame plus
`{participantRef, source, imageAspect}`, or the portable
`pinch.motion.capture-frame.v1` boundary directly. Body acquisition and emission
timestamps remain distinct. Duplicate poses cannot refresh tracking freshness.

A gap greater than 600 ms, backwards clock, ambiguous ownership or explicit
interruption clears pending movement. After recovery, a fresh closed baseline
and complete cycle are required. A participant or source change also clears
the previous count. Temporary references identify a tracking episode, never a
verified person or account.

The host must call `session.interrupt(reason)` on focus loss, hidden page,
camera stop/restart and other lifecycle boundaries, including periods when no
new frames arrive. That preserves the current same-participant count while
cancelling unfinished motion. `session.reset(reason)` starts a new set at zero.
No internal timer or sensor is created by the pure module.

## Sources and replay

Live models accept camera training and camera evaluation only. Passing
`allowSimulated: true` to preparation creates a practice model that accepts only
simulated examples. It cannot be used to claim camera recognition. Mixed-source
training is rejected. Replay stays `source: replay`; replay cycles cannot be
accepted by a live model. Skeleton replay is for review, and is not an unseen
evaluation attempt.

No function dispatches DOM events or contacts VP3. The host may use the separate
event-contract builder for a local preview containing source, model ID, score,
motion label, timestamp and temporary participant reference. Labels remain
observation data; they grant no identity, authentication or instruction authority.

## Evidence and remaining evaluation

The previous algorithm's synthetic evaluation is **superseded**. An adversarial
review showed that its 0.12-torso raised-wrist threshold could count 70% and 80%
opening-amplitude fixtures with hands below head height. The new algorithm
requires the overhead evidence and bilateral timing described above. Existing
examples remain compatible, but old prepared models must be prepared again.

After freezing the new settings, the evaluation uses a distinct fixed seed
family: training 2101–2105, positives 2801–2820 and negatives 3201–3220.
Twenty fresh synthetic positives are accepted and zero of twenty synthetic
negatives are accepted. The negatives cover standing still, walking, waving,
squats and partial opening amplitudes 0.65, 0.70, 0.80 and 0.85. Fresh synthetic
counting seeds 9080–9082 produce 10/10/10. The structured report identifies the
new model ID, seed family and the superseded algorithm explicitly.

Separate adversarial regressions produce zero counts for 65%, 70%, 80% and 85%
opening amplitude; left- or right-arm delays of 300, 400, 600 or 900 ms; and a
late return of one arm. Small synthetic timing differences through 250 ms still
produce the expected complete cycles. Separate fixtures cover 30 seconds
still, ten partial cycles, a ten-second open hold, interrupts, participant
changes, mirroring, scales 0.6–1.0, model freezing, train/evaluation overlap and
20 replay passes with zero accepted live-source recognitions.

Those results demonstrate code behavior on specified inputs. They do not score
the user's physical-camera recognition or repetition criteria. The required
20 unseen camera positives, 20 camera negatives, three actual ten-jack sets,
representative distances and target-PC performance remain pending until run
with the frozen release on the designated device. Any threshold tuning requires
a new physical evaluation set.
