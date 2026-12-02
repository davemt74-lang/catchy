# Pinch v1.12.5 acceptance

This patch makes swipe activation use the selected percentage consistently across the existing recognizer, calibration, action gate and feedback. Default 5%, range 1–200% and step 1 replace the old 100–200% action-only setting. The meter's reference scale stays unchanged. Required travel, claim and speed/step gates adapt to the selected threshold, while pose, open-arm, sample/time, axis/coherence, loss handling, ownership and one-event protections remain. No additional detector is introduced. Body tracking, Motion Lab, Compare movements, personal motion recognition, immutable module 2.2.0 and VP3 compatibility remain unchanged.

These are required checks, not a physical-camera pass claim. Record automated/browser results separately from camera observations in the release verification report. The original ten-area acceptance still requires all physical criteria before a complete 10/10 can be reported.

## Automated and browser gates

### Consistent energy and saved calibration

- Use the same percentage in recognition, sidebar action gating, target labels and meter marker: default 5, minimum 1, maximum 200, step 1. Keep the measured-energy denominator unchanged. A 15% or 19% input must retain its actual magnitude instead of being renormalized to 100%.
- At a 5% setting, 1% and 2% noise/drift attempts must produce zero recognition events and zero Layers actions. Supported deliberate 5%, 15% and 19% sequences must produce one event and exactly one correct action for each hand and horizontal direction, when sample, timing and coherence requirements pass. Test values just below the target so display rounding cannot activate early.
- Remove the old fixed 28% claim, 100% recognition and unscaled low-energy motion barriers without bypassing supported initial pose, prior open, fresh directional samples, duration, coherence, loss/rebase and one-event rules. Stillness, a single jump, unseen travel or a return position cannot complete an attempt.
- Changing the selected threshold to 7 must update recognition, action gating and displayed target together. Cancel unfinished evidence on calibration changes. Verify range/step, boundaries and invalid-input handling; do not change pinch, sticky-button, reach or grace preferences.
- Migrate legacy settings once to 5% with `swipeEnergyVersion: 2`. Verify an old 100% record becomes 5% while every unrelated valid preference is retained. Save 7%, reload and restart, and verify it stays 7%; a newly selected 100% must also survive rather than remigrating.
- Browser checks must exercise the actual slider and +/- controls, threshold marker, energy/result feedback and a page reload. Report deterministic and browser results separately from physical camera accuracy.

### Gesture reservation and status consistency

- For each hand, observe an open, supply a transient grip or fist candidate, then a supported pinch + three up without an extra open. The swipe must become active and recognize fresh valid wrist movement. Clear a grip reservation contradicted by supported extended-finger evidence when no action owns the hand.
- A feedback-only fist or closed grip over empty canvas must not destructively cancel earlier open arming solely because the pose persisted. No prior pose or movement may supply swipe distance or energy; measurement begins after the supported swipe latch.
- Starting already pinched without an observed open must remain unarmed. Tracking loss before the supported swipe starts and hard interruptions such as invalid/stale time, source or participant changes, stop and hidden page retain fresh-open requirements. An already active swipe keeps only the existing bounded continuity described below.
- Captured direct/sticky button presses, previous/current grab ownership, fired hold menus, drawing and selected-layer transforms must retain priority. An established canvas swipe still owns its hand when crossing UI or temporarily resembling another pose.
- Use one shared hand-status decision in the main chip and calibration readout. Test supported pose, active movement, pause, insufficient result, actual Layers action and conflicting raw pose evidence. A display update must not change recognition or execute an action.
- Preserve detector/classifier behavior, pose and timing protections, and unrelated saved calibration while applying the documented energy change. Report deterministic production-routing and browser evidence separately from physical accuracy.

### Preserved body-recovery gates

- Keep raw candidate count/status unchanged for capture and training. A visibly supported canvas candidate needs at least one existing skeleton connection whose two endpoints pass the unchanged visibility, presence and in-frame checks. An unsupported secondary candidate must not newly block navigation or be asserted to prove a second visible person; two supported candidates must block immediately.
- Require three distinct fresh single-body observations over at least 300 ms to recover. Missing/stale/future/error evidence cannot auto-release a previous block. Repeated ticks, duplicate frames and settings changes cannot fabricate recovery observations.
- Cancel captured clicks, held menus, grabs and pending sidebar actions on ambiguity. Reject in-flight hand packets from before recovery; a new gesture requires a fresh open.
- Keep the body recovery reason and mouse/touch recovery buttons visible at desktop and phone sizes. Use hands only must leave the hand camera running; Retry body must not bypass unresolved ownership.

### Swipe continuity and action feedback

- Require a fresh observed open, supported stable pinch + three raised fingers and valid initial wrist/palm geometry before a swipe becomes active. Wrist-only continuation, an initially unclear pose and moving open fingers cannot establish a fresh attempt.
- Once active, use a current wrist with the starting palm scale through a brief apparent Open or uncertain finger pose. Only measured, coherent wrist movement may add energy. Keep the default grace at 250 ms; normalize and persist 100–400 ms in 25 ms steps without changing that preference or general pinch thresholds.
- Missing hand/wrist evidence must pause energy and events, discard the unfinished path and clear a pending higher-energy sidebar action. The first recovered sample must rebase without crediting the unseen displacement or emitting an event. Subsequent stillness must not complete a stroke merely because time passed. Recovery must not extend the original motion-duration limit.
- At grace expiry, hard cancellation, invalid time, source change, stop, hidden page or participant block, require fresh open input before another attempt. Duplicate/stale timestamps cannot add evidence. Neither apparent release nor lost tracking may transfer swipe ownership into a click, grip, drawing or hold menu.
- Show Swiping and energy in the top hand chip during measured movement, including apparent Open inside the continuity window. Distinguish paused tracking, achieved/required energy, insufficient Try again, directional recognition and the actual Layers opened/closed action. A static meter or retained peak must never execute a command.
- Apply the selected 1–200% energy target, default 5%, to recognition and the action check. A valid horizontal swipe triggers at most one Layers action; a left swipe opens and a right swipe closes. Up/down remain feedback only. A retained peak alone never executes an action.

