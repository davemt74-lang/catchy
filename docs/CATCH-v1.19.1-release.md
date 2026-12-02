# Catch Lab v1.19.1 — throwing reliability release

## Scope
Hotfix on top of the complete v1.19.0 application. The working Pinch Canvas hand-tracker,
camera runtime, HTML layout, other workspaces and drawing UI are unchanged.

### Changes
- A ball already held by the right thumb/index pair remains owned during bounded
  uncertain fingertip measurements. Uncertain frames cannot create a throw or
  authorize a new pickup or catch.
- First and second observed open fingertip samples do not release the ball.
  A third continuous observed opening confirms release.
- The ball's on-screen position stays at the captured release origin while opening
  is being confirmed, rather than jumping backwards after finger separation.
- Missing full-hand samples pause ownership safely and allow recovery before
  the held-loss deadline; no imaginary motion accumulates during a gap.
- Camera cadence tolerances: source freshness 720 ms, presence 650 ms, held
  interruption grace 1,150 ms.

## Software acceptance (10 / 10 checked)
1. [x] One right-hand pinch picks up the ball near its start point.
2. [x] Fast movement with a maintained pinch follows the shared hand pointer.
3. [x] One or two false open observations do not launch or drop.
4. [x] Missing fingertip landmarks cannot create an unpinch.
5. [x] A brief missing hand can recover a held ball without replaying a throw.
6. [x] Three continuous open observations release exactly once.
7. [x] Momentum is captured from actual movement before opening.
8. [x] An unmoving release drops instead of manufacturing energy.
9. [x] Twelve consecutive simulated exchange restarts allow fresh pickups.
10. [x] Full deployment ZIP packages with checked CRC, file manifest and the
    new filename-versioned Catch page; shared tracking and UI remain unchanged.

Evidence: GitHub Actions workflow `catch-grip-regression.yml`, package job
`package-catch.yml`, and `tests/catch-grip-reliability.test.mjs`.

## Physical camera score — pending
No actual webcam acceptance result is claimed. After installation, test a
sustained pinch with fast arm motion, then release during the motion, let Orbit
return/retrieve, and repeat at least 20 times. Note if the ball leaves before
your fingers open or if pickup becomes harder after several exchanges.

## Install
Download `releases/Pinch-Canvas-Catch-v1.19.1-Full-Deployment.zip`, extract into
the same HTTPS `/pinch/` installation, and overwrite its corresponding files.
Open `catch-v1.19.1.html`. The remaining Pinch workspaces stay at v1.19.0.
This is a full install, not a small patch. Your existing local browser settings
remain intact.

If repeatable physical-camera issues persist, record the game status/phase and
the approximate moment of tracking loss. Do not change the stable shared tracker
to compensate until the Catch-only motion traces are reviewed.
