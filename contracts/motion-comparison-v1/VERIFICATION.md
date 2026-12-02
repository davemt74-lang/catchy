# Movement comparison v1 verification

This document covers the portable comparison engine and its contract fixtures.
The release's complete controller, view, storage, browser and archive results
are reported separately. These checks use deterministic landmarks and **do not
establish physical camera accuracy**.

## Deterministic coverage

`tests/motion-comparison.test.mjs` exercises:

- Exact observed start/open/return/end anchors and preservation of original
  fractional timestamps, metadata and samples.
- Independent phase mapping at different tempos, explicit unchanged dwell
  timing, immutable compiled timelines and inverse original-time lookups.
- Display mirror toggles, reflected coordinates, synthetic scale/translation
  and aspect-correct geometry.
- Multiple selectable cycles with bounded explicit selection errors.
- Standing, walking, waving, squats, partial jacks, held open poses and
  open-on-entry as incomplete comparisons without a fabricated score.
- Missing wrist/ankle/head references, low visibility/presence, out-of-frame
  points, sparse intervals and stale body timing. Every affected cycle is
  interrupted; later clean cycles retain the earlier quality diagnostics.
- Specific recording suggestions for incomplete or uncertain segments,
  including actual missing joint names when available.
- Floor-frame lookup without generated coordinates, future samples, hidden
  null joints or a stale held pose.
- Reused IDs and body evidence, changed hand metadata, source isolation,
  unverified temporary tracks and repeated review without live events.
- Arm-arrival direction and original timing, strict report validation,
  unsupported versions, malformed values and exact fixture recomputation.

The report score is an uncalibrated phase-aligned geometric similarity. No
threshold or test here converts it into a correctness or probability claim.
The original recognizer and recognition thresholds are unchanged.

## Structural schema checks

`comparison.schema.json` and `bundle.schema.json` are JSON Schema Draft 2020-12.
Both were checked with `jsonschema.Draft202012Validator`. All three comparison
fixtures and the full backup fixture passed structural validation with the
original `urn:vp3:motion:sample:v2` schema registered. JavaScript validation
additionally checks exact arithmetic, source binding and report recomputation.

## Synthetic fixtures

- `reference-body-v2.json`: deterministic reviewed-reference-shaped sample.
- `attempt-body-v2.json`: separate synthetic attempt with different timing,
  scale, horizontal position and a small arm-arrival delay.
- `comparison.json`: completed comparison of their first clean cycles.
- `comparison-bundle.json`: both exact samples and the bound comparison report.
- `incomplete-attempt-body-v2.json` / `incomplete-comparison.json`: partial
  movement, no complete cycle, no numeric score.
- `quality-attempt-body-v2.json` / `quality-comparison.json`: one lost wrist
  observation invalidates an early cycle; a later clean cycle compares, and
  the original missing interval and focused suggestion remain visible.

All source samples explicitly use `source: simulated`; all reports use
`source: recorded-comparison` with `origin: simulated`. No fixture is a person,
recorded camera measurement, verified identity or physical validation result.

## Pending physical evidence

On the target webcam, verify mirrored/unmirrored anatomical alignment, actual
phase anchors at normal and deliberately varied tempos, original-video timing,
near/mid/far placement and occlusion. Inspect left/right arm timing against the
recording. A missing segment must remain missing and a later clean cycle must
not repair the interrupted one. Record actual errors and observed offsets.

The current engine operates on original body v2 evidence. Optional reprocessed
video remains a separate review artifact and is not silently substituted into
comparison, frozen recognition or training.
