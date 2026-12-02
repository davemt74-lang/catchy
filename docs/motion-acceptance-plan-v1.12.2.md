# Pinch v1.12.2 acceptance

This patch addresses screen-edge pointer loss, fast single-hand channel switching, partial-button clipping and low-light diagnostics. It preserves gesture ownership and the previous calibration values while adding a 12% comfortable-reach default and opt-in brightness assist.

## Automated and browser gates

- Map valid camera pointers and grip centers to the full viewport in portrait/landscape, with body mirror off, cover and contain. Preserve raw landmarks, wrist swipe distances and recorded coordinates.
- Keep a fast correctly labeled sole hand in its channel; tolerate brief label wobble, clear an expired or replaced channel, and retain null for missing detections.
- Measure luminance at most twice per second. Assist is off by default, capped at 1.6×, applies to detector input only, and fails back to the original frame when unavailable. Preserve 0.6 detector thresholds.
- A paused cursor contains no click, pinch, target, sticky or hold state; expires within 180 ms from the last observation; resets on stop, hidden page, mapping change, viewport resize and participant block.
- Target only visible, exposed portions of controls; reject hidden, disabled, covered or scrolled-out buttons.
- Preserve drawing, selection, 20 grip/drop operations, 20 below-threshold and 20 valid swipe operations, swipe-versus-hold priority, hover selection, camera lifecycle, Motion Lab and comparison checks.
- Verify the versioned entry, settings persistence, reachable footer/Layer controls and cursor labels in the browser. Run all source, generated-file and archive gates.

## Physical checks — Pending

On David’s designated PC, test both hands at near, mid and far camera distances, under normal and night lighting, with assist off/on. Repeatedly reach and pinch Layers/footer controls with mirror disabled, cover and contain; keep the full fingers and wrist visible. Check gestures, dropped frames, lost tracking, reacquisition and unintended actions. Record hardware/browser/camera/tracker versions and the conditions. Measure actual latency and update rate rather than inferring them from deterministic tests.

Motion Lab and Compare movements retain the original acceptance and pending physical checks in motion-acceptance-plan-v1.12.0.md. The reusable 2.2.0 module, contracts and VP3 endpoint remain unchanged. Simulated inputs do not establish physical recognition accuracy.
