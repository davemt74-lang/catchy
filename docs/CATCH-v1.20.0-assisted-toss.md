# Catch Lab v1.20.0 — assisted toss

Keep the existing UI, camera, three-finger pickup and Orbit. **Every confirmed grip opening gets a gentle forward toss, even while stationary.** A palm swing adds strength and limited steering. No backpull, perspective change, body model or successful velocity estimate is required for the gentle toss.

Install the complete `releases/Pinch-Canvas-Catch-v1.20.0-Full-Deployment.zip` into the web server's `/pinch/` directory, then open `/pinch/catch-v1.20.0.html`. The other Pinch Canvas/Vision Lab workspaces, models and local vendor dependencies remain included.

## Interaction

1. Close the three-finger grip to pick up the ball.
2. Hold comfortably. The **Next toss** meter starts at 25%; it does not accumulate charge.
3. Open the remaining grip whenever you like. A stationary release takes a gentle forward arc toward Orbit.
4. Move your palm to add a temporary boost and bounded steering. Old movement expires to the gentle baseline.
5. Open your hand for Orbit's return, then pinch to catch.

Index lift alone keeps the thumb-middle grip attached. Unknown/missing contacts, stale frames, camera Stop/Reset and tracking interruptions cannot authorize an opening. The visible ball freezes at the first release candidate and the launch uses that captured origin. Settings → Motion → **Copy Diagnostic Report** distinguishes the base assistance from optional movement; no video or landmark coordinates are exported.

## Software acceptance

The new production tracker factory always selects assisted toss. The retained natural/staged interpreters remain available for regression coverage; they do not gate the active assisted experience. The new controller reuses the existing confirmed-grip ownership lifecycle, uses the primary tracker's calibrated image contact ratios, and removes inferred world-coordinate disagreements and projected-palm-size power gates from assisted release. Missing image contacts remain unknown.

The game maps 25–100% strength to a 1.2–0.7 second forward arc toward Orbit with bounded palm steering. These are game assistance rules, not measured physical depth or a promise that Orbit catches every ball. All catches, floor collisions, retrievals and return catches use the existing game simulation.

Required checks cover 129 Node tests, four archive/tamper checks, and eight fresh-ZIP browser journeys (stationary and boosted tosses in desktop/mobile Chromium and WebKit). They include immediate pickup/release, a 30-second stationary hold, 10/15/20/30/60 FPS and 270–470ms inference intervals, delivery delays, image/world disagreement, camera distance/rotation, index-only opening, canceled openings, lost tracking, source timing, bounded boost expiry, meter consistency and permitted release-plane trajectories.

The active assisted controller completes 1,000 simulated rallies: 800 gentle tosses, 200 boosted tosses, 960 return catches, 50 retrievals, 41 fresh pickups and zero unintended drops across approximately 86 simulated minutes. Another retained 1,000-rally legacy run and 100 camera lifecycle cycles remain in the suite. The exact original UI tag structure and stylesheet hashes are checked; only instructions and readout text change.

A paired local 20,000-observation benchmark measured median source processing at 21.67µs before and 16.89µs after, with three runs per version. CI repeats the current benchmark with a 1ms mean source-processing budget. These measurements exclude camera inference, graphics and actual webcam throughput.

`docs/results/v1.20.0/scorecard.json` is generated only after the test, archive, benchmark and browser gates pass. It scores ten software sections against that evidence. The final packaged PR revision is rechecked before merge. Archive checks cover CRC, an exact SHA256 file manifest, complete source/dependencies, source equality, versioned module imports, fresh extraction and tampering. Builds at the same source revision reproduce the same ZIP bytes.

**Physical webcam acceptance remains pending.** The next real-use target is ten comfortable grip/release throws in succession. Passing synthetic software checks does not establish that result.