### Button priority and preserved behavior

- With either hand, a new pinch over a visible button must capture and click on release even with the other three fingers raised. Repeat with a retained sticky target just outside its visible edge. Breaking away or spreading widely cancels the click, and the held button-origin gesture cannot transfer into a swipe.
- A swipe begun on exposed canvas must retain ownership when crossing a button, with zero click or hold-menu actions. Actual item grabs, drawing and selected-layer transforms keep their priority. Hold the swipe pose across the three-second boundary without opening a menu.
- Map valid camera pointers and grip centers to the full viewport in portrait/landscape, with body mirror off, cover and contain. Preserve raw landmarks, wrist swipe distances and recorded coordinates.
- Keep a fast correctly labeled sole hand in its channel; tolerate brief label wobble, clear an expired or replaced channel, and retain null for missing detections.
- Measure luminance at most twice per second. Assist is off by default, capped at 1.6×, applies to detector input only, and fails back to the original frame when unavailable. Preserve 0.6 detector thresholds.
- A paused cursor contains no click, pinch, target, sticky or hold state; expires within 180 ms from the last observation; resets on stop, hidden page, mapping change, viewport resize and participant block.
- Target only visible, exposed portions of controls; reject hidden, disabled, covered or scrolled-out buttons.
- Preserve drawing, selection, 20 grip/drop operations, 20 below-threshold and 20 valid swipe operations, hover selection, camera lifecycle, Motion Lab and comparison checks. Include the new swipe continuation and button-priority paths in production routing checks.
- Verify the versioned entry, settings persistence, reachable footer/Layer controls, top-chip results and cursor labels in the browser at 360×800 and 1366×768. Retain one scrolling area per drawer, no horizontal overflow and no uncaught errors. Run all source, generated-file and archive gates.

## Physical checks — Pending

Start at the default 5%. With each hand and both horizontal directions, observe 1–2% noise without an action, then try deliberate strokes observed around 5%, 15% and 19% and record exactly how many events/actions occur. Check the actual Layers state as well as the displayed result. If activation ends an attempt before the intended larger peak, record the energy at activation; do not invent the later peak. Set 7%, reload and verify 7% remains. On an older settings record, verify the one-time 100% → 5% migration and preservation of unrelated preferences. Keep successes, errors and unintended actions in `motion-physical-test-template-v1.12.5.json`; these checks remain Pending until performed on the camera.

The focused optional check is a natural open → brief curl or fist candidate → supported pinch + three up, without an extra reopening. Test both hands in both horizontal directions. Also try a feedback-only fist or grip over empty space before three-up, then separately confirm that an actual item grab, captured button or fired hold cannot transfer into a swipe. A hand that starts already pinched must remain unarmed. Record the chip/readout, actual action count, unintended actions and evidence reference; do not infer camera performance from synthetic sequences.

On David's designated PC, record device, OS, browser, camera, hand/body tracker versions, resolution, lighting, camera distance, configured grace and action threshold. First use body mirror off, then on. Include unsupported candidate warnings with one participant, actual second-person entry, return to one supported body, prolonged missing body, Retry body and Use hands only. Confirm immediate interruption and no stale action after recovery. Record raw candidate/visible-support diagnostics when available without interpreting a track as identity.

For each hand, test left and right swipes at near, mid and far distances, under normal and night lighting, with brightness assist off/on. Include the actual edge-on pinch-to-Open turn, an entirely occluded wrist, return at a different position, an expired grace period, stationary open fingers and a supported stationary pose held beyond three seconds. Repeat representative attempts at the 250 ms default and the 100/400 ms limits. Log attempted direction, peak energy, displayed status, action count, unintended actions and failures; a feedback label alone does not prove the action occurred.

Repeatedly pinch Layers/footer controls with three fingers raised at the button center and within its retained sticky edge, using mirror off, cover and contain. Confirm one click per valid release, no click after breakaway, and no click when an already active canvas swipe crosses UI. Retest drawing, hover selection, grip/drag/drop, resize and rotation. Measure dropped frames, tracking loss/reacquisition, actual latency and update rate rather than inferring them from deterministic tests. Use `motion-physical-test-template-v1.12.5.json` to record observations and evidence references; leave unperformed checks Pending.

Motion Lab and Compare movements retain the original acceptance and pending physical checks in motion-acceptance-plan-v1.12.0.md, including the designated-PC performance run, camera lifecycle, recording/review/persistence, frozen training with unseen evaluation attempts and exact repetition counts. The reusable 2.2.0 module, motion recognition, contracts and VP3 endpoint remain unchanged. Keep evaluations separate from training and report counts/errors. Simulated inputs do not establish physical recognition accuracy.
