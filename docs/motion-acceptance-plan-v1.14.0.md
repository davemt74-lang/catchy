# Tracking/performance acceptance — v1.14.0

## Software gates

1. Distinct camera and detector observations; truthful unknown, stale, paused and simulated values.
2. Report copy/download reflects the actual operation and includes current runtime, model, settings and failure context.
3. Button geometry caches on stable layout and refreshes after real layout changes.
4. A moved, hidden, disabled, removed or covered button cannot activate from stale geometry.
5. Pointer-only motion does not repaint artwork; drawing, draft loss/recovery, transforms and undo still repaint.
6. Unchanged status and hover values do not cause repeated presentation writes.
7. Adaptive filtering improves jitter and motion response against the fixed-filter baseline on identical deterministic traces.
8. Loss, invalid timing, session/identity changes and changed aspect reset pointer history safely.
9. Raw landmark/gesture/training inputs, participant ambiguity rules and existing reusable modules remain intact.
10. The complete regression, release-asset, packaging and browser UI checks pass for the delivered revision.

A software pass is separate from physical-camera acceptance.

## Physical check on David’s camera

Compare the same scene, calibration, distance and lighting. Record report snapshots with Calibration/Layers closed and open. Check each hand stationary, deliberate fast travel, small buttons, swipe at 10%, hand crossing, occlusion, out-of-frame return, dim light, pause/resume and Stop. Save exact observed failures and diagnostic reports. Do not change calibration during a comparison. Camera FPS and processing metrics do not establish exposure-to-display latency.

Existing hand-training, body-training and movement-comparison physical acceptance remains pending from v1.13.0. This release does not upgrade those hardware claims.
