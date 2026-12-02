# VP3 Vision Lab v1.16.0 verification

## Delivered behavior

Catch Lab is a separate full-viewport game workspace, available from the shared logo menu on all five pages. A shaded sphere moves through a perspective 3D court under ballistic physics. Orbit predicts an incoming throw, moves within finite reach/speed, catches, waits for an observed open hand, signals a reachable return target and throws back. Gentle, Balanced and Sport adjust return pace, with bounded adaptation after catches and misses.

Pickup, throwing and catching accept tracked camera hands only. There are no mouse, touch, keyboard or button gameplay substitutes. UI controls start/stop the camera, pause/reset the session and change partner settings. Drawing, swipe/menu recognition and object transforms do not run on Catch Lab.

A confirmed open thumb–index pinch arms pickup; closing near the ball holds it. A real release edge and fresh wrist-motion report launch it. Energy is a relative game score from raw wrist movement, normalized by visible shoulder width or a palm proxy. Projected arm extension, shoulder movement and forearm alignment are available only with appropriate body evidence. Missing body observations leave hand-only play available. Missing hand evidence cannot manufacture a throw.

## Camera timing and lifecycle

Return catches use the ball's actual recent position at the hand capture time, not its later position when inference finishes. The engine retains bounded trajectory samples and defers a missed return for at most 260ms to accept an already captured contact. It still requires a genuine recent close, spatial overlap and a fresh source timestamp. A held pinch, post-boundary close, duplicate or older-than-260ms packet cannot catch. Live hand freshness and source gesture continuity are separate; explicit loss, pause, reset and invalid input clear authority.

One HandTracker owns the camera. BodyTracker borrows that video and runs after hand work. Start is explicit, audio is off, and no frames are recorded or uploaded by the game. Late startup after stop, replacement, pause or disposal cannot reactivate an old camera/model. Body failure permits hand-only play. Hidden pages and focus loss pause active sessions; resume requires fresh opening evidence.

## Verification

- **1,801 Node tests passed**, 0 failures/skips/cancellations, four workers.
- **112 Catch Lab tests**, including 45 engine tests and 6 camera→motion→projection→game integrations, are included in that total.
- A full synthetic hand-observation rally exercises opening, pickup, a measured wrist throw, AI interception, return and confirmed pinch catch. A contact captured 25ms before the front plane and delivered 180ms later catches exactly once without a miss.
- Delayed genuine contact succeeds at 0/60/120/180/260ms. 261/360ms sources reject. Additional cases cover wrong positions, held pinches, post-boundary closes, duplicates, capture continuity, tracking loss and pause cleanup.
- Fixed normalized camera wrist traces produce identical energy across desktop/narrow/short viewports. Pointer smoothing and finger-only motion cannot create wrist energy. Body ambiguity/occlusion leave unavailable metrics null.
- Host lifecycle tests prove session controls do not feed game observations and the court has no pointer/touch/keyboard gameplay bindings. Lost owning-hand callbacks clear metrics without an exception.
- Browser checks confirm camera-only controls, visible 3D geometry, shared five-page navigation and no document overflow at 1363×936,390×844 and760×480. The phone inspector opens/closes and scrolls internally. Clicking, dragging, Space and arrows leave the ball and statistics unchanged.
- **14 packaging unit tests passed.** JavaScript syntax and generated-asset checks pass. Packaging additionally verifies CRC, exact committed bytes, file/directory modes and fresh/overwrite extraction.
- All 122 files under the existing vendored assets, reusable modules and packaged contracts remain byte-identical to the baseline. The VP3 main repository and integration menu were not changed.

Physical webcam pickup/throw/catch accuracy remains **pending**. Synthetic observations and rendered UI checks establish software behavior, not real-camera accuracy or measured biomechanical energy. See `motion-physical-test-template-v1.16.0.json` for device acceptance.
