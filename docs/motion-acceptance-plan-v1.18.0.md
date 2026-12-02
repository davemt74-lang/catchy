# Pinch Canvas v1.18.0 acceptance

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

The software scorecard covers seven sections with ten explicit checks each. A score records satisfied software checks, not webcam accuracy. Report missing device evidence as Pending; do not infer physical performance from scripted landmarks.

### Grip and release (10 checks)

1. Preserve the shared Canvas pointer through ordinary right-hand pickup and hold.
2. Preserve confirmed first-contact pickup while the hand moves during confirmation.
3. A smaller projected palm with unchanged fingertip separation must not open a maintained pinch.
4. Brief pair-boundary jitter must not release a held ball.
5. Missing, malformed or contradictory contact evidence must not become an opening.
6. A known-open packet without a qualified release report must not drop the held ball.
7. Genuine opening still confirms using distinct actual captures.
8. Finger spreading after release onset cannot add power or change the captured origin.
9. A continuously closed pinch cannot catch an incoming ball.
10. A valid timed catch retains original onset point/time and bounded return history.

### Loaded throwing (10 checks)

1. Only the right hand already holding the ball can arm loading.
2. Adding middle finger creates a confirmed second contact; a preexisting closed pose cannot arm an unrelated ball.
3. Arming preserves attachment continuity and locks only the ball's horizontal lane.
4. Canceling with middle open and index closed restores ordinary hold without charge.
5. Coherent backpull builds bounded net load; elapsed holding time cannot accumulate it.
6. Actual forward motion is required for throw power.
7. Index-first handoff is optional; coherent reversal also starts the forward phase.
8. Palm rotation alone cannot launch or create a powered throw.
9. Unpinch is the only launch edge.
10. Tracking interruption, ownership change, profile change and cancellation clear charge authority.

### Palm turn and energy (10 checks)

1. Only actual MediaPipe Tasks 3D world landmarks carry rotation provenance.
2. World coordinates preserve the anatomical hand and mirror once without changing the shared pointer.
3. Missing, invalid or legacy depth contributes zero rotation power and does not disable pickup.
4. The rotation estimate uses a 3D palm basis rather than the image-plane fist angle.
5. Rigid palm translation does not become a turn.
6. Supported palm-up-to-down rotation speed gives a bounded, increasing contribution.
7. Unreliable/deformed geometry cannot generate a spike.
8. The release window uses source time and fades rather than retaining an indefinite peak.
9. Stationary filtered contact with raw wrist/body noise cannot pump throw energy.
10. Reported release loft matches the actual launch velocity, with no invented angle for a zero-speed drop.

### Partner retrieval and return (10 checks)

1. Weak throws travel shorter distances than stronger throws.
2. A short throw lands before retrieval begins.
3. A wide throw remains visible through its landing or court collision.
4. Orbit moves toward the observed landing location at bounded speed.
5. The same ball visibly lifts during pickup.
6. The ball remains attached while Orbit carries it back.
7. Retrieval counts once and retains the original miss/drop outcome.
8. Return waits for a fresh open right hand after Orbit gets back.
9. The returned ball follows a ballistic path and can be caught by a new pinch.
10. Pause, camera stop, reset and long render stalls cancel pending retrieval/return actions.

### Timing and lifecycle (10 checks)

1. Capture time and actual delivery time retain their separate roles and 500 ms bounds.
2. Duplicate or stale packets cannot renew evidence, generate charge or repeat actions.
3. Serial 270 ms and 470 ms inference traces preserve their supported behavior.
4. Render frames cannot supply hand input or invent motion.
5. Optional body loss never invalidates an otherwise usable hand.
6. Camera stop ends the exchange before disconnecting and preserves session records.
7. Late startup/frame callbacks cannot resume a stopped or replaced session.
8. Settings pause the exchange; Reset closes the drawer before resuming.
9. Hidden pages and actual viewport changes invalidate stale gesture evidence.
10. Passive menu hover, visible blur and unchanged geometry do not interrupt a valid hold.

### Feedback, calibration and review (10 checks)

1. Desktop and phone layouts fit the viewport; only internal panels scroll.
2. Main hand/body skeleton remains visible independently of the camera thumbnail.
3. Load and turn are separate calm display values and never become game input.
4. Unavailable turn data is labeled honestly; last-release summary uses actual report values.
5. Calibration accepts only completed distinct camera throws.
6. Partial load samples cannot fabricate turn anchors; defaults keep gameplay available.
7. Saved personal profiles are validated and isolated from Canvas settings.
8. Review is optional, bounded and skeleton-only, with no network or media recording.
9. Replay/scrub uses original captured frames and distinguishes release onset from confirmation.
10. Pausing stops recording, disabling/reset/disposal clears review as specified, and replay cannot control the ball.

### Complete standalone release (10 checks)

1. All five workspace entries use the current version and shared logo navigation.
2. The original Canvas drawing/gesture regression tests pass.
3. Motion capture, hand training and comparison regression tests pass.
4. The complete Node suite passes without skipped failures.
5. Syntax and generated browser module graph checks pass.
6. Model, reusable module and contract files retain their recorded hashes.
7. The full install includes every application asset and bundled model with correct permissions.
8. Fresh extraction and overwrite extraction pass CRC and exact committed-byte verification.
9. The main Site retains its private audience; the download-only Site retains its public audience.
10. The actual public ZIP download matches the packaged size, SHA-256 and BUILD-INFO commit.

## Physical-camera follow-up

On the intended camera, repeat sustained pinched holds while slowly and quickly turning the palm, canceled loads, gentle/normal/fast throws, short misses with retrieval, and repeated timed catches. Verify that false drops do not recur and that the meter feels controllable. The software checks cannot establish detector accuracy, comfort or actual device responsiveness. Record actual failures and lighting/distance/cadence alongside successes in the physical-test template.
