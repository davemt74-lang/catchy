# Pinch v1.12.1 acceptance

This canvas-only patch adds automatic selection on hover while Select is active and the selection is empty.

Verify mouse/pen hover, touch selection, either tracked hand, topmost visible hit, rotated geometry, selection latching, empty-canvas deselection followed by reselection, explicit click switching, UI occlusion, stale/missing hand rejection, and gesture ownership. Hover must not change geometry, undo history, drawing tools or active drag/resize/rotate/swipe/button actions. Check the actual versioned entry in a browser and run the project and archive gates.

Motion Lab and Compare movements retain the prior acceptance requirements and physical-camera pending checks in `motion-acceptance-plan-v1.12.0.md`. The reusable module remains the unchanged 2.2.0 release. This patch does not upgrade physical accuracy scores.
