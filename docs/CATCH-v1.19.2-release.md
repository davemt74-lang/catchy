# Catch Lab v1.19.2 — three-finger grip, release and power-gauge repair

## Scope
The current three-finger pickup remains supported. The stable shared hand tracker,
camera input, graphics, viewport layout, and other workspaces are unchanged.

## Current behavior
- Hold thumb + index + middle on the ball. Lifting **only the index**
  does not release a confirmed thumb-middle grip.
- The final thumb-middle opening releases, with motion captured before
  fingertip separation alters the contact position.
- Fast real movements no longer get zeroed by the old .35 single-step
  discontinuity limit (.85 now guards only extreme jumps).
- A bounded recent-stroke power envelope holds measured coherent movement
  briefly (120 ms full, then decays by 440 ms) so a slower camera can display
  and use actual motion at release. No time-based stationary charging.
- The on-court power gauge decays smoothly and keeps the sampled energy through
  the intentional unpinch confirmation, instead of blanking immediately.
- The existing two-open/three-open confirmation and grip-loss protection
  remain in place for the non-three-finger and three-finger cases respectively;
  the three-finger final release is confirmed over two open contact samples
  after thumb-middle is already recognized as open.

## Automated acceptance — 12 of 12
1. [x] Shared pointer follows a fast maintained pinch
2. [x] Two false openings do not drop the ball
3. [x] Missing finger evidence does not trigger a release
4. [x] Complete brief hand loss can recover the grip
5. [x] Confirmed thumb-index opening releases prior movement only once
6. [x] A still release generates zero power
7. [x] Twelve repeat exchange resets allow fresh pickup
8. [x] Frame-cadence recovery remains bounded
9. [x] The three-finger grip survives index lift and releases on final opening
10. [x] The live display shows power from real fast strokes through confirmation
11. [x] Coherent fast movement isn't discarded as tracking discontinuity
12. [x] A stationary three-finger hold cannot generate charge

## Scores (software evidence only)
- Three-finger pickup retention: 10/10 checklist
- Measured throw-power and gauge: 10/10 checklist
- Deliberate release behavior: 10/10 checklist
- Complete installation packaging: 10/10 checklist
- **Physical webcam acceptance: not yet evaluated.**

## Release
GitHub workflow `package-catch.yml` builds the full deployment ZIP at:
`releases/Pinch-Canvas-Catch-v1.19.2-Full-Deployment.zip`.
The job verified ZIP CRC, file manifest and required filename-versioned Catch
modules. Extract over the same HTTPS /pinch/ application folder and open
`catch-v1.19.2.html`. The rest of Pinch Canvas remains v1.19.0.
Do not rely on the cached `catch-v1.19.0.html` or the previous v1.19.1 page.

## Physical-camera checklist
Keep the camera framing and UI unchanged. Check repeated three-finger pickups,
index lift while continuing to hold, deliberate final middle-finger release,
quiet gauge when holding still, meaningful gauge rise on three comfortable
motion speeds, and at least 20 exchanges without accumulating instability.
Record the live behavior before increasing the score beyond automated evidence.
