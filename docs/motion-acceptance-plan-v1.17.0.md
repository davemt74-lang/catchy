# Pinch Canvas v1.17.0 acceptance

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

- Open catch-v1.17.0.html from every workspace logo menu. Desktop and phone keep the court in the viewport; only the settings drawer scrolls.
- Start the camera with Mirror view enabled and verify that full-canvas body joints, both hands and thumb/index/middle links are visible. Hide the optional thumbnail: the main skeleton must remain. Stop/pause or lose tracking: old joints must clear.
- Verify labels distinguish full body, arm-only, shoulders-only and hands-only observations; the energy component points must reconcile to the total. Stationary hands cannot charge from shoulder movement alone.
- Stop the camera immediately before a partner return and during flight. The exchange must stop, cached hand evidence must clear, and no throw/catch may occur until a fresh camera session. Session statistics should remain available.
- Verify that mouse, touch, keyboard and buttons cannot pick up, throw or catch. Exercise those actions only with tracked hands; automated synthetic landmark traces validate the software boundary separately.
- Start and stop the camera explicitly. Cancel a pending start; late camera/body model completions must not reactivate. Body failure permits hand-only play.
- Real camera: the right hand opens/closes/picks up/catches; the left hand only aims. Test right-hand-only pickup and motion-direction throwing. Deliberate wrist movement produces more relative energy than a slow release; stationary shake must not charge. Shoulders/elbows provide projected metrics only while observed. Test near/mid/far and multiple lighting levels.
- Verify the left marker changes direction only. Moving it farther away or holding a pulled-back pose cannot add energy. At opening onset, release position, direction and energy are locked; later movement during confirmation does not change the throw. Without the left hand, the current signed right-wrist stroke determines heading, including reversal.
- The court has no pull-back trajectory or live energy grid. Motion details are in the drawer. Brief capture-delivery gaps cannot flash held/readout state or move the floating cards; all retention expires from actual capture timestamps.
- Real camera: throw toward the partner, see a reachable telegraphed return, close near arrival to catch. A permanently closed hand must not catch. Missing/occluded hand evidence must not release a throw.
- A visible-page blur or passive logo-menu hover does not pause tracking. Actually hiding/leaving the page pauses; reopening requires a fresh observed opening. Inputs captured before resume cannot rearm.
- Camera/body samples are not recorded, uploaded or inserted into motion training. Gesture systems on Canvas remain independent.

Physical-camera results remain Pending until actual hardware observations are entered. Software traces do not prove camera accuracy.

## Recovery regressions

- Brief detector gaps show inline recovery feedback with no full-screen Rally paused overlay. A nearby continuing closed pinch must be confirmed from new frames; no release or energy may be invented during loss.
- Captures spaced120ms apart with180ms delivery delay retain legitimate captured transitions across render-time expiry.
- Wrist motion at 120–150 ms capture cadence produces a bounded energy score from actual samples.
- An edge-on but otherwise valid palm is accepted. Long gaps, implausible jumps, stale/duplicate packets, hidden pages, Stop and explicit Pause retain their input boundaries.
- Same-size ResizeObserver/window notifications preserve an armed pinch; actual geometry changes clear old coordinate evidence.
