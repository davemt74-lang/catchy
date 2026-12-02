# Catch Lab v1.19.4 — reliability and performance

Install the **complete** `releases/Pinch-Canvas-Catch-v1.19.4-Full-Deployment.zip` over the existing web-server `/pinch/` directory, preserving normal file permissions. Then open `/pinch/catch-v1.19.4.html`. The ZIP contains all other Pinch Canvas/Vision Lab workspaces, local models and vendor assets. Their existing filenames and navigation remain compatible.

Keep the three-finger pickup. Pull back (smaller palm), throw forward (larger palm), then open the remaining grip. Lifting the index alone retains thumb-middle ownership. The release position freezes at the first eligible opening; confirmation uses that captured motion and origin. Finger separation cannot charge a throw. Preparation percent and launch power are separate. A camera interruption cannot become a release or renew old power.

Settings → Motion → **Copy Diagnostic Report** exports bounded timing, grip, stage and decision metadata. There is no video, skeleton, landmark coordinate, device identifier or automatic upload in this report. Perspective motion is estimated from palm scale and shape; it is not physical depth.

The acceptance gates are 89 Node tests (including 1,000 full simulated rallies), four Python archive/tamper checks, and fresh-ZIP browser scenarios in Chromium/WebKit at 1366×768 and 390×844. Synthetic motion runs at 10,15,20,30,60 FPS and irregular 270–470ms intervals, with 0/300ms delivery delay and varied rendering rates. Equivalent movement must stay within ±10% power, and the meter must display the same source calculation independently of paint rate. Actual physics, release origin, lost/duplicate/reordered frames, canceled openings, original-motion expiry and camera cancellation are covered.

The long session includes 960 return catches, 501 Orbit retrievals, 41 fresh pickups and 40 deliberately missed returns across about 100 simulated minutes. Histories, diagnostic reports and callback lifetimes remain bounded. Another 100 camera stop/restart and pause/resume cycles verify no stale-session deliveries.

Performance work reuses the authoritative snapshot returned by `game.observe()` instead of taking three additional snapshots per camera result. The paired local 20,000-observation benchmark measured median source-processing time of 22.97µs before and 20.90µs after, across three runs each. This is one machine's synthetic source-processing measurement; it excludes camera inference, graphics and physical tracking. Required CI repeats the benchmark with a 1ms mean source-processing budget.

The machine-readable software scorecard and exact supporting results are in `docs/results/v1.19.4/scorecard.json` after the release-branch verification job passes. That job publishes the ZIP only after all checks pass, then verifies the final PR revision again before merge. Archive verification checks CRC, a complete SHA256 file manifest, all source assets, the new module graph, fresh extraction/imports and preserved workspaces. The source build is reproducible at the same source revision.

**Physical webcam acceptance remains pending.** The scorecard measures software-verifiable criteria only. Lighting, blur, occlusion, palm poses with ambiguous projected scale, actual device inference throughput and human release feel still need David's camera test.
