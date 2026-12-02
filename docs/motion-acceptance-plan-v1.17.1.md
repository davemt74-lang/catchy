# Pinch Canvas v1.17.1 acceptance

- Open both pinches, bring them together, pull apart, and open both to place Line, Circle, or Square.
- The first hand may close before the second. Joining a stationary unclaimed pinch must start drawing rather than swipe/menu control.
- Holding touching pinches for longer than three seconds must not open either hand menu, including on blank Select canvas.
- Opening just one drawing endpoint anchors it; opening both places one item. A release over a button must not also click it.
- A fast pull-apart during pinch confirmation retains real observed together contact. Loss, reopening, cancellation, or another owner clears that contact.
- Single-hand menu holds, button clicks, claimed swipes, object grabs and selected-item transforms retain their existing behavior.
- Thumb/index/middle grip tolerates brief valid closing-boundary jitter without counting it as contact. Actual loss, fists, cropped or unclear fingers cannot acquire an item.
- Grip anchor smoothing honors Calibration, including Off, and resets after loss. Opening cannot drag an object toward separated fingers.
- Thumb, index and middle have visible tracking rings and connections in Mirror view and camera preview. Unknown evidence never looks like a confirmed grip.
- Fullscreen Vision Lab workspaces and the shared logo dropdown remain available at the new release URLs.

Repeat drawing, joining, held-menu suppression and grab/drag/drop with the actual camera before recording physical acceptance. VP3 navigation integration remains deferred.

## Catch Lab acceptance

- Open catch-v1.17.1.html from every workspace logo menu. The court stays within the desktop, phone and short landscape viewport; only the settings drawer scrolls.
- Verify the same shared hand position controls both the visible cursor and held ball. Left-hand movement cannot affect throw direction or strength, and no left aim marker is present.
- Hold the shared pointer stationary while raw wrist positions shift 14 pixels for several frames and body visibility changes. Derived throw energy must remain zero. Move the pointer deliberately: strength must increase continuously, without the former 12-pixel threshold cliff.
- Stop the hand after moving. Current-stroke strength must settle; no old peak or held-distance charge may remain. Opening fingertips alone cannot add power or redirect the captured stroke.
- Use realistic single-in-flight input: 270 ms inference plus the next frame gives about 283 ms between captures. Opening, pinching, holding and release must remain usable. Receipt timestamps must not replace capture timestamps in motion or catch history.
- Small palms and finite edge/cropped noncontact joints already accepted by the shared tracker must not erase the whole hand. Missing/invalid input cannot authorize a new throw. Body loss must not change power.
- Confirm the Canvas's 80 ms open/close/release behavior, requiring actual observations rather than elapsed render time.
- Pinch over the ready ball and move before close confirmation. A confirmed pinch must acquire from its original contact point and then follow the current hand; waiting motionless must not be required.
- Complete right-hand pickup → measured throw → partner catch → return → timed right-hand catch. A permanently closed pinch must not catch a returning ball.
- Keep the visible full-canvas hand/body skeleton. Hide the thumbnail without hiding the main overlay. Lifecycle/loss clears old joints immediately; unchanged frames should not redraw needlessly.
- Open Settings → Motion, then Reset. The drawer must close before live gameplay resumes. Paused diagnostics must remain labeled as historical observations.
- Stop the camera before a prepared return and during either flight direction. Clear cached input and exchange state; preserve statistics. Late callbacks cannot reactivate gameplay.
- Mouse, touch, keyboard and buttons cannot pick up, throw or catch. They only manage session/settings controls.
- Hidden pages, actual viewport changes, camera cancellation, obsolete source packets and explicit Pause keep their interruption boundaries. Passive menu hover, visible blur and same-size resize do not interrupt.

Physical-camera results remain Pending until actual hardware observations are recorded. Synthetic traces verify behavior, not detector accuracy or user comfort. Test ordinary and dim lighting, near/mid/far distances, normal arm movements and stationary hands on the intended device.
