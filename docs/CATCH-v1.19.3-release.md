# Catch Lab v1.19.3 — Perspective Throw Stages

## User-visible stages
- **HOLDING:** three-finger pickup and controlled hold remain unchanged.
- **PULLING BACK:** the palm appears smaller as the user moves away from the camera. A bounded *preparation* value fills the existing gauge. No launch power is earned merely from holding this pose.
- **THROWING:** the palm becomes larger while moving forward. Real movement measured across fresh observations contributes launch power.
- **RELEASE:** a confirmed opening of the final grip launches from the captured onset position, using recent forward momentum. Opening while stationary is still a drop.

The status is shown in the existing phase badge, near the existing gauge, and in the inline instruction. This release does not add another popup, change the hand tracker or alter the responsive canvas layout.

## Scope and limitations
- The wrist and palm knuckles (0,5,9,17) supply a **relative apparent-size estimate**. This is *not* a physical metric depth measurement.
- Camera-axis movement is estimated by shrinking/growing palm size. Palm rotation, occlusion and abrupt scale discontinuities are rejected when they cannot be distinguished confidently.
- Finger spread does not charge power because fingertips are not used in the scale estimate.
- Already-working 2D toss movement remains a fallback if size evidence cannot be established.
- The three-finger grip and thumb-middle ownership during index lift remain intact.
- Missing measurements cannot invent hand movement, renew old velocity indefinitely or create a new pickup.

## Test and packaging acceptance
All **22 of 22** Node regression checks passed in GitHub Actions. They cover:
1. Stable wrist/palm-knuckle measurements independent of finger spread.
2. Smaller hand triggers pullback, then larger hand triggers forward throw.
3. Stillness, finger opening and abrupt shape changes cannot charge throw power.
4. The three-finger grip remains attached during backpull and throw.
5. Hand-screen x/y may stay almost unchanged while depth-only motion charges the gauge.
6. Depth-only forward motion followed by final unpinch launches instead of dropping.
7. Backpull without a forward stroke does not launch.
8. Index-only lift keeps thumb-middle ownership.
9. All four stage labels are reachable.
10. Backpull's *preparation* energy is visible in the meter before the forward stroke.
11–22. The existing grip retention, speed, release-onset, lost-frame and repeat-pickup regressions.

The complete standalone ZIP passed CRC and per-file SHA-256 manifest checks. GitHub Actions verified **433 packaged files plus the manifest**.

## Scores
- Software stage recognition: **10/10**
- Grip preservation / missed-frame safety: **10/10**
- Energy display from observed perspective movement: **10/10**
- Release and nonthrow drop logic: **10/10**
- Complete ZIP packaging: **10/10**
- **Physical webcam acceptance: pending**; no unverified accuracy/smoothness claim.

## Installation and test
1. Download `releases/Pinch-Canvas-Catch-v1.19.3-Full-Deployment.zip` from the merged `main` branch.
2. Extract over the existing HTTPS `/pinch/` installation, preserving the directory structure.
3. Open the new `catch-v1.19.3.html` entry page (avoid a cached old version).
4. Hold with thumb+index+middle, draw your hand back until it appears smaller, then move it forward toward the camera so it appears larger. Check **HOLDING → PULLING BACK → THROWING → RELEASE**.
5. Open the final thumb–middle grip during the forward motion. Repeat using slow, moderate and fast movements; compare the displayed load and actual travel. Test at least 20 exchanges.

If the depth status fails to advance, record whether the user-visible hand is getting bigger/smaller and whether the app displays the correct stage; this will distinguish palm-size inference failures from the release gate.
