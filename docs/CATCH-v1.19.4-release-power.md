# Catch v1.19.4: release, perspective, trajectory and energy

Reproduced v1.19.3 defects before the fixes:

- Opening both fingertips with a stationary palm moved the ball from x=0 to x=0.6 and created 100% power. The middle-contact debounce delayed the candidate until another frame; that first opening entered the stroke history.
- Gradual palm-width foreshortening/unrotation with fixed length and position created 73.35% depth power.
- At irregular inference cadence, a short terminal interval could underweight the current stroke, while release grace shorter than the next real result reduced a valid throw almost to zero.

The natural interpreter now starts one source-timed candidate at the first eligible separation, freezes the visible held origin, and confirms both contact pairs against that onset. It exposes holding, pullback, forward-throw, release-candidate and released lifecycle values. Index-only opening preserves the thumb-middle grip and clears its contact-midpoint artifact from power. Canceled/lost evidence cannot confirm a prior opening. Confirmation is bounded to 500ms, and power has an independent original-motion deadline that closed/rest observations cannot renew.

Perspective motion requires coherent width AND length change. Optional observed world-normal rotation rejects a changing palm orientation. The interpreter fits actual timestamped scale observations, resets the fit at measured direction reversals, and uses two real samples at sparse cadence. No camera-depth distance or unobserved intermediate motion is reconstructed. Isotropic projected changes that are indistinguishable from depth remain a webcam limitation.

The regular planar fit retains one real observation before its time-window boundary so a 40ms final step does not discard a coherent preceding 410ms stroke. The existing shared tracker, pointer smoothing, camera ownership, UI layout, physics and partner remain in place.

Preparation is displayed with zero launch power. Opening during backpull reports a zero-power, zero-launch-energy drop. The natural meter displays the authoritative calculation directly, independent of display refresh rate, and shows interruptions explicitly. During confirmation, the captured valid power remains fixed; it does not charge from finger separation.

Software scores for gesture classification, throw trajectory, energy calculation and release behavior: **10/10** against the implemented synthetic acceptance cases. Physical webcam acceptance is **pending**.

Evidence: `node --test tests/*.test.mjs` (81 tests at this section); real app/motion/game traces cover planar, depth and combined throws at 10,15,20,30,60 FPS and 270–470ms irregular intervals, with 0/300ms delivery delay and 10/120Hz rendering. All 36 equivalent-motion scenarios stay within the 10% target, retain the captured origin, and emit one launch. Tests also cover false finger power, canceled openings, late releases, original-motion expiry, camera discontinuities, framing/rotation, meter refresh independence, and actual ballistic advancement. Active/versioned module parity is checked.

`docs/results/v1.19.4/depth-comparison.json` compares the old and new algorithms against identical observations. The rotation-only false power falls from .7335 to zero. Equivalent depth power across 10–60 FPS changes from .6326–.6447 to .5270 at all rates; the new mapping removes the previous filter's velocity inflation. This is a software comparison, not a claim about camera accuracy.
